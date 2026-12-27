import crypto from 'node:crypto'
import fs from 'node:fs'
import http, { type IncomingMessage, type ServerResponse } from 'node:http'
import path from 'node:path'
import { pipeline } from 'node:stream/promises'
import { promisify } from 'node:util'
import zlib from 'node:zlib'
import { LRUCache } from 'lru-cache'
import { isPathInsideDir } from '@shared/path-safety'
import {
  getAllowedParentOrigins,
  getApiPort,
  getAppVersion,
  getBindHost,
  getPreviewOrigin,
  getPreviewPort,
  getServerDistRoot,
  getWebDistRoot
} from './env'
import {
  MAX_UPLOAD_BYTES,
  pruneExpiredWebExports,
  resolveDownloadToken,
  resolvePreviewMountFile,
  saveUploadedBuffer
} from './files/mounts'
import log from './logger'
import { checkChromiumAvailability } from './renderer/chromium'
import { rpcBus } from './rpc-bus'
import { createAmyMcpServer } from './mcp/amy-mcp-server'
import { THUMB_GUARD_JS } from './thumbnail-media'

const THUMB_GUARD_BODY = Buffer.from(THUMB_GUARD_JS, 'utf-8')
const THUMB_GUARD_VERSION = crypto
  .createHash('sha256')
  .update(THUMB_GUARD_BODY)
  .digest('hex')
  .slice(0, 16)

const IMMUTABLE_PREVIEW_RUNTIME_FILES = new Set([
  'anime.v4.js',
  'tailwindcss.v3.js',
  'chart.v4.js',
  'ppt-runtime.js',
  'index-runtime.js'
])

async function pipePreviewFile(
  req: IncomingMessage,
  res: ServerResponse,
  filePath: string,
  range?: { start: number; end: number }
): Promise<void> {
  if (req.aborted || res.destroyed || res.writableEnded) return
  const stream = fs.createReadStream(filePath, { ...range, autoClose: true })
  try {
    await pipeline(stream, res)
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code
    if (
      req.aborted ||
      code === 'ECONNRESET' ||
      code === 'EPIPE' ||
      code === 'ERR_STREAM_PREMATURE_CLOSE'
    ) {
      return
    }
    throw error
  } finally {
    if (!stream.destroyed) stream.destroy()
  }
}

const brotliCompressAsync = promisify(zlib.brotliCompress)
const gzipAsync = promisify(zlib.gzip)

const COMPRESS_MIN_BYTES = 1024
const COMPRESS_MAX_BYTES = 8 * 1024 * 1024
const MEMORY_CACHE_MAX_FILE_BYTES = 4 * 1024 * 1024

const COMPRESSIBLE_EXTS = new Set([
  '.html',
  '.htm',
  '.js',
  '.mjs',
  '.css',
  '.json',
  '.svg',
  '.txt',
  '.md',
  '.csv',
  '.xml'
])

const staticBufferCache = new LRUCache<string, Buffer>({
  max: 256,
  maxSize: 32 * 1024 * 1024,
  sizeCalculation: (value) => Math.max(1, value.byteLength)
})

const MIME_BY_EXT: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mov': 'video/quicktime',
  '.pdf': 'application/pdf',
  '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.csv': 'text/csv; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8'
}

const getMimeType = (filePath: string): string =>
  MIME_BY_EXT[path.extname(filePath).toLowerCase()] || 'application/octet-stream'

type SupportedEncoding = 'br' | 'gzip' | 'identity'

const negotiateEncoding = (req: IncomingMessage): SupportedEncoding => {
  const header = String(req.headers['accept-encoding'] || '').toLowerCase()
  if (header.includes('br')) return 'br'
  if (header.includes('gzip')) return 'gzip'
  return 'identity'
}

const compressPayload = async (
  raw: Buffer,
  encoding: SupportedEncoding
): Promise<{ body: Buffer; encoding: SupportedEncoding }> => {
  if (encoding === 'br') {
    const body = await brotliCompressAsync(raw, {
      params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 4 }
    })
    return { body, encoding: 'br' }
  }
  if (encoding === 'gzip') {
    const body = await gzipAsync(raw, { level: 6 })
    return { body, encoding: 'gzip' }
  }
  return { body: raw, encoding: 'identity' }
}

const buildWeakEtag = (size: number, mtimeMs: number, suffix = ''): string =>
  `W/"${size.toString(16)}-${Math.floor(mtimeMs).toString(16)}${suffix ? `-${suffix}` : ''}"`

const isNotModified = (req: IncomingMessage, etag: string): boolean => {
  const inm = req.headers['if-none-match']
  if (!inm) return false
  return inm
    .split(',')
    .map((part) => part.trim())
    .some((tag) => tag === etag || tag === `W/${etag}` || `W/${tag}` === etag || tag === '*')
}

const sendJson = (
  res: ServerResponse,
  statusCode: number,
  data: unknown,
  req?: IncomingMessage
): void => {
  const raw = Buffer.from(JSON.stringify(data), 'utf-8')
  const encoding = req && raw.byteLength >= 2048 ? negotiateEncoding(req) : 'identity'
  if (encoding === 'identity') {
    res.writeHead(statusCode, {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Length': String(raw.byteLength),
      'Cache-Control': 'no-store'
    })
    res.end(raw)
    return
  }
  void compressPayload(raw, encoding)
    .then(({ body, encoding: applied }) => {
      if (res.headersSent || res.destroyed) return
      res.writeHead(statusCode, {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Length': String(body.byteLength),
        'Content-Encoding': applied,
        Vary: 'Accept-Encoding',
        'Cache-Control': 'no-store'
      })
      res.end(body)
    })
    .catch(() => {
      if (res.headersSent || res.destroyed) return
      res.writeHead(statusCode, {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Length': String(raw.byteLength),
        'Cache-Control': 'no-store'
      })
      res.end(raw)
    })
}

const READ_BODY_IDLE_TIMEOUT_MS = 30_000

const readRequestBody = (req: IncomingMessage, maxBytes: number): Promise<Buffer> =>
  new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    let total = 0
    let settled = false
    const finish = (cb: () => void): void => {
      if (settled) return
      settled = true
      clearTimeout(idleTimer)
      cb()
    }
    let idleTimer = setTimeout(() => {
      finish(() => {
        req.destroy()
        reject(new Error(`Request body timed out after ${READ_BODY_IDLE_TIMEOUT_MS}ms`))
      })
    }, READ_BODY_IDLE_TIMEOUT_MS)
    const refreshIdleTimer = (): void => {
      clearTimeout(idleTimer)
      idleTimer = setTimeout(() => {
        finish(() => {
          req.destroy()
          reject(new Error(`Request body timed out after ${READ_BODY_IDLE_TIMEOUT_MS}ms`))
        })
      }, READ_BODY_IDLE_TIMEOUT_MS)
    }

    req.on('data', (chunk: Buffer) => {
      refreshIdleTimer()
      total += chunk.byteLength
      if (total > maxBytes) {
        finish(() => {
          req.destroy()
          reject(new Error(`Request body exceeded ${maxBytes} bytes`))
        })
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => finish(() => resolve(Buffer.concat(chunks))))
    req.on('error', (error) => finish(() => reject(error)))
    req.on('close', () => {
      if (!settled) {
        finish(() => reject(new Error('Request aborted before body completed')))
      }
    })
  })

const streamFileWithRange = async (
  req: IncomingMessage,
  res: ServerResponse,
  filePath: string,
  extraHeaders: Record<string, string> = {},
  preResolvedStat?: fs.Stats
): Promise<void> => {
  let stat: fs.Stats
  try {
    stat = preResolvedStat || (await fs.promises.stat(filePath))
    if (!stat.isFile()) {
      res.writeHead(404)
      res.end('Not Found')
      return
    }
  } catch {
    res.writeHead(404)
    res.end('Not Found')
    return
  }

  const contentType = getMimeType(filePath)
  const etag = buildWeakEtag(stat.size, stat.mtimeMs)
  const rangeHeader = req.headers.range
  const isHead = req.method === 'HEAD'

  if (!rangeHeader && isNotModified(req, etag)) {
    res.writeHead(304, {
      ETag: etag,
      Vary: 'Accept-Encoding',
      ...extraHeaders
    })
    res.end()
    return
  }

  if (rangeHeader) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(rangeHeader)
    if (match) {
      const start = match[1] ? parseInt(match[1], 10) : 0
      const end = match[2] ? parseInt(match[2], 10) : stat.size - 1
      if (start >= 0 && end >= start && end < stat.size) {
        res.writeHead(206, {
          'Content-Type': contentType,
          'Content-Range': `bytes ${start}-${end}/${stat.size}`,
          'Accept-Ranges': 'bytes',
          'Content-Length': String(end - start + 1),
          ETag: etag,
          ...extraHeaders
        })
        if (isHead) {
          res.end()
          return
        }
        await pipePreviewFile(req, res, filePath, { start, end })
        return
      }
    }
  }

  const ext = path.extname(filePath).toLowerCase()
  const encoding =
    COMPRESSIBLE_EXTS.has(ext) &&
    stat.size >= COMPRESS_MIN_BYTES &&
    stat.size <= COMPRESS_MAX_BYTES
      ? negotiateEncoding(req)
      : 'identity'

  if (encoding !== 'identity' && stat.size <= MEMORY_CACHE_MAX_FILE_BYTES) {
    const cacheKey = `file|${filePath}|${stat.size}|${Math.floor(stat.mtimeMs)}|${encoding}`
    let compressed = staticBufferCache.get(cacheKey)
    if (!compressed) {
      const raw = await fs.promises.readFile(filePath)
      const result = await compressPayload(raw, encoding)
      compressed = result.body
      staticBufferCache.set(cacheKey, compressed)
    }
    res.writeHead(200, {
      'Content-Type': contentType,
      'Content-Length': String(compressed.byteLength),
      'Content-Encoding': encoding,
      Vary: 'Accept-Encoding',
      ETag: etag,
      ...extraHeaders
    })
    res.end(isHead ? undefined : compressed)
    return
  }

  res.writeHead(200, {
    'Content-Type': contentType,
    'Content-Length': String(stat.size),
    'Accept-Ranges': 'bytes',
    ETag: etag,
    ...extraHeaders
  })
  if (isHead) {
    res.end()
    return
  }
  await pipePreviewFile(req, res, filePath)
}

const isOriginAllowedForApi = (req: IncomingMessage, allowedOrigins: ReadonlySet<string>): boolean => {
  const origin = req.headers.origin
  if (!origin) return true
  return allowedOrigins.has(origin)
}

const injectBridgeScriptIntoHtml = (
  html: string,
  parentOrigins: string[],
  guard = false
): string => {
  const escapedOrigins = parentOrigins
    .join(',')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
  const src = guard ? `/__amy_thumb_guard.js?v=${THUMB_GUARD_VERSION}` : '/__amy_preview_bridge.js'
  const tag = `<script src="${src}" data-parent-origins="${escapedOrigins}"></script>`
  if (/<head\b[^>]*>/i.test(html)) {
    return html.replace(/<head\b[^>]*>/i, (match) => `${match}\n${tag}`)
  }
  if (/<body\b[^>]*>/i.test(html)) {
    return html.replace(/<body\b[^>]*>/i, (match) => `${match}\n${tag}`)
  }
  return `${tag}\n${html}`
}

export interface WebServerDeps {
  resolveAllowedLocalAssetPath: (rawPath: string) => Promise<string | null>
  /** Optional readiness barrier awaited before executing the first RPC while lazy IPC initializes. */
  ensureIpcReady?: () => Promise<void>
}

export interface RunningWebServers {
  apiServer: http.Server
  previewServer: http.Server
  apiUrl: string
  previewUrl: string
  close: () => Promise<void>
}

export async function startWebServers(deps: WebServerDeps): Promise<RunningWebServers> {
  void pruneExpiredWebExports().catch(() => {})
  const host = getBindHost()
  const apiPort = getApiPort()
  const previewPort = getPreviewPort()
  const allowedParentOrigins = getAllowedParentOrigins()
  const allowedParentOriginSet = new Set(allowedParentOrigins)
  const originsFingerprint = crypto
    .createHash('sha1')
    .update(allowedParentOrigins.join(','))
    .digest('hex')
    .slice(0, 8)
  const webDistRoot = path.resolve(getWebDistRoot())
  const webIndexHtmlPath = path.join(webDistRoot, 'index.html')
  const bridgeBundlePath = path.join(getServerDistRoot(), 'preview-bridge.js')
  const inProcessMcpServer = createAmyMcpServer({
    getWebBaseUrl: () => `http://${host === '0.0.0.0' || host === '::' ? '127.0.0.1' : host}:${apiPort}`,
    invoke: async <T = unknown>(channel: string, ...args: unknown[]): Promise<T> => {
      if (deps.ensureIpcReady) {
        await deps.ensureIpcReady()
      }
      return (await rpcBus.invoke(channel, args)) as T
    }
  })

  // 1. Main API + SPA HTTP Server
  const apiServer = http.createServer(async (req, res) => {
    try {
      const reqUrl = new URL(req.url || '/', `http://${req.headers.host || `${host}:${apiPort}`}`)
      const pathname = reqUrl.pathname
      const isReadMethod = req.method === 'GET' || req.method === 'HEAD'

      // Health / runtime info
      if (req.method === 'GET' && pathname === '/api/health') {
        sendJson(
          res,
          200,
          {
            ok: true,
            version: getAppVersion(),
            previewOrigin: getPreviewOrigin(),
            chromium: checkChromiumAvailability()
          },
          req
        )
        return
      }

      // SSE event stream
      if (req.method === 'GET' && pathname === '/api/events') {
        const lastEventHeader = req.headers['last-event-id']
        const afterSeqParam = reqUrl.searchParams.get('afterSeq')
        const afterSeq = Number(
          (typeof lastEventHeader === 'string' && lastEventHeader) || afterSeqParam || 0
        )

        res.writeHead(200, {
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Cache-Control': 'no-cache, no-transform',
          Connection: 'keep-alive',
          'X-Accel-Buffering': 'no'
        })
        res.write(`: connected seq=${rpcBus.getCurrentSequence()}\n\n`)

        const unsubscribe = rpcBus.subscribeEvents((event) => {
          if (res.destroyed || res.writableEnded) return
          res.write(`id: ${event.sequence}\ndata: ${JSON.stringify(event)}\n\n`)
        }, afterSeq)

        const heartbeat = setInterval(() => {
          if (res.destroyed || res.writableEnded) return
          try {
            res.write(`: heartbeat ${Date.now()}\n\n`)
          } catch {
            // handled on close
          }
        }, 20_000)

        req.on('close', () => {
          clearInterval(heartbeat)
          unsubscribe()
        })
        return
      }

      // Streamable HTTP MCP Endpoint (GET metadata + POST JSON-RPC 2.0)
      if (pathname === '/mcp') {
        if (!isOriginAllowedForApi(req, allowedParentOriginSet)) {
          sendJson(res, 403, { ok: false, error: 'Origin not allowed' })
          return
        }
        if (req.method === 'GET') {
          sendJson(
            res,
            200,
            {
              ok: true,
              transport: 'streamable-http',
              endpoint: '/mcp',
              ...inProcessMcpServer.getMetadata()
            },
            req
          )
          return
        }
        if (req.method === 'POST') {
          const rawBody = await readRequestBody(req, 32 * 1024 * 1024)
          let parsed: unknown
          try {
            parsed = JSON.parse(rawBody.toString('utf-8'))
          } catch {
            sendJson(res, 400, {
              jsonrpc: '2.0',
              id: null,
              error: { code: -32700, message: 'Parse error: invalid JSON' }
            })
            return
          }

          if (Array.isArray(parsed)) {
            if (parsed.length === 0) {
              sendJson(res, 200, {
                jsonrpc: '2.0',
                id: null,
                error: { code: -32600, message: 'Invalid Request: empty batch' }
              })
              return
            }
            const responses = (
              await Promise.all(parsed.map((item) => inProcessMcpServer.handleMessage(item)))
            ).filter((item): item is NonNullable<typeof item> => item !== null)
            if (responses.length === 0) {
              res.writeHead(202)
              res.end()
              return
            }
            sendJson(res, 200, responses, req)
            return
          }

          const response = await inProcessMcpServer.handleMessage(parsed)
          if (!response) {
            res.writeHead(202)
            res.end()
            return
          }
          sendJson(res, 200, response, req)
          return
        }
        res.writeHead(405, { Allow: 'GET, POST' })
        res.end('Method Not Allowed')
        return
      }

      // RPC invoke endpoint
      if (req.method === 'POST' && pathname.startsWith('/api/rpc/')) {
        if (!isOriginAllowedForApi(req, allowedParentOriginSet)) {
          sendJson(res, 403, { ok: false, error: 'Origin not allowed' })
          return
        }
        const channel = decodeURIComponent(pathname.slice('/api/rpc/'.length))
        const rawBody = await readRequestBody(req, 32 * 1024 * 1024)
        let args: unknown[] = []
        if (rawBody.byteLength > 0) {
          const parsed = JSON.parse(rawBody.toString('utf-8')) as { args?: unknown[] }
          if (Array.isArray(parsed?.args)) {
            args = parsed.args
          }
        }
        try {
          if (deps.ensureIpcReady) {
            await deps.ensureIpcReady()
          }
          const result = await rpcBus.invoke(channel, args)
          sendJson(res, 200, { ok: true, result }, req)
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error)
          log.warn('[http-server] RPC invocation error', { channel, message })
          sendJson(res, 200, { ok: false, error: message })
        }
        return
      }

      // Browser file upload endpoint
      if (req.method === 'POST' && pathname === '/api/upload') {
        if (!isOriginAllowedForApi(req, allowedParentOriginSet)) {
          sendJson(res, 403, { ok: false, error: 'Origin not allowed' })
          return
        }
        const rawFileNameHeader = req.headers['x-file-name']
        const queryFileName = reqUrl.searchParams.get('name')
        const decodedName = rawFileNameHeader
          ? decodeURIComponent(String(rawFileNameHeader))
          : queryFileName || 'upload.bin'
        const body = await readRequestBody(req, MAX_UPLOAD_BYTES)
        const saved = await saveUploadedBuffer(body, decodedName)
        sendJson(res, 200, { ok: true, ...saved })
        return
      }

      // Short-lived download token endpoint
      if (isReadMethod && pathname.startsWith('/api/download/')) {
        const token = decodeURIComponent(pathname.slice('/api/download/'.length))
        const entry = resolveDownloadToken(token)
        if (!entry) {
          res.writeHead(404)
          res.end('Download link expired or not found')
          return
        }
        const encodedName = encodeURIComponent(entry.fileName)
        await streamFileWithRange(req, res, entry.filePath, {
          'Content-Disposition': `attachment; filename*=UTF-8''${encodedName}`,
          'Cache-Control': 'no-store'
        })
        return
      }

      // Allowlisted local asset streaming (images, thumbnails, custom fonts, videos)
      if (isReadMethod && pathname === '/api/local-asset') {
        const rawPath = reqUrl.searchParams.get('path') || ''
        const resolved = await deps.resolveAllowedLocalAssetPath(rawPath)
        if (!resolved) {
          res.writeHead(403)
          res.end('Asset path is not allowed or does not exist')
          return
        }
        await streamFileWithRange(req, res, resolved, {
          'Cache-Control': 'private, max-age=300, must-revalidate',
          'X-Content-Type-Options': 'nosniff'
        })
        return
      }

      // Production SPA static files (single async stat + strict isPathInsideDir guard)
      if (isReadMethod) {
        const relPath = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '')
        const candidate = path.resolve(webDistRoot, relPath)
        if (isPathInsideDir(candidate, webDistRoot)) {
          const candidateStat = await fs.promises.stat(candidate).catch(() => null)
          if (candidateStat?.isFile()) {
            const isHashedAsset =
              relPath.startsWith('assets/') && /-[a-zA-Z0-9_-]{8,}\.[^.]+$/.test(relPath)
            await streamFileWithRange(
              req,
              res,
              candidate,
              {
                'Cache-Control':
                  relPath === 'index.html'
                    ? 'no-cache'
                    : isHashedAsset
                      ? 'public, max-age=31536000, immutable'
                      : 'public, max-age=300'
              },
              candidateStat
            )
            return
          }
        }
        const indexStat = await fs.promises.stat(webIndexHtmlPath).catch(() => null)
        if (indexStat?.isFile()) {
          await streamFileWithRange(
            req,
            res,
            webIndexHtmlPath,
            { 'Cache-Control': 'no-cache' },
            indexStat
          )
          return
        }
      }

      res.writeHead(404)
      res.end('Not Found')
    } catch (error) {
      log.error('[http-server] API request failed', {
        url: req.url,
        message: error instanceof Error ? error.message : String(error)
      })
      if (!res.headersSent && !res.destroyed) {
        sendJson(res, 500, {
          ok: false,
          error: error instanceof Error ? error.message : 'Internal Server Error'
        })
      }
    }
  })

  // 2. Isolated Preview Origin HTTP Server (separate port = separate browser origin!)
  const previewServer = http.createServer(async (req, res) => {
    try {
      const reqUrl = new URL(
        req.url || '/',
        `http://${req.headers.host || `${host}:${previewPort}`}`
      )
      const pathname = reqUrl.pathname
      const isReadMethod = req.method === 'GET' || req.method === 'HEAD'

      if (isReadMethod && pathname === '/__amy_thumb_guard.js') {
        const etag = `"thumb-${THUMB_GUARD_VERSION}"`
        const headers: Record<string, string> = {
          'Content-Type': 'application/javascript; charset=utf-8',
          'Cache-Control': 'no-cache',
          'X-Content-Type-Options': 'nosniff',
          ETag: etag
        }
        if (isNotModified(req, etag)) {
          res.writeHead(304, headers)
          res.end()
          return
        }
        res.writeHead(200, {
          ...headers,
          'Content-Length': String(THUMB_GUARD_BODY.byteLength)
        })
        res.end(req.method === 'HEAD' ? undefined : THUMB_GUARD_BODY)
        return
      }

      if (isReadMethod && pathname === '/__amy_preview_bridge.js') {
        const bridgeStat = await fs.promises.stat(bridgeBundlePath).catch(() => null)
        if (!bridgeStat?.isFile()) {
          res.writeHead(404)
          res.end('// preview bridge not built')
          return
        }
        await streamFileWithRange(
          req,
          res,
          bridgeBundlePath,
          {
            'Content-Type': 'application/javascript; charset=utf-8',
            'Cache-Control': 'public, max-age=300, must-revalidate'
          },
          bridgeStat
        )
        return
      }

      // Route: /preview/:mountId/:revision/<relative/path>
      const previewMatch = /^\/preview\/([a-zA-Z0-9_-]+)\/([^/]+)\/(.+)$/.exec(pathname)
      if (isReadMethod && previewMatch) {
        const [, mountId, , relPath] = previewMatch
        const resolvedFile = resolvePreviewMountFile(mountId, relPath)
        if (!resolvedFile) {
          res.writeHead(404)
          res.end('Preview resource not found')
          return
        }

        const fileStat = await fs.promises.stat(resolvedFile).catch(() => null)
        if (!fileStat?.isFile()) {
          res.writeHead(404)
          res.end('Preview resource not found')
          return
        }

        const ext = path.extname(resolvedFile).toLowerCase()
        const frameAncestors = allowedParentOrigins.join(' ')
        const cspHeader = `frame-ancestors 'self' ${frameAncestors}`

        const bridge = reqUrl.searchParams.get('pptBridge') === '1'
        const guard = !bridge && reqUrl.searchParams.get('pptThumbnail') === '1'

        if ((ext === '.html' || ext === '.htm') && (bridge || guard)) {
          const variant = guard ? `thumb-${THUMB_GUARD_VERSION}` : 'b'
          const etag = buildWeakEtag(
            fileStat.size,
            fileStat.mtimeMs,
            `${variant}-${originsFingerprint}`
          )
          const headers: Record<string, string> = {
            'Cache-Control': 'no-cache',
            'Content-Security-Policy': cspHeader,
            ETag: etag,
            Vary: 'Accept-Encoding'
          }
          if (isNotModified(req, etag)) {
            res.writeHead(304, headers)
            res.end()
            return
          }
          const encoding =
            fileStat.size >= COMPRESS_MIN_BYTES && fileStat.size <= COMPRESS_MAX_BYTES
              ? negotiateEncoding(req)
              : 'identity'
          const cacheKey = `${variant}-html|${resolvedFile}|${fileStat.size}|${Math.floor(fileStat.mtimeMs)}|${originsFingerprint}|${encoding}`
          let payload = staticBufferCache.get(cacheKey)
          if (!payload) {
            const rawHtml = await fs.promises.readFile(resolvedFile, 'utf-8')
            const injectedBuf = Buffer.from(
              injectBridgeScriptIntoHtml(rawHtml, allowedParentOrigins, guard),
              'utf-8'
            )
            payload =
              encoding === 'identity'
                ? injectedBuf
                : (await compressPayload(injectedBuf, encoding)).body
            if (payload.byteLength <= MEMORY_CACHE_MAX_FILE_BYTES) {
              staticBufferCache.set(cacheKey, payload)
            }
          }
          res.writeHead(200, {
            'Content-Type': 'text/html; charset=utf-8',
            'Content-Length': String(payload.byteLength),
            ...(encoding !== 'identity' ? { 'Content-Encoding': encoding } : {}),
            ...headers
          })
          res.end(req.method === 'HEAD' ? undefined : payload)
          return
        }

        const isStaticRuntimeJs =
          ext === '.js' && IMMUTABLE_PREVIEW_RUNTIME_FILES.has(path.basename(resolvedFile))
        await streamFileWithRange(
          req,
          res,
          resolvedFile,
          {
            'Cache-Control':
              ext === '.html' || ext === '.htm'
                ? 'no-cache'
                : isStaticRuntimeJs
                  ? 'private, max-age=300, must-revalidate'
                  : 'private, no-cache',
            'Content-Security-Policy': cspHeader,
            'X-Content-Type-Options': 'nosniff'
          },
          fileStat
        )
        return
      }

      res.writeHead(404)
      res.end('Preview Not Found')
    } catch (error) {
      log.error('[preview-server] request failed', {
        url: req.url,
        message: error instanceof Error ? error.message : String(error)
      })
      if (!res.headersSent && !res.destroyed) {
        res.writeHead(500)
        res.end('Preview Internal Server Error')
      }
    }
  })

  await Promise.all([
    new Promise<void>((resolve, reject) => {
      apiServer.once('error', reject)
      apiServer.listen(apiPort, host, () => {
        apiServer.off('error', reject)
        resolve()
      })
    }),
    new Promise<void>((resolve, reject) => {
      previewServer.once('error', reject)
      previewServer.listen(previewPort, host, () => {
        previewServer.off('error', reject)
        resolve()
      })
    })
  ])

  const apiUrl = `http://${host}:${apiPort}`
  const previewUrl = `http://${host}:${previewPort}`
  log.info('[http-server] Amy-PPT Web servers listening', { apiUrl, previewUrl })

  return {
    apiServer,
    previewServer,
    apiUrl,
    previewUrl,
    close: async () => {
      await Promise.all([
        new Promise<void>((resolve) => apiServer.close(() => resolve())),
        new Promise<void>((resolve) => previewServer.close(() => resolve()))
      ])
    }
  }
}

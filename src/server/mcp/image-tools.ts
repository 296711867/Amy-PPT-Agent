import { execFile } from 'node:child_process'
import crypto from 'node:crypto'
import dns from 'node:dns/promises'
import fs from 'node:fs'
import https from 'node:https'
import net from 'node:net'
import path from 'node:path'
import { promisify } from 'node:util'
import { getResourcesRoot } from '../env'

const execFileAsync = promisify(execFile)

const MAX_REMOTE_IMAGE_BYTES = 10 * 1024 * 1024
const REMOTE_DOWNLOAD_TIMEOUT_MS = 15_000
const MAX_REDIRECT_HOPS = 3
const CROP_TIMEOUT_MS = 30_000
const MIN_OUTPUT_DIM = 16
const MAX_OUTPUT_DIM = 4096
const MAX_OUTPUT_PIXELS = 40_000_000

const UTF8_ENV: NodeJS.ProcessEnv = {
  ...process.env,
  PYTHONUTF8: '1',
  PYTHONIOENCODING: 'utf-8'
}

export type ImageCropFocus = 'smart' | 'center' | 'top' | 'bottom' | 'left' | 'right'

export interface CropSlideImageInput {
  inputPath: string
  outputPath: string
  aspectRatio?: string
  width?: number
  height?: number
  maxWidth?: number
  focus?: ImageCropFocus
  cropBox?: { x: number; y: number; width: number; height: number }
  autoTrim?: boolean
  format?: 'png' | 'webp' | 'jpeg'
  quality?: number
}

export interface CropSlideImageResult {
  ok: true
  outputPath: string
  format: string
  originalWidth: number
  originalHeight: number
  width: number
  height: number
  cropBox: { left: number; top: number; right: number; bottom: number }
  bytes: number
}

let cachedPythonForPillow: string | null = null

async function resolvePillowPython(): Promise<string | null> {
  if (cachedPythonForPillow) return cachedPythonForPillow
  const candidates = process.platform === 'win32' ? ['python', 'python3', 'py'] : ['python3', 'python']
  for (const bin of candidates) {
    try {
      const probeArgs = bin === 'py' ? ['-3', '-c', 'import PIL;print(1)'] : ['-c', 'import PIL;print(1)']
      const { stdout } = await execFileAsync(bin, probeArgs, {
        shell: false,
        timeout: 6_000,
        maxBuffer: 64 * 1024,
        windowsHide: true,
        env: UTF8_ENV
      })
      if (String(stdout || '').trim() === '1') {
        cachedPythonForPillow = bin
        return bin
      }
    } catch {
      // Try next candidate
    }
  }
  return null
}

function assertBoundedDim(name: string, val: number | undefined, minVal: number, maxVal: number): number | undefined {
  if (val === undefined) return undefined
  if (typeof val !== 'number' || !Number.isFinite(val)) {
    throw new Error(`Invalid ${name}: must be a finite number.`)
  }
  const intVal = Math.floor(val)
  if (intVal < minVal || intVal > maxVal) {
    throw new Error(`${name} must be between ${minVal} and ${maxVal} (got ${intVal}).`)
  }
  return intVal
}

/**
 * Smart crop, aspect-ratio fit, or panel-slice a slide image via bundled Pillow worker.
 * Enforces EXIF transpose, non-overwrite guard (including symlink/realpath check),
 * explicit dimension bounds, and ASCII JSON IPC.
 */
export async function cropSlideImage(args: CropSlideImageInput): Promise<CropSlideImageResult> {
  if (!args.inputPath || args.inputPath.includes('\0') || !args.outputPath || args.outputPath.includes('\0')) {
    throw new Error('Invalid image path.')
  }
  const resolvedInput = path.resolve(args.inputPath)
  const resolvedOutput = path.resolve(args.outputPath)
  if (resolvedInput.toLowerCase() === resolvedOutput.toLowerCase()) {
    throw new Error('Output path must not overwrite the source image file.')
  }

  const inputStat = await fs.promises.lstat(resolvedInput)
  if (inputStat.isSymbolicLink() || !inputStat.isFile()) {
    throw new Error(`Input is not a regular image file: ${path.basename(resolvedInput)}`)
  }
  const realInput = await fs.promises.realpath(resolvedInput)

  // Reject symlink output targets and verify non-overwrite via realpath + inode equality
  try {
    const outStat = await fs.promises.lstat(resolvedOutput)
    if (outStat.isSymbolicLink()) {
      throw new Error('Output path must not be a symbolic link.')
    }
    if (outStat.isDirectory()) {
      throw new Error('Output path must be a file path, not a directory.')
    }
    const realOutput = await fs.promises.realpath(resolvedOutput)
    if (
      realInput.toLowerCase() === realOutput.toLowerCase() ||
      (inputStat.ino > 0 && inputStat.dev === outStat.dev && inputStat.ino === outStat.ino)
    ) {
      throw new Error('Output path must not overwrite the source image file.')
    }
  } catch (err) {
    const code = (err as NodeJS.ErrnoException)?.code
    if (code !== 'ENOENT') throw err
  }

  const width = assertBoundedDim('width', args.width, MIN_OUTPUT_DIM, MAX_OUTPUT_DIM)
  const height = assertBoundedDim('height', args.height, MIN_OUTPUT_DIM, MAX_OUTPUT_DIM)
  const maxWidth = assertBoundedDim('maxWidth', args.maxWidth, 64, MAX_OUTPUT_DIM)
  if (width && height && width * height > MAX_OUTPUT_PIXELS) {
    throw new Error('Requested output dimensions exceed maximum pixel limit.')
  }
  const quality = assertBoundedDim('quality', args.quality, 50, 98)

  const scriptPath = path.join(getResourcesRoot(), 'scripts', 'image-crop.py')
  if (!fs.existsSync(scriptPath)) {
    throw new Error(`Image cropper script missing: ${scriptPath}`)
  }

  const pyBin = await resolvePillowPython()
  if (!pyBin) {
    throw new Error('Python Pillow is not installed on this host (required for amy_crop_image).')
  }

  const pyArgs: string[] = [
    ...(pyBin === 'py' ? ['-3'] : []),
    scriptPath,
    '--input',
    resolvedInput,
    '--output',
    resolvedOutput,
    '--focus',
    args.focus || 'smart'
  ]
  if (args.aspectRatio) pyArgs.push('--aspect-ratio', String(args.aspectRatio))
  if (width) pyArgs.push('--width', String(width))
  if (height) pyArgs.push('--height', String(height))
  if (maxWidth) pyArgs.push('--max-width', String(maxWidth))
  if (args.autoTrim) pyArgs.push('--auto-trim')
  if (args.format) pyArgs.push('--format', args.format)
  if (quality) pyArgs.push('--quality', String(quality))
  if (args.cropBox) {
    pyArgs.push(
      '--crop-box',
      `${args.cropBox.x},${args.cropBox.y},${args.cropBox.width},${args.cropBox.height}`
    )
  }

  const { stdout } = await execFileAsync(pyBin, pyArgs, {
    shell: false,
    timeout: CROP_TIMEOUT_MS,
    maxBuffer: 2 * 1024 * 1024,
    windowsHide: true,
    env: UTF8_ENV
  })

  const parsed = JSON.parse(String(stdout || '').trim()) as CropSlideImageResult
  if (!parsed?.ok) {
    throw new Error('Image cropper returned unexpected output.')
  }
  return parsed
}

// ─── SSRF-Safe Public Web Image Downloader (Bitwise IPv4/IPv6 + Pinned DNS) ──

function isPrivateOrReservedIpv4Octets(a: number, b: number, c: number, _d: number): boolean {
  if (a === 0 || a === 10 || a === 127) return true
  if (a === 100 && b >= 64 && b <= 127) return true // CGNAT 100.64.0.0/10
  if (a === 169 && b === 254) return true // Link-local / cloud metadata 169.254.0.0/16
  if (a === 172 && b >= 16 && b <= 31) return true // RFC1918 172.16.0.0/12
  if (a === 192 && b === 0 && c === 0) return true // IETF Protocol Assignments 192.0.0.0/24
  if (a === 192 && b === 0 && c === 2) return true // TEST-NET-1
  if (a === 192 && b === 168) return true // RFC1918 192.168.0.0/16
  if (a === 198 && (b === 18 || b === 19)) return true // Benchmarking 198.18.0.0/15
  if (a === 198 && b === 51 && c === 100) return true // TEST-NET-2
  if (a === 203 && b === 0 && c === 113) return true // TEST-NET-3
  if (a >= 224) return true // Multicast & reserved 224.0.0.0/4+
  return false
}

function parseIpv6ToHextets(raw: string): number[] | null {
  const ip = raw.split('%')[0].toLowerCase()
  if (!ip) return null

  const dblIdx = ip.indexOf('::')
  if (dblIdx !== -1 && ip.indexOf('::', dblIdx + 2) !== -1) return null

  const parseSegmentList = (segStr: string): number[] | null => {
    if (!segStr) return []
    const parts = segStr.split(':')
    const out: number[] = []
    for (let i = 0; i < parts.length; i += 1) {
      const part = parts[i]
      if (part.includes('.')) {
        if (i !== parts.length - 1 || net.isIPv4(part) === false) return null
        const octets = part.split('.').map(Number)
        out.push((octets[0] << 8) | octets[1], (octets[2] << 8) | octets[3])
      } else {
        if (!/^[0-9a-f]{1,4}$/.test(part)) return null
        out.push(parseInt(part, 16))
      }
    }
    return out
  }

  if (dblIdx === -1) {
    const hextets = parseSegmentList(ip)
    return hextets && hextets.length === 8 ? hextets : null
  }

  const left = parseSegmentList(ip.slice(0, dblIdx))
  const right = parseSegmentList(ip.slice(dblIdx + 2))
  if (!left || !right) return null
  const missing = 8 - (left.length + right.length)
  if (missing < 1) return null
  return [...left, ...new Array<number>(missing).fill(0), ...right]
}

export function isPrivateOrReservedIp(ip: string): boolean {
  let clean = ip.trim().toLowerCase()
  if (clean.startsWith('[') && clean.endsWith(']')) {
    clean = clean.slice(1, -1)
  }
  // Strip IPv6 zone ID if present
  const zoneFree = clean.split('%')[0]
  const v = net.isIP(zoneFree)
  if (v === 4) {
    const parts = zoneFree.split('.').map(Number)
    if (parts.length !== 4 || parts.some((n) => !Number.isFinite(n))) return true
    return isPrivateOrReservedIpv4Octets(parts[0], parts[1], parts[2], parts[3])
  }
  if (v === 6) {
    const h = parseIpv6ToHextets(zoneFree)
    if (!h) return true
    const allZeroPrefix6 = h[0] === 0 && h[1] === 0 && h[2] === 0 && h[3] === 0 && h[4] === 0 && h[5] === 0
    // Unspecified (::) and Loopback (::1)
    if (allZeroPrefix6 && h[6] === 0 && (h[7] === 0 || h[7] === 1)) return true
    // IPv4-compatible (::/96) and IPv4-mapped (::ffff:0:0/96) — covers BOTH dotted & hex forms!
    if (
      h[0] === 0 &&
      h[1] === 0 &&
      h[2] === 0 &&
      h[3] === 0 &&
      h[4] === 0 &&
      (h[5] === 0xffff || h[5] === 0)
    ) {
      return isPrivateOrReservedIpv4Octets(h[6] >> 8, h[6] & 0xff, h[7] >> 8, h[7] & 0xff)
    }
    // IPv4-translated (::ffff:0:0:0/96)
    if (h[0] === 0 && h[1] === 0 && h[2] === 0 && h[3] === 0 && h[4] === 0xffff && h[5] === 0) {
      return isPrivateOrReservedIpv4Octets(h[6] >> 8, h[6] & 0xff, h[7] >> 8, h[7] & 0xff)
    }
    // NAT64 well-known (64:ff9b::/96) and local-use (64:ff9b:1::/48)
    if (h[0] === 0x0064 && h[1] === 0xff9b) {
      if (h[2] === 0x0001) return true
      if (h[2] === 0 && h[3] === 0 && h[4] === 0 && h[5] === 0) {
        return isPrivateOrReservedIpv4Octets(h[6] >> 8, h[6] & 0xff, h[7] >> 8, h[7] & 0xff)
      }
    }
    // 6to4 (2002::/16) — embeds IPv4 in hextets 1..2
    if (h[0] === 0x2002) {
      return isPrivateOrReservedIpv4Octets(h[1] >> 8, h[1] & 0xff, h[2] >> 8, h[2] & 0xff)
    }
    // Teredo (2001:0000::/32) & Documentation (2001:db8::/32) & Discard (100::/64)
    if (h[0] === 0x2001 && (h[1] === 0x0000 || h[1] === 0x0db8)) return true
    if (h[0] === 0x0100 && h[1] === 0 && h[2] === 0 && h[3] === 0) return true
    // Unique Local Addresses (fc00::/7)
    if ((h[0] & 0xfe00) === 0xfc00) return true
    // Link-Local (fe80::/10) and deprecated Site-Local (fec0::/10)
    if ((h[0] & 0xffc0) === 0xfe80 || (h[0] & 0xffc0) === 0xfec0) return true
    // Multicast (ff00::/8)
    if ((h[0] & 0xff00) === 0xff00) return true
    return false
  }
  return true
}

export interface SafeResolvedHttpsTarget {
  url: URL
  pinnedIp: string
  family: 4 | 6
}

export async function resolveSafePublicHttpsTarget(rawUrl: string): Promise<SafeResolvedHttpsTarget> {
  let parsed: URL
  try {
    parsed = new URL(rawUrl)
  } catch {
    throw new Error('Invalid download URL.')
  }
  if (parsed.protocol !== 'https:') {
    throw new Error('Only HTTPS image URLs are allowed.')
  }
  if (parsed.username || parsed.password) {
    throw new Error('Credentials in image URL are forbidden.')
  }
  const rawHost = parsed.hostname.toLowerCase()
  const unbracketed =
    rawHost.startsWith('[') && rawHost.endsWith(']') ? rawHost.slice(1, -1) : rawHost
  const normalizedHost = unbracketed.replace(/\.+$/, '')
  if (
    !normalizedHost ||
    normalizedHost === 'localhost' ||
    normalizedHost.endsWith('.local') ||
    normalizedHost.endsWith('.internal') ||
    normalizedHost.endsWith('.localhost')
  ) {
    throw new Error(`Blocked local hostname: ${rawHost}`)
  }

  const literalFamily = net.isIP(normalizedHost)
  if (literalFamily === 4 || literalFamily === 6) {
    if (isPrivateOrReservedIp(normalizedHost)) {
      throw new Error(`Blocked non-public IP address: ${normalizedHost}`)
    }
    return { url: parsed, pinnedIp: normalizedHost, family: literalFamily }
  }

  const records = await dns.lookup(normalizedHost, { all: true })
  if (!records || records.length === 0) {
    throw new Error(`DNS resolution failed for host: ${normalizedHost}`)
  }
  for (const rec of records) {
    if (isPrivateOrReservedIp(rec.address)) {
      throw new Error(`Blocked host resolving to private/reserved IP: ${normalizedHost}`)
    }
  }
  const primary = records[0]
  const family: 4 | 6 = primary.family === 6 ? 6 : 4
  return { url: parsed, pinnedIp: primary.address, family }
}

export async function assertSafePublicHttpsUrl(rawUrl: string): Promise<URL> {
  const target = await resolveSafePublicHttpsTarget(rawUrl)
  return target.url
}

export function detectImageBufferFormat(buf: Buffer): 'png' | 'jpeg' | 'webp' | 'gif' | null {
  if (buf.byteLength < 12) return null
  // PNG
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return 'png'
  // JPEG
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpeg'
  // GIF87a / GIF89a (6-byte header)
  if (
    buf[0] === 0x47 &&
    buf[1] === 0x49 &&
    buf[2] === 0x46 &&
    buf[3] === 0x38 &&
    (buf[4] === 0x37 || buf[4] === 0x39) &&
    buf[5] === 0x61
  ) {
    return 'gif'
  }
  // RIFF....WEBP
  if (
    buf[0] === 0x52 &&
    buf[1] === 0x49 &&
    buf[2] === 0x46 &&
    buf[3] === 0x46 &&
    buf[8] === 0x57 &&
    buf[9] === 0x45 &&
    buf[10] === 0x42 &&
    buf[11] === 0x50
  ) {
    return 'webp'
  }
  return null
}

function pinnedHttpsGet(
  target: SafeResolvedHttpsTarget,
  remainingMs: number
): Promise<{ status: number; location?: string; contentLength: number; buffer?: Buffer }> {
  return new Promise((resolve, reject) => {
    if (remainingMs <= 0) {
      reject(new Error('Image download timed out.'))
      return
    }
    const req = https.request(
      {
        protocol: 'https:',
        hostname: target.url.hostname.replace(/^\[|\]$/g, ''),
        port: target.url.port ? Number(target.url.port) : 443,
        path: `${target.url.pathname}${target.url.search}`,
        method: 'GET',
        headers: {
          Host: target.url.host,
          'User-Agent': 'Amy-PPT-MCP/2.0',
          Accept: 'image/avif,image/webp,image/png,image/jpeg,image/gif,*/*;q=0.5'
        },
        servername: net.isIP(target.url.hostname.replace(/^\[|\]$/g, ''))
          ? undefined
          : target.url.hostname,
        // Pin socket directly to the pre-validated IP so DNS rebinding (TOCTOU) is impossible
        lookup: (_hostname, _opts, cb) => {
          cb(null, target.pinnedIp, target.family)
        }
      },
      (res) => {
        const status = res.statusCode || 0
        const locationHeader = res.headers.location
        const location = Array.isArray(locationHeader) ? locationHeader[0] : locationHeader
        const contentLength = Number(res.headers['content-length'] || 0)

        if (status >= 300 && status < 400) {
          res.resume()
          resolve({ status, location, contentLength })
          return
        }
        if (status < 200 || status >= 300) {
          res.resume()
          reject(new Error(`Image download failed with HTTP ${status}`))
          return
        }
        if (contentLength > MAX_REMOTE_IMAGE_BYTES) {
          res.destroy()
          reject(
            new Error(
              `Remote image exceeds ${Math.round(MAX_REMOTE_IMAGE_BYTES / 1024 / 1024)}MB limit.`
            )
          )
          return
        }

        const chunks: Buffer[] = []
        let total = 0
        res.on('data', (chunk: Buffer) => {
          total += chunk.byteLength
          if (total > MAX_REMOTE_IMAGE_BYTES) {
            res.destroy()
            req.destroy()
            reject(
              new Error(
                `Remote image exceeds ${Math.round(MAX_REMOTE_IMAGE_BYTES / 1024 / 1024)}MB limit.`
              )
            )
            return
          }
          chunks.push(chunk)
        })
        res.on('end', () => {
          resolve({ status, contentLength: total, buffer: Buffer.concat(chunks) })
        })
        res.on('error', reject)
      }
    )

    req.setTimeout(remainingMs, () => {
      req.destroy(new Error('Image download timed out.'))
    })
    req.on('error', reject)
    req.end()
  })
}

/**
 * Download an image from a public HTTPS URL with DNS-pinned hop-by-hop SSRF protection,
 * shared request deadline, byte limit, and image magic-bytes verification.
 */
export async function downloadPublicImageSafe(args: {
  url: string
  outputDir: string
  fileStem?: string
}): Promise<{ path: string; format: 'png' | 'jpeg' | 'webp' | 'gif'; bytes: number; sha256: string }> {
  let currentUrl = args.url.trim()
  const deadline = Date.now() + REMOTE_DOWNLOAD_TIMEOUT_MS
  let buffer: Buffer | undefined

  for (let hop = 0; hop <= MAX_REDIRECT_HOPS; hop += 1) {
    const target = await resolveSafePublicHttpsTarget(currentUrl)
    const remainingMs = deadline - Date.now()
    const res = await pinnedHttpsGet(target, remainingMs)
    if (res.status >= 300 && res.status < 400) {
      if (!res.location || hop === MAX_REDIRECT_HOPS) {
        throw new Error('Too many redirects or invalid redirect location.')
      }
      currentUrl = new URL(res.location, target.url).toString()
      continue
    }
    buffer = res.buffer
    break
  }

  if (!buffer || buffer.byteLength === 0) {
    throw new Error('Empty image response body.')
  }

  const fmt = detectImageBufferFormat(buffer)
  if (!fmt) {
    throw new Error('Downloaded file is not a valid PNG, JPEG, WebP, or GIF image.')
  }

  const sha256 = crypto.createHash('sha256').update(buffer).digest('hex')
  const safeStem = (args.fileStem || `web-${sha256.slice(0, 10)}`)
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 40)
  const ext = fmt === 'jpeg' ? 'jpg' : fmt
  await fs.promises.mkdir(args.outputDir, { recursive: true })
  const outPath = path.join(args.outputDir, `${safeStem || 'web-img'}.${ext}`)
  try {
    const existing = await fs.promises.lstat(outPath)
    if (existing.isSymbolicLink() || existing.isDirectory()) {
      throw new Error('Destination image path is a symlink or directory.')
    }
  } catch (err) {
    if ((err as NodeJS.ErrnoException)?.code !== 'ENOENT') throw err
  }
  await fs.promises.writeFile(outPath, buffer)

  return { path: outPath, format: fmt, bytes: buffer.byteLength, sha256 }
}

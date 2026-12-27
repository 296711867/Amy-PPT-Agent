import { lookup } from 'node:dns/promises'
import { randomUUID } from 'node:crypto'
import { lstat, mkdir, realpath, writeFile } from 'node:fs/promises'
import http from 'node:http'
import https from 'node:https'
import { BlockList, isIP } from 'node:net'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { load } from 'cheerio'
import type { Browser } from 'playwright-core'
import { z } from 'zod'
import { isPathInsideDir } from '@shared/path-safety'
import { getWebExportsRoot } from '../env'
import { detectChromiumExecutable } from '../renderer/chromium'
import { detectImageBufferFormat, isPrivateOrReservedIp } from './image-tools'

/**
 * Chromium 实际导出为 detectChromiumExecutable()。
 *
 * 安全设计：
 * 1. 所有实际 HTTP(S) 连接均使用经过校验的固定 DNS 地址。
 * 2. 所有重定向均由 Node 逐跳处理。
 * 3. 浏览器通过 route.fulfill 接收响应，禁止自行建立网络连接。
 * 4. 不使用共享页面池，不携带登录状态，不接受浏览器下载。
 * 5. 单个响应最多 10 MiB，整个任务共享时间和流量预算。
 *
 * image-tools.ts 当前的 downloadPublicImageSafe 仅支持 HTTPS，
 * 且没有逐跳自定义 IP 策略和 AbortSignal 注入入口。
 * 因此这里复用其 IP 检查和图片魔数检测，并使用更严格的统一传输层。
 */

export interface ExtractWebAssetsInput {
  url: string
  mode?: 'static' | 'browser' | 'screenshot'
  maxImages?: number
  minWidth?: number
  downloadTop?: number
  outputDir?: string
  captureScreenshot?: boolean
  timeoutMs?: number
}

export const webInput = z.strictObject({
  url: z.string().trim().min(1).max(8192),
  mode: z.enum(['static', 'browser', 'screenshot']).default('browser'),
  maxImages: z.int().min(1).max(30).default(12),
  minWidth: z.int().nonnegative().default(240),
  downloadTop: z.int().min(0).max(10).default(0),
  outputDir: z.string().trim().min(1).optional(),
  captureScreenshot: z.boolean().default(false),
  timeoutMs: z.int().positive().max(30000).default(18000)
})

const limit = 10 * 1024 * 1024
const tempRoot = path.join(tmpdir(), 'amy-ppt-web-assets')

const wall =
  /verify (?:that )?you are human|captcha challenge|sign in to continue|log in to continue|请先登录|登录后(?:访问|查看)|人机验证|安全验证|just a moment\.\.\./i

const challenge =
  'input[type=password],iframe[src*="turnstile" i],iframe[src*="recaptcha" i],#captcha,.captcha,iframe[src*="captcha" i],.g-recaptcha,.h-captcha,#challenge-form,[data-sitekey],#login-wall,.login-wall'

const hidden =
  '#onetrust-banner-sdk,#cookie-banner,.cookie-banner,.cookie-consent,#cookie-consent,.cookie-popup,#age-gate,.age-gate,.age-verification'

const excluded = new BlockList()

excluded.addSubnet('2001::', 23, 'ipv6')
excluded.addSubnet('2002::', 16, 'ipv6')
excluded.addSubnet('3fff::', 20, 'ipv6')

export function isBenchmarkRangeIp(ip: string): boolean {
  return /^198\.1[89]\./.test(ip.trim())
}

function publicIp(ip: string): boolean {
  if (isPrivateOrReservedIp(ip) || ip.includes('%')) return false

  if (isIP(ip) === 4) {
    return !ip.startsWith('192.88.99.')
  }

  // 仅允许 IPv6 全球单播地址。
  // 同时拒绝 IPv4-mapped、IPv4-compatible、NAT64、ULA 和链路本地地址。
  return /^[23][a-f0-9]{3}:/i.test(ip) && !excluded.check(ip, 'ipv6')
}

function parseUrl(raw: string, base?: URL): URL {
  if (!raw || raw.length > 8192) {
    throw new Error('Invalid URL length')
  }

  const u = new URL(raw, base)
  const host = u.hostname.replace(/^\[|\]$/g, '').replace(/\.+$/, '')

  if (
    !/^https?:$/.test(u.protocol) ||
    u.username ||
    u.password ||
    !host ||
    /(?:^|\.)(localhost|local|internal|home\.arpa)$/.test(host) ||
    (isIP(host) ? !publicIp(host) : !host.includes('.'))
  ) {
    throw new Error('Public HTTP(S) URL required')
  }

  return u
}

function bounded<T>(task: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    const stop = () => reject(signal.reason)

    signal.addEventListener('abort', stop, { once: true })

    if (signal.aborted) stop()

    task.then(resolve, reject).finally(() => {
      signal.removeEventListener('abort', stop)
    })
  })
}

function transport(signal: AbortSignal) {
  const pins = new Map<string, Promise<string>>()

  let remaining = 96 * 1024 * 1024
  let requests = 240

  function pin(u: URL): Promise<string> {
    signal.throwIfAborted()

    const host = u.hostname.replace(/^\[|\]$/g, '')
    let target = pins.get(host)

    if (!target) {
      if (pins.size >= 96) {
        throw new Error('Too many hosts')
      }

      target = bounded(lookup(host, { all: true, verbatim: true }), signal).then((records) => {
        if (!records.length || records.some((r) => !publicIp(r.address))) {
          if (records.some((r) => isBenchmarkRangeIp(r.address))) {
            throw new Error(
              'NON_PUBLIC_DNS_ANSWER: Target domain resolved to 198.18.0.0/15 non-public benchmark range (often caused by local proxy Fake-IP DNS). Blocked to preserve SSRF protection; adjust proxy DNS/TUN settings or use a supported browser capture path.'
            )
          }
          throw new Error('Non-public DNS answer')
        }

        return (records.find((r) => r.family === 4) ?? records[0]).address
      })

      pins.set(host, target)
    }

    return target
  }

  async function get(start: URL, accept = '*/*') {
    let url = start

    for (let hop = 0; hop <= 4; hop++) {
      if (--requests < 0 || remaining <= 0) {
        throw new Error('Request budget exceeded')
      }

      const address = await pin(url)
      const host = url.hostname.replace(/^\[|\]$/g, '')
      const client = url.protocol === 'https:' ? https : http

      const response = await new Promise<http.IncomingMessage>((resolve, reject) => {
        client
          .get(
            url,
            {
              agent: false,
              signal,
              family: isIP(address),
              lookup: (_name, _opts, cb) => cb(null, address, isIP(address)),
              servername: isIP(host) ? undefined : host,
              headers: {
                Host: url.host,
                Accept: accept,
                'Accept-Encoding': 'identity',
                'User-Agent': 'Amy-PPT-MCP/2.0'
              }
            },
            resolve
          )
          .once('error', reject)
      })

      const status = response.statusCode ?? 0
      const headers = response.headers

      if (status >= 300 && status < 400) {
        response.destroy()

        if (!headers.location) {
          throw new Error('Invalid redirect')
        }

        const nextUrl = parseUrl(headers.location, url)
        if (url.protocol === 'https:' && nextUrl.protocol !== 'https:') {
          throw new Error('HTTPS downgrade redirect is forbidden')
        }
        url = nextUrl
        continue
      }

      if (
        Number(headers['content-length']) > limit ||
        (headers['content-encoding'] && headers['content-encoding'] !== 'identity')
      ) {
        response.destroy()
        throw new Error('Oversized or encoded response')
      }

      const chunks: Buffer[] = []
      let size = 0

      for await (const chunk of response) {
        size += chunk.length
        remaining -= chunk.length

        if (size > limit || remaining < 0) {
          throw new Error('Response byte limit exceeded')
        }

        chunks.push(chunk)
      }

      return {
        url,
        status,
        headers,
        body: Buffer.concat(chunks, size)
      }
    }

    throw new Error('Too many redirects')
  }

  return { get, pin }
}

type Net = ReturnType<typeof transport>
type Reply = Awaited<ReturnType<Net['get']>>

/**
 * MCP 文件操作限制在系统临时目录或 Amy Web 导出目录。
 * 拒绝 UNC、设备路径、ADS 和符号链接目录。
 */
export async function managedPath(raw: string, directory = false): Promise<string> {
  if (/^[\\/]{2}|\0/.test(raw) || raw.replace(/^[a-z]:[\\/]/i, '').includes(':')) {
    throw new Error('Invalid path')
  }

  const target = path.resolve(raw)
  const root = isPathInsideDir(target, tmpdir()) ? tmpdir() : getWebExportsRoot()

  if (!isPathInsideDir(target, root)) {
    throw new Error('Use a temporary directory or Amy web exports')
  }

  let current = await realpath(root)
  const parts = path.relative(root, target).split(path.sep).filter(Boolean)

  for (const [i, part] of parts.entries()) {
    current = path.join(current, part)

    if (directory) {
      await mkdir(current, { recursive: true, mode: 0o700 })
    }

    const stat = await lstat(current)

    if (
      stat.isSymbolicLink() ||
      (directory || i < parts.length - 1 ? !stat.isDirectory() : !stat.isFile())
    ) {
      throw new Error('Invalid file or directory')
    }
  }

  if (!directory && !parts.length) {
    throw new Error('Missing filename')
  }

  return current
}

type Kind = 'image' | 'background' | 'logo' | 'poster'

interface Raw {
  src: string
  kind: Kind
  width: number
  height: number
  alt: string
  srcset?: string
  css?: string
  inlineSvg?: boolean
}

export interface DeclaredFontFaceEvidence {
  family: string
  weight: string
  style: string
  unicodeRange?: string
  source?: string
}

export interface LoadedFontEvidence {
  family: string
  weight: string
  style: string
  status: string
  unicodeRange?: string
}

export interface RenderedFontEvidence {
  role: 'heading' | 'body' | 'label' | 'number'
  family: string
  sampleText: string
  fontSize: string
  fontWeight: string
  platformFonts?: Array<{
    familyName: string
    glyphCount: number
    isCustomFont: boolean
  }>
}

export interface FontEvidence {
  declared: DeclaredFontFaceEvidence[]
  loaded: LoadedFontEvidence[]
  rendered: RenderedFontEvidence[]
}

const emptyFontEvidence = (): FontEvidence => ({
  declared: [],
  loaded: [],
  rendered: []
})

export function extractDeclaredFontFacesFromCss(
  css: string,
  maxItems = 40
): DeclaredFontFaceEvidence[] {
  const results: DeclaredFontFaceEvidence[] = []
  const seen = new Set<string>()
  const clipped = css.slice(0, 200000)
  for (const match of clipped.matchAll(/@font-face\s*\{([\s\S]*?)\}/gi)) {
    const block = match[1] || ''
    const pick = (prop: string): string => {
      const m = block.match(new RegExp(`(?:^|;)\\s*${prop}\\s*:\\s*([^;]+)`, 'i'))
      return m?.[1]?.trim() || ''
    }
    const rawFamily = pick('font-family')
    const family = rawFamily.split(',')[0]?.trim().replace(/^['"]|['"]$/g, '').slice(0, 120) || ''
    if (!family) continue
    const weight = (pick('font-weight') || '400').slice(0, 40)
    const style = (pick('font-style') || 'normal').slice(0, 40)
    const unicodeRange = pick('unicode-range').slice(0, 200) || undefined
    const srcMatch = pick('src').match(/url\(\s*['"]?([^'")\s]+)['"]?\s*\)/i)
    const source = srcMatch?.[1]?.slice(0, 500) || undefined
    const key = `${family}::${weight}::${style}::${source || ''}`
    if (seen.has(key)) continue
    seen.add(key)
    results.push({
      family,
      weight,
      style,
      ...(unicodeRange ? { unicodeRange } : {}),
      ...(source ? { source } : {})
    })
    if (results.length >= maxItems) break
  }
  return results
}

interface Snapshot {
  base: string
  limited: boolean
  items: Raw[]
  palette: {
    backgrounds: string[]
    accents: string[]
    texts: string[]
    fonts: string[]
  }
  fontEvidence: FontEvidence
}

function scanStatic(doc: Reply): Snapshot {
  const $ = load(doc.body.toString('utf8'))

  $('script,noscript,template').remove()

  const items: Raw[] = []
  const fontEvidence = emptyFontEvidence()

  const limited =
    $(challenge).length > 0 || wall.test($('title,h1,body').text().slice(0, 16000))

  if (!limited) {
    const cssChunks: string[] = []
    $('style')
      .slice(0, 60)
      .each((_, el) => {
        const text = $(el).text()
        if (text) cssChunks.push(text)
      })
    if (cssChunks.length > 0) {
      fontEvidence.declared.push(...extractDeclaredFontFacesFromCss(cssChunks.join('\n')))
    }

    $(
      'img, picture source,video[poster],link[rel*="icon" i],svg use,svg image,svg[id*="logo" i],[style],style'
    )
      .slice(0, 3000)
      .each((_, el) => {
        const e = $(el)
        const a = (key: string) => e.attr(key) ?? ''

        const kind: Kind = e.is('video')
          ? 'poster'
          : e.is('link,use,image,svg')
            ? 'logo'
            : 'image'

        items.push({
          inlineSvg: e.is('svg'),
          src: e.is('svg')
            ? '#' + encodeURIComponent(a('id'))
            : kind === 'poster'
              ? a('poster')
              : kind === 'logo'
                ? a('href') || a('xlink:href')
                : e.is('img,source')
                  ? a('src') || a('data-src')
                  : '',
          kind,
          width: parseInt(a('width') || a('sizes'), 10) || 0,
          height: parseInt(a('height'), 10) || 0,
          alt: a('alt') || a('aria-label') || a('title'),
          srcset: a('srcset') || a('data-srcset'),
          css: e.is('style') ? e.text() : a('style')
        })
      })
  }

  return {
    base: $('base[href]').first().attr('href') || doc.url.href,
    limited,
    items,
    palette: {
      backgrounds: [],
      accents: [],
      texts: [],
      fonts: []
    },
    fontEvidence
  }
}

/**
 * 此函数由 Playwright 在页面上下文运行。
 * 不引用 Node 模块或外部运行时闭包。
 */
function scanDom(args: { challenge: string; wall: string }): Snapshot {
  const items: Raw[] = []

  const palette: Snapshot['palette'] = {
    backgrounds: [],
    accents: [],
    texts: [],
    fonts: []
  }

  const fontEvidence: FontEvidence = {
    declared: [],
    loaded: [],
    rendered: []
  }

  const visible = (e: Element) =>
    e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden'

  const limited =
    Array.from(document.querySelectorAll(args.challenge)).some(visible) ||
    new RegExp(args.wall, 'i').test(
      document.title + '\n' + document.body.innerText.slice(0, 8000)
    )

  if (!limited) {
    const add = (list: string[], s: string) => {
      if (
        s &&
        s !== 'transparent' &&
        s !== 'rgba(0, 0, 0, 0)' &&
        list.length < 10 &&
        !list.includes(s)
      ) {
        list.push(s.slice(0, 180))
      }
    }

    // 1. Declared @font-face rules from readable stylesheets
    const declaredSeen = new Set<string>()
    for (const sheet of Array.from(document.styleSheets)) {
      try {
        for (const rule of Array.from(sheet.cssRules)) {
          if (rule.type === CSSRule.FONT_FACE_RULE && fontEvidence.declared.length < 40) {
            const ffRule = rule as CSSFontFaceRule
            const st = ffRule.style
            const family = (st.getPropertyValue('font-family') || '')
              .split(',')[0]
              .trim()
              .replace(/^['"]|['"]$/g, '')
              .slice(0, 120)
            if (!family) continue
            const weight = (st.getPropertyValue('font-weight') || '400').trim().slice(0, 40)
            const style = (st.getPropertyValue('font-style') || 'normal').trim().slice(0, 40)
            const unicodeRange = (st.getPropertyValue('unicode-range') || '').trim().slice(0, 200)
            const srcRaw = st.getPropertyValue('src') || ''
            const srcMatch = srcRaw.match(/url\(\s*['"]?([^'")\s]+)['"]?\s*\)/i)
            const source = srcMatch?.[1]?.slice(0, 500)
            const key = `${family}::${weight}::${style}::${source || ''}`
            if (declaredSeen.has(key)) continue
            declaredSeen.add(key)
            fontEvidence.declared.push({
              family,
              weight,
              style,
              ...(unicodeRange ? { unicodeRange } : {}),
              ...(source ? { source } : {})
            })
          }
        }
      } catch {
        // Cross-origin stylesheet unreadable via CSSOM; ignore gracefully
      }
    }

    // 2. Runtime loaded FontFaces from document.fonts
    if (document.fonts && typeof document.fonts.forEach === 'function') {
      const loadedSeen = new Set<string>()
      document.fonts.forEach((face: FontFace) => {
        if (fontEvidence.loaded.length >= 40) return
        const family = String(face.family || '').replace(/^['"]|['"]$/g, '').slice(0, 120)
        const weight = String(face.weight || '400').slice(0, 40)
        const style = String(face.style || 'normal').slice(0, 40)
        const status = String(face.status || 'unloaded').slice(0, 40)
        const unicodeRange = face.unicodeRange ? String(face.unicodeRange).slice(0, 200) : undefined
        const key = `${family}::${weight}::${style}::${status}`
        if (!family || loadedSeen.has(key)) return
        loadedSeen.add(key)
        fontEvidence.loaded.push({
          family,
          weight,
          style,
          status,
          ...(unicodeRange ? { unicodeRange } : {})
        })
      })
    }

    const renderedSeen = new Set<string>()
    const elements = document.querySelectorAll('html,body,body *,link[rel*="icon" i]')

    for (let i = 0; i < Math.min(elements.length, 5000); i++) {
      const e = elements[i]
      const a = (key: string) => e.getAttribute(key) || ''
      const img = e instanceof HTMLImageElement ? e : null

      const logo = e.matches('link[rel*="icon" i],svg use,svg image,svg[id*="logo" i]')

      const rect = e.getBoundingClientRect()
      const width = img?.naturalWidth || Number(a('width')) || Math.round(rect.width)
      const height = img?.naturalHeight || Number(a('height')) || Math.round(rect.height)
      const alt = (a('alt') || a('aria-label') || a('title')).slice(0, 240)

      if (img || logo || e.matches('picture source,video[poster]')) {
        items.push({
          inlineSvg: e.matches('svg'),
          src: e.matches('svg')
            ? '#' + encodeURIComponent(e.id)
            : img
              ? img.currentSrc || img.src || a('data-src')
              : logo
                ? a('href') || a('xlink:href')
                : a('poster'),
          kind: logo ? 'logo' : e.matches('video') ? 'poster' : 'image',
          srcset: (a('srcset') || a('data-srcset')).slice(0, 8192),
          width,
          height,
          alt
        })
      }

      if (!rect.width || !rect.height || !visible(e)) continue

      const style = getComputedStyle(e)

      if (style.backgroundImage.includes('url(')) {
        items.push({
          src: '',
          kind: 'background',
          css: style.backgroundImage.slice(0, 8192),
          width: Math.round(rect.width),
          height: Math.round(rect.height),
          alt
        })
      }

      add(palette.backgrounds, style.backgroundColor)
      add(palette.texts, style.color)
      add(palette.fonts, style.fontFamily)

      // 3. Representative rendered typography samples by semantic role
      if (fontEvidence.rendered.length < 12 && e.children.length === 0) {
        const sampleText = (e.textContent || '').replace(/\s+/g, ' ').trim()
        if (sampleText.length >= 2) {
          const fsPx = parseFloat(style.fontSize) || 0
          const role: RenderedFontEvidence['role'] =
            e.matches('h1,h2,h3') || fsPx >= 24
              ? 'heading'
              : /^\d[\d.,/%+\s-]*$/.test(sampleText)
                ? 'number'
                : e.matches('a,button,[role=button],nav *,li')
                  ? 'label'
                  : 'body'
          const rKey = `${role}::${style.fontFamily}::${style.fontWeight}`
          if (!renderedSeen.has(rKey)) {
            renderedSeen.add(rKey)
            fontEvidence.rendered.push({
              role,
              family: style.fontFamily.slice(0, 180),
              sampleText: sampleText.slice(0, 40),
              fontSize: style.fontSize,
              fontWeight: style.fontWeight
            })
          }
        }
      }

      if (e.matches('a,button,[role=button],h1,h2,strong,mark')) {
        add(palette.accents, style.backgroundColor)
        add(palette.accents, style.color)
      }

      if (style.borderTopWidth !== '0px') {
        add(palette.accents, style.borderTopColor)
      }
    }
  }

  return {
    base: document.baseURI,
    limited,
    items,
    palette,
    fontEvidence
  }
}

async function render(
  browser: Browser,
  doc: Reply,
  net: Net,
  capture: boolean,
  signal: AbortSignal
) {
  const context = await browser.newContext({
    serviceWorkers: 'block',
    acceptDownloads: false,
    viewport: { width: 1600, height: 900 },
    deviceScaleFactor: 1
  })

  const page = await context.newPage()

  let first = true
  let authNavigation = false

  await context.routeWebSocket('**/*', (socket) => socket.close())

  await context.route('**/*', async (route) => {
    const req = route.request()

    try {
      if (req.method() !== 'GET' || req.resourceType() === 'media') {
        return await route.abort('blockedbyclient')
      }

      const url = parseUrl(req.url())

      if (
        !first &&
        req.isNavigationRequest() &&
        /\b(login|sign-?in|captcha|challenge|auth)\b/i.test(url.pathname)
      ) {
        authNavigation = true
      }

      await net.pin(url)

      let response: Reply

      if (req.isNavigationRequest()) {
        if (
          !first ||
          req.frame() !== page.mainFrame() ||
          url.href.split('#')[0] !== doc.url.href.split('#')[0]
        ) {
          return await route.abort('blockedbyclient')
        }

        first = false
        response = doc
      } else {
        response = await net.get(url, req.headers().accept)
      }

      const headers: Record<string, string> = {}

      for (const name of [
        'content-type',
        'content-security-policy',
        'access-control-allow-origin',
        'cross-origin-resource-policy',
        'x-content-type-options'
      ]) {
        const value = response.headers[name]

        if (typeof value === 'string') {
          headers[name] = value
        }
      }

      await route.fulfill({
        status: response.status,
        headers,
        body: response.body
      })
    } catch {
      if (!page.isClosed() && !signal.aborted) {
        await route.abort('blockedbyclient')
      }
    }
  })

  await page.goto(doc.url.href, { waitUntil: 'domcontentloaded' })

  await page.waitForLoadState('load', { timeout: 2200 }).catch((error: Error) => {
    if (error.name !== 'TimeoutError') throw error
  })

  await page.waitForTimeout(350)

  const snapshot = await page.evaluate(scanDom, {
    challenge,
    wall: wall.source
  })

  if (!snapshot.limited) {
    try {
      const cdp = await context.newCDPSession(page)
      try {
        await cdp.send('DOM.enable')
        await cdp.send('CSS.enable')
        const { root } = (await cdp.send('DOM.getDocument', { depth: 0 })) as {
          root: { nodeId: number }
        }
        const probeSpecs: Array<{ role: RenderedFontEvidence['role']; selector: string }> = [
          { role: 'heading', selector: 'h1, h2' },
          { role: 'body', selector: 'p, body' }
        ]
        for (const probe of probeSpecs) {
          const hit = (await cdp.send('DOM.querySelector', {
            nodeId: root.nodeId,
            selector: probe.selector
          })) as { nodeId?: number }
          if (!hit?.nodeId) continue
          const res = (await cdp.send('CSS.getPlatformFontsForNode', {
            nodeId: hit.nodeId
          })) as {
            fonts?: Array<{ familyName?: string; glyphCount?: number; isCustomFont?: boolean }>
          }
          if (!Array.isArray(res?.fonts) || res.fonts.length === 0) continue
          const platformFonts = res.fonts.slice(0, 6).map((f) => ({
            familyName: String(f.familyName || '').slice(0, 120),
            glyphCount: Number(f.glyphCount || 0),
            isCustomFont: Boolean(f.isCustomFont)
          }))
          const target = snapshot.fontEvidence.rendered.find((r) => r.role === probe.role)
          if (target) {
            target.platformFonts = platformFonts
          } else {
            snapshot.fontEvidence.rendered.push({
              role: probe.role,
              family: platformFonts[0]?.familyName || '',
              sampleText: '',
              fontSize: '',
              fontWeight: '',
              platformFonts
            })
          }
        }
      } finally {
        await cdp.detach().catch(() => {})
      }
    } catch {
      // CDP platform-font inspection is best-effort enrichment
    }
  }

  if (authNavigation) snapshot.limited = true

  // 仅在未检测到登录墙、验证码时隐藏常见的展示浮层。
  // 不点击按钮，不提交表单，不修改 Cookie 或身份状态。
  const screenshot =
    capture && !snapshot.limited
      ? await page.screenshot({
          type: 'png',
          fullPage: false,
          animations: 'disabled',
          style: hidden + ' { visibility: hidden !important }'
        })
      : undefined

  return { snapshot, screenshot }
}

function rank(snapshot: Snapshot, doc: Reply, minWidth: number) {
  const base = URL.canParse(snapshot.base, doc.url)
    ? new URL(snapshot.base, doc.url)
    : doc.url

  function candidate(
    raw: Raw,
    src: string,
    kind: Kind,
    w = raw.width,
    h = raw.height
  ) {
    if (!src || (!raw.inlineSvg && src.startsWith('#')) || src.length > 8192) return

    let url: URL

    try {
      url = parseUrl(src, raw.inlineSvg ? doc.url : base)
    } catch {
      return
    }

    const alt = raw.alt.slice(0, 240)

    if (/logo|wordmark|品牌标志/i.test(url.pathname + ' ' + alt)) {
      kind = 'logo'
    }

    const dim = (v: number) =>
      Number.isFinite(v) && v > 0 && v <= 100000 ? Math.round(v) : 0

    const width = dim(w)
    const height = dim(h)

    // Logo 作为品牌识别资产单独保留。
    // 静态页面中没有尺寸信息的图片保留为待确认候选。
    if (width && width < minWidth && kind !== 'logo') return

    const aspectRatio = height && width ? Number((width / height).toFixed(3)) : null

    const hasTransparencyHint = /\.(png|webp|svg|gif)$/i.test(url.pathname)

    const suggestedRole =
      kind === 'logo'
        ? 'logo'
        : kind === 'background' || (width >= 1200 && (aspectRatio ?? 0) >= 1.5)
          ? 'background'
          : hasTransparencyHint && height >= 450 && (aspectRatio ?? 1) <= 1.4
            ? 'hero'
            : width >= 600 || !width || kind === 'poster'
              ? 'scene'
              : 'decoration'

    const score =
      Math.min(width, 3000) +
      Math.min(height, 1800) +
      (suggestedRole === 'hero' ? 600 : kind === 'logo' ? 250 : 0)

    return {
      url: url.href,
      kind,
      width,
      height,
      aspectRatio,
      hasTransparencyHint,
      alt,
      suggestedRole,
      score,
      inlineSvg: raw.inlineSvg || undefined
    }
  }

  const found = new Map<string, NonNullable<ReturnType<typeof candidate>>>()

  function add(item: ReturnType<typeof candidate>) {
    if (!item) return

    const previous = found.get(item.url)

    if (!previous || previous.score < item.score) {
      found.set(item.url, item)
    }
  }

  for (const r of snapshot.items) {
    add(candidate(r, r.src, r.kind))

    for (const part of (r.srcset || '').split(',', 24)) {
      const [src, descriptor = ''] = part.trim().split(/\s+/)

      const width = descriptor.endsWith('w')
        ? parseFloat(descriptor)
        : descriptor.endsWith('x')
          ? r.width * parseFloat(descriptor)
          : r.width

      add(
        candidate(
          r,
          src,
          r.kind,
          width,
          r.width ? (r.height * width) / r.width : 0
        )
      )
    }

    const css = (r.css || '').slice(0, 100000)

    for (const m of css.matchAll(/url\(\s*["']?([^"')\r\n]+)["']?\s*\)/gi)) {
      if (!/\.(?:woff2?|ttf|otf|css)(?:[?#]|$)/i.test(m[1])) {
        add(candidate(r, m[1].trim(), 'background'))
      }
    }

    if (found.size >= 600) break
  }

  return Array.from(found.values()).sort((a, b) => b.score - a.score)
}

/**
 * 与 image-tools.ts 使用相同的魔数校验器。
 * HTTP 和 HTTPS 都走上面的固定 DNS 传输层。
 * 不直接保存可执行 SVG 或 HTML。
 */
async function downloadImage(
  net: Net,
  url: string,
  dir: string,
  signal: AbortSignal
): Promise<string> {
  const { body, status } = await net.get(
    parseUrl(url),
    'image/png,image/jpeg,image/webp,image/gif'
  )

  const format = detectImageBufferFormat(body)

  if (
    status !== 200 ||
    !format ||
    (format === 'png' && body.readUInt32BE(4) !== 0x0d0a1a0a)
  ) {
    throw new Error('Unsupported image or invalid signature')
  }

  const dest = path.join(
    dir,
    randomUUID() + '.' + (format === 'jpeg' ? 'jpg' : format)
  )

  await writeFile(dest, body, {
    flag: 'wx',
    mode: 0o600,
    signal
  })

  return dest
}

export async function extractOfficialWebAssets(input: ExtractWebAssetsInput) {
  const opts = webInput.parse(input)
  const url = parseUrl(opts.url)

  const deadline = Date.now() + opts.timeoutMs
  const signal = AbortSignal.timeout(opts.timeoutMs)
  const net = transport(signal)
  const warnings: string[] = []

  const doc = await net.get(url, 'text/html,application/xhtml+xml')

  const capture = opts.mode === 'screenshot' || opts.captureScreenshot

  const blocked =
    [401, 403, 407, 429, 451].includes(doc.status) ||
    (doc.status === 503 &&
      /captcha|challenge-platform|just a moment/i.test(doc.body.toString('utf8', 0, 32000)))

  if (
    !blocked &&
    (doc.status !== 200 ||
      !/^(?:text\/html|application\/xhtml\+xml)\b/i.test(
        doc.headers['content-type'] || ''
      ))
  ) {
    throw new Error('Expected HTML, HTTP ' + doc.status)
  }

  let mode = opts.mode
  let screenshot: Buffer | undefined
  let snapshot: Snapshot
  let browser: Browser | undefined

  if (!blocked && (mode !== 'static' || capture)) {
    const executablePath = detectChromiumExecutable()

    if (executablePath) {
      try {
        const { chromium } = await import('playwright-core')

        signal.throwIfAborted()

        browser = await chromium.launch({
          executablePath,
          headless: true,
          chromiumSandbox: true,
          timeout: Math.max(1, deadline - Date.now()),
          args: [
            '--disable-quic',
            '--disable-background-networking',
            '--proxy-server=http://blocked.invalid:80',
            '--proxy-bypass-list=<-loopback>',
            '--host-resolver-rules=MAP * ~NOTFOUND',
            '--force-webrtc-ip-handling-policy=disable_non_proxied_udp'
          ]
        })
      } catch (error) {
        warnings.push('Chromium launch failed: ' + String(error).slice(0, 180))
      }
    }

    if (!browser) {
      warnings.push('Chromium unavailable, using static HTML without screenshot')
    }
  }

  if (browser) {
    try {
      const result = await bounded(render(browser, doc, net, capture, signal), signal)

      snapshot = result.snapshot
      screenshot = result.screenshot

      if (mode === 'static') mode = 'browser'
    } finally {
      await browser.close()
    }
  } else {
    mode = 'static'

    signal.throwIfAborted()

    snapshot = blocked
      ? {
          limited: true,
          base: doc.url.href,
          items: [],
          palette: {
            backgrounds: [],
            accents: [],
            texts: [],
            fonts: []
          },
          fontEvidence: emptyFontEvidence()
        }
      : scanStatic(doc)
  }

  signal.throwIfAborted()

  const accessReason = blocked
    ? 'HTTP ' + doc.status
    : snapshot.limited
      ? 'Login wall or human verification detected'
      : undefined

  const ranked = accessReason ? [] : rank(snapshot, doc, opts.minWidth)
  const candidates: typeof ranked = []

  const downloads: Array<{
    url: string
    path: string
  }> = []

  const take = Math.max(opts.downloadTop, opts.maxImages)

  // 对真实 DOM 或静态 HTML 中发现的 URL 再做公网 DNS 校验。
  // 每批最多处理 8 个候选。
  for (let i = 0; i < ranked.length && candidates.length < take; i += 8) {
    const valid = await Promise.allSettled(
      ranked.slice(i, i + 8).map(async (item) => {
        await net.pin(parseUrl(item.url))
        return item
      })
    )

    for (const item of valid) {
      if (item.status === 'fulfilled') candidates.push(item.value)
    }

    signal.throwIfAborted()
  }

  let screenshotPath: string | undefined

  if (screenshot || (candidates.length && opts.downloadTop)) {
    const slug =
      url.hostname.replace(/[^a-z0-9-]/gi, '-').slice(0, 50) + '-' + randomUUID()

    const dir = await managedPath(opts.outputDir || path.join(tempRoot, slug), true)

    if (screenshot) {
      screenshotPath = path.join(dir, 'official-site-ref.png')

      await writeFile(screenshotPath, screenshot, {
        flag: 'wx',
        mode: 0o600,
        signal
      })
    }

    const top = candidates
      .slice(0, take)
      .filter(
        (c) => !c.inlineSvg && !/\.(?:svg|ico)$/i.test(new URL(c.url).pathname)
      )
      .slice(0, opts.downloadTop)

    // 图片下载限制为每批三个，保持得分顺序。
    for (let i = 0; i < top.length; i += 3) {
      const batch = top.slice(i, i + 3)

      const files = await Promise.allSettled(
        batch.map((c) => downloadImage(net, c.url, dir, signal))
      )

      files.forEach((file, j) => {
        if (file.status === 'fulfilled') {
          downloads.push({
            url: batch[j].url,
            path: file.value
          })
        } else {
          warnings.push(
            'Image ' + (i + j + 1) + ': ' + String(file.reason).slice(0, 160)
          )
        }
      })

      signal.throwIfAborted()
    }
  }

  return {
    url: doc.url.href,
    mode,
    accessLimited: Boolean(accessReason),
    accessReason,
    candidates: candidates.slice(0, opts.maxImages),
    palette: snapshot.palette,
    fontEvidence: snapshot.fontEvidence,
    screenshotPath,
    screenshot,
    downloads,
    downloadedPaths: downloads.map((file) => file.path),
    warnings
  }
}

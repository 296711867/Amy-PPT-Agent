/**
 * Zero-config open-license web image search (borrowed from ppt-master v8).
 *
 * Queries Openverse + Wikimedia Commons concurrently with:
 * - Zero API keys required
 * - Strict license tier allowlist (CC0 / PDM / Public Domain / CC-BY / CC-BY-SA; blocks NC/ND/unknown)
 * - Subject entity safety gating (`requiredTerms` AND groups with `|` OR synonyms, evaluated pre-download)
 * - Strict SSRF protection (HTTPS-only, DNS private/loopback/link-local IP blocking, manual redirects <=3 hops)
 * - 5-minute in-memory LRU query cache
 */
import dns from 'node:dns'
import net from 'node:net'
import { LRUCache } from 'lru-cache'
import type { ImageGenerationResult } from './types'

export type OpenStockOrientation = 'any' | 'landscape' | 'portrait' | 'square'
export type OpenStockLicenseFilter = 'no-attribution-only' | 'all'
export type OpenStockLicenseTier = 'no-attribution' | 'attribution-required'

export interface OpenStockSearchRequest {
  query: string
  orientation?: OpenStockOrientation
  licenseFilter?: OpenStockLicenseFilter
  requiredTerms?: string[]
  limit?: number
  signal?: AbortSignal
}

export interface OpenStockCandidate {
  provider: 'openverse' | 'wikimedia'
  assetId: string
  title: string
  sourcePageUrl: string
  downloadUrl: string
  previewUrl: string
  width: number
  height: number
  author: string
  licenseName: string
  licenseUrl: string
  licenseTier: OpenStockLicenseTier
  attributionText: string
  score: number
}

const USER_AGENT = 'Amy-PPT-Web/2.0 (Open-License Educational & Presentation Client)'
const OPENVERSE_API_URL = 'https://api.openverse.org/v1/images/'
const WIKIMEDIA_API_URL = 'https://commons.wikimedia.org/w/api.php'
const REQUEST_TIMEOUT_MS = 15_000
const MAX_DOWNLOAD_BYTES = 15 * 1024 * 1024
const MAX_REDIRECT_HOPS = 3
const ACCEPTED_WIKIMEDIA_EXTS = new Set(['.jpg', '.jpeg', '.png', '.webp'])

const ALLOWED_MIME_TO_EXT: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp'
}

const searchCache = new LRUCache<string, OpenStockCandidate[]>({
  max: 128,
  ttl: 5 * 60 * 1000
})

/** Check whether an IPv4 or IPv6 address belongs to private, loopback, link-local, or reserved space. */
export function isPrivateOrReservedIp(ip: string): boolean {
  const clean = ip.trim().toLowerCase()
  if (!clean) return true

  // Handle IPv4-mapped IPv6 addresses like ::ffff:127.0.0.1
  if (clean.startsWith('::ffff:')) {
    const mapped = clean.slice('::ffff:'.length)
    if (net.isIPv4(mapped)) return isPrivateOrReservedIp(mapped)
  }

  if (net.isIPv4(clean)) {
    const parts = clean.split('.').map((part) => Number(part))
    if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
      return true
    }
    const [a, b] = parts
    if (a === 0 || a === 10 || a === 127) return true
    if (a === 169 && b === 254) return true // AWS/cloud metadata & link-local
    if (a === 172 && b >= 16 && b <= 31) return true
    if (a === 192 && b === 168) return true
    if (a === 100 && b >= 64 && b <= 127) return true // CGNAT
    if (a >= 224) return true // Multicast / reserved
    return false
  }

  if (net.isIPv6(clean)) {
    if (clean === '::' || clean === '::1') return true
    if (clean.startsWith('fc') || clean.startsWith('fd')) return true // Unique local fc00::/7
    if (
      clean.startsWith('fe8') ||
      clean.startsWith('fe9') ||
      clean.startsWith('fea') ||
      clean.startsWith('feb')
    ) {
      return true // Link-local fe80::/10
    }
    if (clean.startsWith('ff')) return true // Multicast
    return false
  }

  return true
}

/** Validate that a URL is HTTPS and resolves exclusively to public non-reserved IP addresses. */
export async function assertPublicHttpsUrl(rawUrl: string): Promise<URL> {
  let parsed: URL
  try {
    parsed = new URL(rawUrl)
  } catch {
    throw new Error(`Invalid URL: ${rawUrl}`)
  }
  if (parsed.protocol !== 'https:') {
    throw new Error(`Only HTTPS URLs are permitted: ${parsed.protocol}`)
  }
  const hostname = parsed.hostname.toLowerCase()
  if (
    !hostname ||
    hostname === 'localhost' ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal')
  ) {
    throw new Error(`Blocked local hostname: ${hostname}`)
  }
  if (net.isIP(hostname)) {
    if (isPrivateOrReservedIp(hostname)) {
      throw new Error(`Blocked private IP literal: ${hostname}`)
    }
    return parsed
  }

  const records = await dns.promises.lookup(hostname, { all: true })
  if (!records || records.length === 0) {
    throw new Error(`Failed to resolve hostname: ${hostname}`)
  }
  for (const record of records) {
    if (isPrivateOrReservedIp(record.address)) {
      throw new Error(`Blocked private resolved IP (${record.address}) for ${hostname}`)
    }
  }
  return parsed
}

/**
 * Strict open-license classifier (borrowed from ppt-master provider_common.py).
 * Blocks NC (non-commercial), ND (no-derivatives), copyrighted, and unknown licenses.
 */
export function classifyOpenLicense(
  licenseName: string,
  licenseUrl = ''
): OpenStockLicenseTier | null {
  const combined = `${licenseName} ${licenseUrl}`.toLowerCase()
  if (!combined.trim()) return null
  if (/\b(nc|nd|non-?commercial|no-?deriv|all rights reserved|fair use)\b/.test(combined)) {
    return null
  }
  if (/\b(cc0|pdm|public\s*domain|pd-?self|pd-?old|pd-?usgov|zero\/1\.0)\b/.test(combined)) {
    return 'no-attribution'
  }
  if (
    /\b(cc[\s-]*by(?:[\s-]*sa)?|by-sa|attribution)\b/.test(combined) ||
    /creativecommons\.org\/licenses\/by(-sa)?\//.test(combined) ||
    licenseName.trim().toLowerCase() === 'by'
  ) {
    return 'attribution-required'
  }
  return null
}

/**
 * Subject entity gating (`requiredTerms`, borrowed from ppt-master image_search.py).
 * Multiple groups are ANDed; alternatives inside one group are separated by `|`.
 */
export function matchesRequiredTerms(
  haystack: string,
  requiredTerms?: readonly string[]
): boolean {
  if (!requiredTerms || requiredTerms.length === 0) return true
  const normalizedHaystack = haystack.toLowerCase()
  for (const rawGroup of requiredTerms) {
    const alternatives = rawGroup
      .split('|')
      .map((term) => term.trim().toLowerCase())
      .filter(Boolean)
    if (alternatives.length === 0) continue
    const matched = alternatives.some((term) => normalizedHaystack.includes(term))
    if (!matched) return false
  }
  return true
}

export function resolveOrientation(width: number, height: number): OpenStockOrientation {
  if (width <= 0 || height <= 0) return 'any'
  const ratio = width / height
  if (ratio >= 1.18) return 'landscape'
  if (ratio <= 0.85) return 'portrait'
  return 'square'
}

function stripHtmlTags(raw: string): string {
  return raw
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim()
}

function buildAttributionText(
  title: string,
  author: string,
  licenseName: string,
  provider: string
): string {
  const parts = [author || title, licenseName.toUpperCase(), provider].filter(Boolean)
  return parts.join(' · ')
}

function scoreCandidate(
  candidate: Omit<OpenStockCandidate, 'score'>,
  request: OpenStockSearchRequest
): number {
  let score = 0
  if (candidate.licenseTier === 'no-attribution') score += 30
  else score += 15

  const minSide = Math.min(candidate.width, candidate.height)
  const maxSide = Math.max(candidate.width, candidate.height)
  if (maxSide >= 1600 && minSide >= 900) score += 35
  else if (maxSide >= 1000 && minSide >= 600) score += 22
  else if (maxSide >= 640) score += 8
  else if (maxSide > 0) score -= 20

  const desiredOrientation = request.orientation || 'landscape'
  if (desiredOrientation !== 'any') {
    const actual = resolveOrientation(candidate.width, candidate.height)
    if (actual === desiredOrientation) score += 25
    else if (actual !== 'any') score -= 12
  }

  const queryTerms = request.query
    .toLowerCase()
    .split(/[\s,，、]+/)
    .filter((term) => term.length >= 2)
  const titleLower = candidate.title.toLowerCase()
  for (const term of queryTerms) {
    if (titleLower.includes(term)) score += 6
  }

  return score
}

async function fetchJsonSafe(url: string, signal?: AbortSignal): Promise<Record<string, unknown>> {
  const validUrl = await assertPublicHttpsUrl(url)
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS)
  const onAbort = (): void => controller.abort()
  signal?.addEventListener('abort', onAbort, { once: true })
  try {
    const res = await fetch(validUrl.toString(), {
      method: 'GET',
      redirect: 'manual',
      headers: {
        'User-Agent': USER_AGENT,
        Accept: 'application/json'
      },
      signal: controller.signal
    })
    if (!res.ok) {
      throw new Error(`HTTP ${res.status} from ${validUrl.hostname}`)
    }
    return (await res.json()) as Record<string, unknown>
  } finally {
    clearTimeout(timeout)
    signal?.removeEventListener('abort', onAbort)
  }
}

async function searchOpenverse(
  request: OpenStockSearchRequest
): Promise<Array<Omit<OpenStockCandidate, 'score'>>> {
  const url = new URL(OPENVERSE_API_URL)
  url.searchParams.set('q', request.query)
  url.searchParams.set('page_size', '20')
  url.searchParams.set(
    'license',
    request.licenseFilter === 'no-attribution-only' ? 'cc0,pdm' : 'by,by-sa,cc0,pdm'
  )
  url.searchParams.set('size', 'large')
  const aspectMap: Record<string, string> = {
    landscape: 'wide',
    portrait: 'tall',
    square: 'square'
  }
  if (request.orientation && aspectMap[request.orientation]) {
    url.searchParams.set('aspect_ratio', aspectMap[request.orientation])
  }

  const payload = await fetchJsonSafe(url.toString(), request.signal)
  const results = Array.isArray(payload.results) ? payload.results : []
  const out: Array<Omit<OpenStockCandidate, 'score'>> = []

  for (const rawItem of results) {
    if (!rawItem || typeof rawItem !== 'object') continue
    const item = rawItem as Record<string, unknown>
    const licenseName = String(item.license || '').trim()
    const licenseUrl = String(item.license_url || '').trim()
    const tier = classifyOpenLicense(licenseName, licenseUrl)
    if (!tier) continue
    if (request.licenseFilter === 'no-attribution-only' && tier !== 'no-attribution') continue

    const downloadUrl = String(item.url || item.thumbnail || '').trim()
    if (!downloadUrl.startsWith('https://')) continue
    const title = String(item.title || '').trim() || 'Untitled'
    const author = String(item.creator || '').trim()
    const tags = Array.isArray(item.tags)
      ? item.tags
          .map((t) => (t && typeof t === 'object' ? String((t as Record<string, unknown>).name || '') : ''))
          .join(' ')
      : ''

    if (!matchesRequiredTerms(`${title} ${tags} ${author}`, request.requiredTerms)) continue

    out.push({
      provider: 'openverse',
      assetId: String(item.id || ''),
      title,
      sourcePageUrl: String(item.foreign_landing_url || item.detail_url || '').trim(),
      downloadUrl,
      previewUrl: String(item.thumbnail || downloadUrl).trim(),
      width: Number(item.width || 0) || 0,
      height: Number(item.height || 0) || 0,
      author,
      licenseName: licenseName.toUpperCase() || 'CC',
      licenseUrl,
      licenseTier: tier,
      attributionText: buildAttributionText(title, author, licenseName, 'Openverse')
    })
  }
  return out
}

async function searchWikimedia(
  request: OpenStockSearchRequest
): Promise<Array<Omit<OpenStockCandidate, 'score'>>> {
  const url = new URL(WIKIMEDIA_API_URL)
  url.searchParams.set('action', 'query')
  url.searchParams.set('format', 'json')
  url.searchParams.set('generator', 'search')
  url.searchParams.set('gsrnamespace', '6')
  url.searchParams.set('gsrsearch', `${request.query} filetype:bitmap`)
  url.searchParams.set('gsrlimit', '20')
  url.searchParams.set('prop', 'imageinfo')
  url.searchParams.set('iiprop', 'url|size|extmetadata')
  url.searchParams.set('iiurlwidth', '1024')

  const payload = await fetchJsonSafe(url.toString(), request.signal)
  const queryObj = payload.query as Record<string, unknown> | undefined
  const pages = (queryObj?.pages as Record<string, Record<string, unknown>> | undefined) || {}
  const out: Array<Omit<OpenStockCandidate, 'score'>> = []

  for (const page of Object.values(pages)) {
    const rawTitle = String(page.title || '')
    const lowerTitle = rawTitle.toLowerCase()
    const hasValidExt = Array.from(ACCEPTED_WIKIMEDIA_EXTS).some((ext) => lowerTitle.endsWith(ext))
    if (!hasValidExt) continue

    const infoList = Array.isArray(page.imageinfo) ? page.imageinfo : []
    const info = infoList[0] as Record<string, unknown> | undefined
    if (!info) continue
    const extmeta = (info.extmetadata as Record<string, { value?: string }> | undefined) || {}
    const licenseName = stripHtmlTags(
      String(extmeta.LicenseShortName?.value || extmeta.License?.value || '')
    )
    const licenseUrl = stripHtmlTags(String(extmeta.LicenseUrl?.value || ''))
    const tier = classifyOpenLicense(licenseName, licenseUrl)
    if (!tier) continue
    if (request.licenseFilter === 'no-attribution-only' && tier !== 'no-attribution') continue

    const downloadUrl = String(info.url || '').trim()
    if (!downloadUrl.startsWith('https://')) continue
    const cleanTitle = stripHtmlTags(rawTitle.replace(/^File:/i, '')) || 'Untitled'
    const description = stripHtmlTags(String(extmeta.ImageDescription?.value || ''))
    const author = stripHtmlTags(String(extmeta.Artist?.value || ''))

    if (!matchesRequiredTerms(`${cleanTitle} ${description} ${author}`, request.requiredTerms)) {
      continue
    }

    out.push({
      provider: 'wikimedia',
      assetId: String(page.pageid || ''),
      title: cleanTitle,
      sourcePageUrl: String(info.descriptionurl || '').trim(),
      downloadUrl,
      previewUrl: String(info.thumburl || downloadUrl).trim(),
      width: Number(info.width || 0) || 0,
      height: Number(info.height || 0) || 0,
      author,
      licenseName: licenseName || 'CC',
      licenseUrl,
      licenseTier: tier,
      attributionText: buildAttributionText(cleanTitle, author, licenseName, 'Wikimedia Commons')
    })
  }
  return out
}

/** Search Openverse + Wikimedia Commons concurrently and return ranked license-safe candidates. */
export async function searchOpenStockImages(
  request: OpenStockSearchRequest
): Promise<OpenStockCandidate[]> {
  const query = request.query.trim()
  if (!query) return []
  const limit = Math.max(1, Math.min(20, request.limit ?? 8))
  const cacheKey = JSON.stringify({
    q: query.toLowerCase(),
    o: request.orientation || 'landscape',
    l: request.licenseFilter || 'all',
    r: (request.requiredTerms || []).map((t) => t.trim().toLowerCase())
  })
  const cached = searchCache.get(cacheKey)
  if (cached) return cached.slice(0, limit)

  const [ovResult, wmResult] = await Promise.allSettled([
    searchOpenverse({ ...request, query }),
    searchWikimedia({ ...request, query })
  ])

  const merged: Array<Omit<OpenStockCandidate, 'score'>> = []
  if (ovResult.status === 'fulfilled') merged.push(...ovResult.value)
  if (wmResult.status === 'fulfilled') merged.push(...wmResult.value)

  const seenUrls = new Set<string>()
  const scored: OpenStockCandidate[] = []
  for (const item of merged) {
    if (seenUrls.has(item.downloadUrl)) continue
    seenUrls.add(item.downloadUrl)
    scored.push({
      ...item,
      score: scoreCandidate(item, request)
    })
  }

  scored.sort((a, b) => b.score - a.score)
  searchCache.set(cacheKey, scored)
  return scored.slice(0, limit)
}

/** Download an image from a public HTTPS URL with manual redirect validation & strict size/MIME guards. */
export async function downloadOpenStockImage(
  rawUrl: string,
  signal?: AbortSignal
): Promise<ImageGenerationResult> {
  let currentUrl = rawUrl
  for (let hop = 0; hop <= MAX_REDIRECT_HOPS; hop += 1) {
    const validUrl = await assertPublicHttpsUrl(currentUrl)
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS)
    const onAbort = (): void => controller.abort()
    signal?.addEventListener('abort', onAbort, { once: true })
    try {
      const res = await fetch(validUrl.toString(), {
        method: 'GET',
        redirect: 'manual',
        headers: { 'User-Agent': USER_AGENT, Accept: 'image/webp,image/png,image/jpeg,*/*;q=0.5' },
        signal: controller.signal
      })

      if (res.status >= 300 && res.status < 400) {
        const location = res.headers.get('location')
        if (!location || hop === MAX_REDIRECT_HOPS) {
          throw new Error('Too many redirects or missing Location header')
        }
        currentUrl = new URL(location, validUrl).toString()
        continue
      }

      if (!res.ok) {
        throw new Error(`Image download failed (${res.status})`)
      }

      const contentType = (res.headers.get('content-type') || '').split(';')[0].trim().toLowerCase()
      const extension = ALLOWED_MIME_TO_EXT[contentType]
      if (!extension) {
        throw new Error(`Unsupported image Content-Type: ${contentType || 'unknown'}`)
      }

      const contentLength = Number(res.headers.get('content-length') || 0)
      if (contentLength > MAX_DOWNLOAD_BYTES) {
        throw new Error(`Image exceeds ${MAX_DOWNLOAD_BYTES} bytes limit`)
      }

      const arrayBuf = await res.arrayBuffer()
      const bytes = Buffer.from(arrayBuf)
      if (bytes.byteLength === 0 || bytes.byteLength > MAX_DOWNLOAD_BYTES) {
        throw new Error('Downloaded image is empty or exceeded maximum allowed size')
      }

      return { bytes, mimeType: contentType, extension }
    } finally {
      clearTimeout(timeout)
      signal?.removeEventListener('abort', onAbort)
    }
  }
  throw new Error('Failed to download image after redirect limit')
}

export function sizeToOrientation(size: string): OpenStockOrientation {
  const normalized = size.trim()
  if (normalized === '16:9' || normalized === '4:3') return 'landscape'
  if (normalized === '9:16' || normalized === '3:4') return 'portrait'
  if (normalized === '1:1') return 'square'
  return 'landscape'
}

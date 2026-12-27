import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import pLimit from 'p-limit'
import type { Browser, BrowserContext, Page } from 'playwright-core'
import { normalizePathForCompare } from '@shared/path-safety'
import { buildPreviewUrlForFile } from '../files/mounts'
import { CHECK_THUMBNAIL_MEDIA } from '../thumbnail-media'
import log from '../logger'
import { readPngDimensions, resizePngBuffer } from './png-utils'

export interface ChromiumAvailability {
  available: boolean
  executablePath: string | null
  error?: string
}

const CPU_SUGGESTED_CONCURRENCY = Math.max(2, Math.min(6, Math.floor((os.cpus().length || 4) / 2)))
const DEFAULT_CONCURRENCY = Math.max(
  1,
  Math.min(8, Number(process.env.AMY_PPT_RENDER_CONCURRENCY || CPU_SUGGESTED_CONCURRENCY) || 2)
)

const renderLimit = pLimit(DEFAULT_CONCURRENCY)

const CONTEXT_POOL_MAX_SIZE = 8
const CONTEXT_POOL_IDLE_TTL_MS = 120_000

interface PooledContextEntry {
  key: string
  context: BrowserContext
  inUse: number
  lastUsedAt: number
  idleTimer: NodeJS.Timeout | null
}

const contextPool = new Map<string, PooledContextEntry>()
const pendingContextCreates = new Map<string, Promise<PooledContextEntry>>()

let browserPromise: Promise<Browser> | null = null
let cachedExecutablePath: string | null | undefined

const getCandidateBrowserPaths = (): string[] => {
  const fromEnv = [
    process.env.AMY_PPT_CHROME_PATH,
    process.env.CHROME_PATH,
    process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH
  ]
    .map((item) => item?.trim())
    .filter((item): item is string => Boolean(item))

  if (process.platform === 'win32') {
    const programFiles = process.env['ProgramFiles'] || 'C:\\Program Files'
    const programFilesX86 = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)'
    const localAppData = process.env.LOCALAPPDATA || ''
    return [
      ...fromEnv,
      path.join(programFiles, 'Google', 'Chrome', 'Application', 'chrome.exe'),
      path.join(programFilesX86, 'Google', 'Chrome', 'Application', 'chrome.exe'),
      localAppData ? path.join(localAppData, 'Google', 'Chrome', 'Application', 'chrome.exe') : '',
      path.join(programFilesX86, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
      path.join(programFiles, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
      localAppData ? path.join(localAppData, 'Microsoft', 'Edge', 'Application', 'msedge.exe') : ''
    ].filter(Boolean)
  }

  if (process.platform === 'darwin') {
    return [
      ...fromEnv,
      '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
      '/Applications/Chromium.app/Contents/MacOS/Chromium'
    ]
  }

  return [
    ...fromEnv,
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/usr/bin/microsoft-edge'
  ]
}

export function detectChromiumExecutable(): string | null {
  if (cachedExecutablePath !== undefined) return cachedExecutablePath
  for (const candidate of getCandidateBrowserPaths()) {
    try {
      if (candidate && fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
        cachedExecutablePath = candidate
        return candidate
      }
    } catch {
      // keep searching
    }
  }
  cachedExecutablePath = null
  return null
}

export function checkChromiumAvailability(): ChromiumAvailability {
  const executablePath = detectChromiumExecutable()
  if (executablePath) {
    return { available: true, executablePath }
  }
  return {
    available: false,
    executablePath: null,
    error:
      'No local Chrome/Edge/Chromium executable found. Set AMY_PPT_CHROME_PATH or install Google Chrome / Microsoft Edge.'
  }
}

async function getSharedBrowser(): Promise<Browser> {
  if (browserPromise) {
    try {
      const existing = await browserPromise
      if (existing.isConnected()) return existing
    } catch {
      // relaunch below
    }
    browserPromise = null
  }

  const executablePath = detectChromiumExecutable()
  if (!executablePath) {
    throw new Error(
      checkChromiumAvailability().error || 'Headless Chromium executable is unavailable'
    )
  }

  browserPromise = (async () => {
    const { chromium } = await import('playwright-core')
    const browser = await chromium.launch({
      executablePath,
      headless: true,
      args: [
        '--no-sandbox',
        '--disable-setuid-sandbox',
        '--disable-dev-shm-usage',
        '--disable-background-timer-throttling',
        '--disable-backgrounding-occluded-windows',
        '--disable-renderer-backgrounding',
        '--font-render-hinting=none'
      ]
    })
    browser.on('disconnected', () => {
      browserPromise = null
      clearContextPoolSync()
    })
    log.info('[chromium-renderer] launched headless Chromium', {
      executablePath,
      concurrency: DEFAULT_CONCURRENCY
    })
    return browser
  })()

  try {
    return await browserPromise
  } catch (error) {
    browserPromise = null
    throw error
  }
}

function clearContextPoolSync(): void {
  for (const entry of contextPool.values()) {
    if (entry.idleTimer) clearTimeout(entry.idleTimer)
  }
  contextPool.clear()
  pendingContextCreates.clear()
}

async function evictContextEntry(entry: PooledContextEntry): Promise<void> {
  if (entry.idleTimer) {
    clearTimeout(entry.idleTimer)
    entry.idleTimer = null
  }
  if (contextPool.get(entry.key) === entry) {
    contextPool.delete(entry.key)
  }
  await entry.context.close().catch(() => {})
}

function scheduleContextIdleEviction(entry: PooledContextEntry): void {
  if (entry.idleTimer) clearTimeout(entry.idleTimer)
  entry.idleTimer = setTimeout(() => {
    entry.idleTimer = null
    if (entry.inUse === 0) {
      void evictContextEntry(entry)
    }
  }, CONTEXT_POOL_IDLE_TTL_MS)
  entry.idleTimer.unref()
}

function evictLruIdleContextsIfNeeded(): void {
  if (contextPool.size < CONTEXT_POOL_MAX_SIZE) return
  const idleEntries = Array.from(contextPool.values())
    .filter((entry) => entry.inUse === 0)
    .sort((left, right) => left.lastUsedAt - right.lastUsedAt)
  for (const candidate of idleEntries) {
    if (contextPool.size < CONTEXT_POOL_MAX_SIZE) break
    void evictContextEntry(candidate)
  }
}

async function acquirePooledContext(
  browser: Browser,
  poolKey: string,
  viewport: { width: number; height: number },
  deviceScaleFactor: number
): Promise<PooledContextEntry> {
  const existing = contextPool.get(poolKey)
  if (existing) {
    if (existing.idleTimer) {
      clearTimeout(existing.idleTimer)
      existing.idleTimer = null
    }
    existing.inUse += 1
    existing.lastUsedAt = Date.now()
    return existing
  }

  const inflight = pendingContextCreates.get(poolKey)
  if (inflight) {
    const entry = await inflight
    if (entry.idleTimer) {
      clearTimeout(entry.idleTimer)
      entry.idleTimer = null
    }
    entry.inUse += 1
    entry.lastUsedAt = Date.now()
    return entry
  }

  evictLruIdleContextsIfNeeded()
  const creation = (async (): Promise<PooledContextEntry> => {
    const context = await browser.newContext({
      viewport,
      deviceScaleFactor,
      bypassCSP: false,
      serviceWorkers: 'block'
    })
    const entry: PooledContextEntry = {
      key: poolKey,
      context,
      inUse: 0,
      lastUsedAt: Date.now(),
      idleTimer: null
    }
    context.on('close', () => {
      if (entry.idleTimer) {
        clearTimeout(entry.idleTimer)
        entry.idleTimer = null
      }
      if (contextPool.get(poolKey) === entry) {
        contextPool.delete(poolKey)
      }
    })
    contextPool.set(poolKey, entry)
    return entry
  })()

  pendingContextCreates.set(poolKey, creation)
  try {
    const entry = await creation
    entry.inUse += 1
    entry.lastUsedAt = Date.now()
    return entry
  } finally {
    if (pendingContextCreates.get(poolKey) === creation) {
      pendingContextCreates.delete(poolKey)
    }
  }
}

function releasePooledContext(entry: PooledContextEntry): void {
  entry.inUse = Math.max(0, entry.inUse - 1)
  entry.lastUsedAt = Date.now()
  if (entry.inUse === 0 && contextPool.get(entry.key) === entry) {
    scheduleContextIdleEviction(entry)
  }
}

export interface RenderPageOptions {
  width: number
  height: number
  deviceScaleFactor?: number
  timeoutMs?: number
  /**
   * Optional isolation scope key (e.g. project/style directory). When set, pages inside
   * the same scope share a warm BrowserContext (preserving font/CSS/asset caches and
   * avoiding per-slide renderer cold starts) while staying strictly isolated from other projects.
   */
  contextKey?: string
}

/**
 * Run a rendering task against an isolated Playwright Page with bounded concurrency.
 * Reuses a project-scoped warm BrowserContext when `contextKey` is provided.
 */
export async function withRenderPage<T>(
  options: RenderPageOptions,
  task: (page: Page, context: BrowserContext) => Promise<T>
): Promise<T> {
  return renderLimit(async () => {
    const browser = await getSharedBrowser()
    const viewport = {
      width: Math.max(1, Math.round(options.width)),
      height: Math.max(1, Math.round(options.height))
    }
    const deviceScaleFactor = options.deviceScaleFactor ?? 1
    const normalizedScope = options.contextKey?.trim()
      ? normalizePathForCompare(options.contextKey.trim())
      : ''

    if (normalizedScope) {
      const poolKey = `${normalizedScope}|${viewport.width}x${viewport.height}@${deviceScaleFactor}`
      const pooled = await acquirePooledContext(browser, poolKey, viewport, deviceScaleFactor)
      let page: Page | null = null
      try {
        page = await pooled.context.newPage()
        page.setDefaultTimeout(options.timeoutMs ?? 20_000)
        return await task(page, pooled.context)
      } catch (error) {
        // If the underlying context broke, evict it so subsequent renders self-heal cleanly.
        if (error instanceof Error && /Target page, context or browser has been closed/i.test(error.message)) {
          void evictContextEntry(pooled)
        }
        throw error
      } finally {
        if (page) await page.close().catch(() => {})
        releasePooledContext(pooled)
      }
    }

    const context = await browser.newContext({
      viewport,
      deviceScaleFactor,
      bypassCSP: false,
      serviceWorkers: 'block'
    })
    const page = await context.newPage()
    page.setDefaultTimeout(options.timeoutMs ?? 20_000)
    try {
      return await task(page, context)
    } finally {
      await page.close().catch(() => {})
      await context.close().catch(() => {})
    }
  })
}

export async function waitForThumbnailMediaReady(page: Page): Promise<void> {
  const failed = await page.evaluate<number>(`(${CHECK_THUMBNAIL_MEDIA})(false)`)
  if (typeof failed === 'number' && failed > 0) {
    throw new Error(`Thumbnail media incomplete: ${failed}`)
  }
}

export async function waitForSlideDocumentReady(page: Page, settleMs = 150): Promise<void> {
  await page
    .evaluate(async () => {
      if (document.fonts && document.fonts.ready) {
        try {
          await Promise.race([
            document.fonts.ready,
            new Promise((resolve) => setTimeout(resolve, 4000))
          ])
        } catch {
          // ignore font wait errors
        }
      }
      const images = Array.from(document.images || [])
      await Promise.race([
        Promise.all(
          images.map((img) => {
            if (img.complete) return Promise.resolve()
            return new Promise<void>((resolve) => {
              const done = (): void => resolve()
              img.addEventListener('load', done, { once: true })
              img.addEventListener('error', done, { once: true })
            })
          })
        ),
        new Promise((resolve) => setTimeout(resolve, 4000))
      ])
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    })
    .catch(() => {})
  if (settleMs > 0) {
    await page.waitForTimeout(settleMs)
  }
}

/**
 * Load a local slide HTML file into a Playwright page through our local preview origin
 * whenever possible (so relative ./master/ fetches and ./assets/ scripts work identically to the browser).
 */
export async function navigatePageToSlideFile(
  page: Page,
  htmlFilePath: string,
  options?: { queryParams?: Record<string, string>; timeoutMs?: number }
): Promise<string> {
  const timeoutMs = options?.timeoutMs ?? 20_000
  let targetUrl: string
  try {
    const built = buildPreviewUrlForFile(htmlFilePath, { bridge: false })
    const parsed = new URL(built.url)
    if (options?.queryParams) {
      for (const [k, v] of Object.entries(options.queryParams)) {
        parsed.searchParams.set(k, v)
      }
    }
    targetUrl = parsed.toString()
  } catch {
    const fileUrl = new URL(`file:///${htmlFilePath.replace(/\\/g, '/').replace(/^\/+/, '')}`)
    if (options?.queryParams) {
      for (const [k, v] of Object.entries(options.queryParams)) {
        fileUrl.searchParams.set(k, v)
      }
    }
    targetUrl = fileUrl.toString()
  }

  const isLocalTarget =
    targetUrl.startsWith('http://127.0.0.1:') ||
    targetUrl.startsWith('http://localhost:') ||
    targetUrl.startsWith('file://')
  const forceNetworkIdle = process.env.AMY_PPT_USE_NETWORKIDLE === '1'

  if (isLocalTarget && !forceNetworkIdle) {
    // Local preview origin: skip Playwright's fixed 500ms networkidle dead tax and rely on
    // 'load' + deterministic font/image/print-ready barriers downstream.
    try {
      await page.goto(targetUrl, { waitUntil: 'load', timeout: timeoutMs })
    } catch {
      await page.goto(targetUrl, { waitUntil: 'domcontentloaded', timeout: timeoutMs })
    }
  } else {
    await page.goto(targetUrl, { waitUntil: 'domcontentloaded', timeout: timeoutMs })
    await page.waitForLoadState('networkidle', { timeout: Math.min(timeoutMs, 5000) }).catch(() => {})
  }
  return targetUrl
}

/**
 * Adaptive freeze settle: freezes animations, waits a short initial settle, and only pays the
 * secondary animation-drain delay if `document.getAnimations()` still reports active animations.
 */
export async function settleFrozenSlideForCapture(args: {
  page: Page
  freezeScript: string
  initialSettleMs?: number
  animationDrainMs?: number
  finalSettleMs?: number
}): Promise<void> {
  const {
    page,
    freezeScript,
    initialSettleMs = 80,
    animationDrainMs = 340,
    finalSettleMs = 60
  } = args
  await page.evaluate(freezeScript)
  if (initialSettleMs > 0) {
    await page.waitForTimeout(initialSettleMs)
  }
  const hasRunningAnimations = await page
    .evaluate(() => {
      if (typeof document.getAnimations !== 'function') return false
      return document.getAnimations().some((anim) => anim.playState === 'running')
    })
    .catch(() => false)
  if (hasRunningAnimations) {
    await page.evaluate(freezeScript)
    if (animationDrainMs > 0) {
      await page.waitForTimeout(animationDrainMs)
    }
    await page.evaluate(freezeScript)
    if (finalSettleMs > 0) {
      await page.waitForTimeout(finalSettleMs)
    }
  } else {
    await page
      .evaluate(
        () => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))
      )
      .catch(() => {})
  }
}

/**
 * Capture a PNG screenshot scaled natively in Chromium/Skia via CDP `Page.captureScreenshot`
 * (`clip.scale`), avoiding pure-JS `pngjs` decode/resize/re-encode blocking the Node event loop.
 * Falls back cleanly to `resizePngBuffer` if CDP is unavailable or rounds by 1px.
 */
export async function captureScaledPngScreenshot(
  page: Page,
  options: {
    captureWidth: number
    captureHeight: number
    targetWidth: number
    targetHeight: number
  }
): Promise<Buffer> {
  const { captureWidth, captureHeight, targetWidth, targetHeight } = options
  if (captureWidth === targetWidth && captureHeight === targetHeight) {
    return await page.screenshot({
      type: 'png',
      clip: { x: 0, y: 0, width: captureWidth, height: captureHeight }
    })
  }

  const scaleX = targetWidth / captureWidth
  const scaleY = targetHeight / captureHeight
  if (scaleX > 0 && scaleX <= 1 && Math.abs(scaleX - scaleY) < 0.015) {
    let cdpSession: Awaited<ReturnType<BrowserContext['newCDPSession']>> | null = null
    try {
      cdpSession = await page.context().newCDPSession(page)
      const response = (await cdpSession.send('Page.captureScreenshot', {
        format: 'png',
        clip: {
          x: 0,
          y: 0,
          width: captureWidth,
          height: captureHeight,
          scale: scaleX
        }
      })) as { data?: string }
      if (response?.data) {
        const buf = Buffer.from(response.data, 'base64')
        const dims = readPngDimensions(buf)
        if (dims && dims.width === targetWidth && dims.height === targetHeight) {
          return buf
        }
        return resizePngBuffer(buf, targetWidth, targetHeight)
      }
    } catch {
      // Fall through to standard screenshot + JS bilinear resize fallback
    } finally {
      if (cdpSession) await cdpSession.detach().catch(() => {})
    }
  }

  const fullPng = await page.screenshot({
    type: 'png',
    clip: { x: 0, y: 0, width: captureWidth, height: captureHeight }
  })
  return resizePngBuffer(fullPng, targetWidth, targetHeight)
}

export const PRINT_READY_PREFIX = '__PPT_PRINT_READY__'

export function waitForPrintReadyOnPage(args: {
  page: Page
  pageId: string
  timeoutMs: number
}): Promise<{ timedOut: boolean; reportedPageId?: string }> {
  const { page, pageId, timeoutMs } = args
  return new Promise((resolve) => {
    let done = false
    let timeoutRef: NodeJS.Timeout | null = null

    const finalize = (timedOut: boolean, reportedPageId?: string): void => {
      if (done) return
      done = true
      if (timeoutRef) clearTimeout(timeoutRef)
      page.off('console', onConsole)
      page.off('close', onClose)
      resolve({ timedOut, reportedPageId })
    }

    const onConsole = (msg: { text: () => string }): void => {
      const text = msg.text()
      const prefixIndex = text.indexOf(PRINT_READY_PREFIX)
      if (prefixIndex < 0) return
      const suffix = text.slice(prefixIndex + PRINT_READY_PREFIX.length)
      const colonIndex = suffix.indexOf(':')
      const reported = colonIndex >= 0 ? suffix.slice(colonIndex + 1).trim() : ''
      if (reported === pageId || reported === 'page-unknown') {
        finalize(false, reported)
      }
    }

    const onClose = (): void => finalize(true)

    timeoutRef = setTimeout(() => finalize(true), Math.max(500, timeoutMs))
    page.on('console', onConsole)
    page.once('close', onClose)
  })
}

export async function closeChromiumRenderer(): Promise<void> {
  const entries = Array.from(contextPool.values())
  clearContextPoolSync()
  await Promise.all(entries.map((entry) => entry.context.close().catch(() => {})))
  if (!browserPromise) return
  try {
    const browser = await browserPromise
    await browser.close()
  } catch {
    // ignore
  } finally {
    browserPromise = null
  }
}

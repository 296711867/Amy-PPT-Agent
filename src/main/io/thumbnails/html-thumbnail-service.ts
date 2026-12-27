import { createHash } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import pLimit from 'p-limit'
import { getUserDataRoot, isDevMode } from '@server/env'
import {
  captureScaledPngScreenshot,
  navigatePageToSlideFile,
  settleFrozenSlideForCapture,
  waitForPrintReadyOnPage,
  waitForSlideDocumentReady,
  waitForThumbnailMediaReady,
  withRenderPage
} from '@server/renderer/chromium'
import type { PPTDatabase, ThumbnailRecord } from '../../db/database'
import type { HtmlThumbnailResourceType } from '@shared/thumbnail'
import { allowLocalAssetRoot } from '../local-asset-roots'
import { FREEZE_PAGE_FOR_EXPORT_SCRIPT } from '../html-pptx/browser-scripts'
import {
  collectCssDependencyKeys,
  collectMergedPageResourceKeys,
  resolveMergeFileInside
} from '../../session/page-merge-rewriter'

const DEFAULT_CAPTURE_WIDTH = 1600
const DEFAULT_CAPTURE_HEIGHT = 900
const DEFAULT_THUMBNAIL_WIDTH = 640
const DEFAULT_THUMBNAIL_HEIGHT = 360
export const HTML_THUMBNAIL_CONCURRENCY = process.env.VITEST
  ? 2
  : Math.max(2, Math.min(4, Math.floor((os.cpus().length || 4) / 2)))
const PRINT_READY_DEFAULT_TIMEOUT_MS = 8000
const PRINT_READY_SETTLE_MS = 90
const PRINT_READY_PASS_TWO_DELAY_MS = 350
const PRINT_READY_PASS_THREE_DELAY_MS = 60
const MAX_SOURCE_STABILITY_ATTEMPTS = 2

export type HtmlThumbnailRequest = {
  resourceType: HtmlThumbnailResourceType
  resourceId: string
  variant?: string
  sourcePath: string
  pageId?: string
  query?: Record<string, string>
  captureWidth?: number
  captureHeight?: number
  thumbnailWidth?: number
  thumbnailHeight?: number
}

export type HtmlThumbnailTaskStatus = 'queued' | 'running' | 'completed' | 'failed'

export type HtmlThumbnailTask = {
  resourceType: HtmlThumbnailResourceType
  resourceId: string
  variant: string
  status: HtmlThumbnailTaskStatus
  thumbnailPath: string | null
  error?: string
}

let thumbnailDb: PPTDatabase | null = null
const thumbnailLimit = pLimit(HTML_THUMBNAIL_CONCURRENCY)
const backgroundTasks = new Map<string, HtmlThumbnailTask>()
const taskListeners = new Set<(task: HtmlThumbnailTask) => void>()
const FRESH_THUMBNAIL_CACHE_TTL_MS = 10_000
const freshThumbnailMemoryCache = new Map<
  string,
  { signature: string; thumbnailPath: string; expiresAt: number }
>()

export function configureHtmlThumbnailService(db: PPTDatabase): void {
  thumbnailDb = db
  freshThumbnailMemoryCache.clear()
  const cacheRoot = resolveHtmlThumbnailCacheRoot()
  fs.mkdirSync(cacheRoot, { recursive: true })
  for (const entry of fs.readdirSync(cacheRoot, { withFileTypes: true })) {
    if (entry.isFile() && entry.name.endsWith('.tmp')) {
      try {
        fs.rmSync(path.join(cacheRoot, entry.name), { force: true })
      } catch {
        // A stale temp file must not prevent the app from starting.
      }
    }
  }
  allowLocalAssetRoot(cacheRoot)
}

export function onHtmlThumbnailTaskChanged(
  listener: (task: HtmlThumbnailTask) => void
): () => void {
  taskListeners.add(listener)
  return () => taskListeners.delete(listener)
}

function emitTaskChanged(task: HtmlThumbnailTask): void {
  for (const listener of taskListeners) listener({ ...task })
}

function getDb(): PPTDatabase {
  if (!thumbnailDb) throw new Error('Thumbnail service is not initialized')
  return thumbnailDb
}

function thumbnailTaskKey(
  resourceType: HtmlThumbnailResourceType,
  resourceId: string,
  variant: string
): string {
  return `${resourceType}\u0000${resourceId}\u0000${variant}`
}

function normalizeDimension(value: number | undefined, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.max(64, Math.min(4096, Math.round(value)))
    : fallback
}

function normalizeRequest(request: HtmlThumbnailRequest): Required<HtmlThumbnailRequest> {
  const query = Object.fromEntries(
    Object.entries(request.query || {})
      .map(([key, value]) => [String(key), String(value)] as const)
      .sort(([left], [right]) => left.localeCompare(right))
  )
  return {
    resourceType: request.resourceType,
    resourceId: String(request.resourceId || '').trim(),
    variant: String(request.variant || 'default').trim() || 'default',
    sourcePath: path.resolve(request.sourcePath),
    pageId: String(request.pageId || '').trim(),
    query,
    captureWidth: normalizeDimension(request.captureWidth, DEFAULT_CAPTURE_WIDTH),
    captureHeight: normalizeDimension(request.captureHeight, DEFAULT_CAPTURE_HEIGHT),
    thumbnailWidth: normalizeDimension(request.thumbnailWidth, DEFAULT_THUMBNAIL_WIDTH),
    thumbnailHeight: normalizeDimension(request.thumbnailHeight, DEFAULT_THUMBNAIL_HEIGHT)
  }
}

function validateRequest(request: Required<HtmlThumbnailRequest>): void {
  if (!request.resourceType) throw new Error('Thumbnail resourceType is required')
  if (!request.resourceId) throw new Error('Thumbnail resourceId is required')
}

export async function computeHtmlAssetFingerprint(sourcePath: string): Promise<string> {
  const root = path.dirname(sourcePath)
  const html = await fs.promises.readFile(sourcePath, 'utf-8')
  if (!/<(?:img|image|picture|source|link)\b|url\s*\(|@import/i.test(html)) {
    return ''
  }

  const pending = new Set(collectMergedPageResourceKeys(html))
  const entries: string[] = []

  for (const key of pending) {
    if (pending.size > 2048) throw new Error('Too many thumbnail dependencies')
    if (!key || key.includes('\0') || path.isAbsolute(key)) continue

    const file = await resolveMergeFileInside(path.resolve(root, key), root)
    if (!file) {
      entries.push(JSON.stringify([key, 'missing']))
      continue
    }

    const stat = await fs.promises.stat(file).catch(() => null)
    if (!stat?.isFile()) continue
    entries.push(JSON.stringify([key, stat.size, Math.floor(stat.mtimeMs), Math.floor(stat.ctimeMs)]))

    if (/\.css$/i.test(file)) {
      if (stat.size > 2 * 1024 * 1024) throw new Error('Thumbnail stylesheet too large')
      const css = await fs.promises.readFile(file, 'utf-8')
      for (const dependency of collectCssDependencyKeys(css, key)) {
        pending.add(dependency)
      }
    }
  }

  return createHash('sha256')
    .update(JSON.stringify(['thumbnail-media-v2', html, entries.sort()]))
    .digest('hex')
}

async function requestSignature(request: Required<HtmlThumbnailRequest>): Promise<string> {
  const fingerprint = await computeHtmlAssetFingerprint(request.sourcePath).catch(() => '')
  return fingerprint ? JSON.stringify({ request, fingerprint }) : JSON.stringify(request)
}

export function resolveHtmlThumbnailCacheRoot(): string {
  return path.join(getUserDataRoot(), isDevMode() ? 'html-thumbnails-dev' : 'html-thumbnails')
}

export function resolveHtmlThumbnailPath(
  resourceType: HtmlThumbnailResourceType,
  resourceId: string,
  variant = 'default',
  size?: { width: number; height: number }
): string {
  const key = createHash('sha256')
    .update(
      JSON.stringify({
        resourceType,
        resourceId,
        variant,
        width: size?.width || DEFAULT_CAPTURE_WIDTH,
        height: size?.height || DEFAULT_CAPTURE_HEIGHT
      })
    )
    .digest('hex')
    .slice(0, 32)
  return path.join(resolveHtmlThumbnailCacheRoot(), `${key}.png`)
}

function recordToTask(record: ThumbnailRecord | undefined): HtmlThumbnailTask | null {
  if (!record) return null
  return {
    resourceType: record.resourceType,
    resourceId: record.resourceId,
    variant: record.variant,
    status: record.status,
    thumbnailPath:
      record.status === 'completed' && record.thumbnailPath && fs.existsSync(record.thumbnailPath)
        ? record.thumbnailPath
        : null,
    error: record.error || undefined
  }
}

export async function getHtmlThumbnailTask(
  resourceType: HtmlThumbnailResourceType,
  resourceId: string,
  variant = 'default'
): Promise<HtmlThumbnailTask | null> {
  const normalizedVariant = variant.trim() || 'default'
  const key = thumbnailTaskKey(resourceType, resourceId, normalizedVariant)
  const activeTask = backgroundTasks.get(key)
  if (activeTask) return { ...activeTask }
  const record = await getDb().getThumbnailRecord(resourceType, resourceId, normalizedVariant)
  return recordToTask(record)
}

export async function waitForHtmlThumbnailTask(
  resourceType: HtmlThumbnailResourceType,
  resourceId: string,
  variant = 'default',
  timeoutMs = 60_000
): Promise<HtmlThumbnailTask> {
  const normalizedVariant = variant.trim() || 'default'
  return new Promise((resolve, reject) => {
    let finished = false
    let timeoutRef: NodeJS.Timeout | null = null

    const finish = (task: HtmlThumbnailTask): void => {
      if (finished) return
      finished = true
      if (timeoutRef) clearTimeout(timeoutRef)
      unsubscribe()
      if (task.status === 'completed' && task.thumbnailPath) {
        resolve(task)
        return
      }
      reject(new Error(task.error || 'Thumbnail generation failed'))
    }

    const unsubscribe = onHtmlThumbnailTaskChanged((task) => {
      if (
        task.resourceType !== resourceType ||
        task.resourceId !== resourceId ||
        task.variant !== normalizedVariant ||
        (task.status !== 'completed' && task.status !== 'failed')
      ) {
        return
      }
      finish(task)
    })

    timeoutRef = setTimeout(() => {
      finish({
        resourceType,
        resourceId,
        variant: normalizedVariant,
        status: 'failed',
        thumbnailPath: null,
        error: 'Thumbnail generation timed out'
      })
    }, Math.max(1_000, timeoutMs))

    void getHtmlThumbnailTask(resourceType, resourceId, normalizedVariant)
      .then((task) => {
        if (task && (task.status === 'completed' || task.status === 'failed')) finish(task)
      })
      .catch((error) => {
        finish({
          resourceType,
          resourceId,
          variant: normalizedVariant,
          status: 'failed',
          thumbnailPath: null,
          error: error instanceof Error ? error.message : String(error)
        })
      })
  })
}

export async function getFreshHtmlThumbnailPath(
  request: HtmlThumbnailRequest
): Promise<string | null> {
  const normalized = normalizeRequest(request)
  validateRequest(normalized)
  if (!fs.existsSync(normalized.sourcePath)) return null
  const record = await getDb().getThumbnailRecord(
    normalized.resourceType,
    normalized.resourceId,
    normalized.variant
  )
  if (!record || record.status !== 'completed' || !fs.existsSync(record.thumbnailPath)) return null

  try {
    const sourceMtimeMs = Math.floor(fs.statSync(normalized.sourcePath).mtimeMs)
    const signature = await requestSignature(normalized)
    return record.signature === signature && record.sourceMtimeMs >= sourceMtimeMs
      ? record.thumbnailPath
      : null
  } catch {
    return null
  }
}

export async function getFreshHtmlThumbnailPaths(
  requests: HtmlThumbnailRequest[]
): Promise<Map<string, string>> {
  const result = new Map<string, string>()
  if (requests.length === 0) return result

  const validRaw = requests.filter((request) => {
    const resourceType = String(request.resourceType || '').trim()
    const resourceId = String(request.resourceId || '').trim()
    const sourcePath = typeof request.sourcePath === 'string' ? request.sourcePath.trim() : ''
    return resourceType.length > 0 && resourceId.length > 0 && sourcePath.length > 0
  })
  if (validRaw.length === 0) return result

  const now = Date.now()
  const useMemoryCache = !process.env.VITEST
  const statChecked = await Promise.all(
    validRaw.map(async (raw) => {
      const item = normalizeRequest(raw)
      const stat = await fs.promises.stat(item.sourcePath).catch(() => null)
      if (!stat?.isFile()) return null
      const signature = await requestSignature(item)
      return { request: item, signature, sourceMtimeMs: Math.floor(stat.mtimeMs) }
    })
  )

  const uncachedNormalized: Array<{
    request: Required<HtmlThumbnailRequest>
    signature: string
    sourceMtimeMs: number
  }> = []

  for (const entry of statChecked) {
    if (!entry) continue
    if (useMemoryCache) {
      const memKey = thumbnailTaskKey(
        entry.request.resourceType,
        entry.request.resourceId,
        entry.request.variant
      )
      const cached = freshThumbnailMemoryCache.get(memKey)
      if (cached && cached.expiresAt > now && cached.signature === entry.signature) {
        result.set(entry.request.resourceId, cached.thumbnailPath)
        continue
      }
    }
    uncachedNormalized.push(entry)
  }

  if (uncachedNormalized.length === 0) return result

  const groups = new Map<
    string,
    Array<{ request: Required<HtmlThumbnailRequest>; signature: string; sourceMtimeMs: number }>
  >()
  for (const entry of uncachedNormalized) {
    const groupKey = `${entry.request.resourceType}\u0000${entry.request.variant}`
    const arr = groups.get(groupKey) || []
    arr.push(entry)
    groups.set(groupKey, arr)
  }

  const db = getDb()
  for (const arr of groups.values()) {
    const resourceType = arr[0].request.resourceType
    const variant = arr[0].request.variant
    const records = await db.getThumbnailRecords(
      resourceType,
      arr.map((item) => item.request.resourceId),
      variant
    )
    const recordByResourceId = new Map(records.map((record) => [record.resourceId, record]))
    await Promise.all(
      arr.map(async ({ request, signature, sourceMtimeMs }) => {
        const record = recordByResourceId.get(request.resourceId)
        if (!record || record.status !== 'completed' || !record.thumbnailPath) return
        if (record.signature !== signature || record.sourceMtimeMs < sourceMtimeMs) return
        const thumbStat = await fs.promises.stat(record.thumbnailPath).catch(() => null)
        if (!thumbStat?.isFile()) return
        result.set(request.resourceId, record.thumbnailPath)
        if (useMemoryCache) {
          freshThumbnailMemoryCache.set(
            thumbnailTaskKey(request.resourceType, request.resourceId, request.variant),
            {
              signature,
              thumbnailPath: record.thumbnailPath,
              expiresAt: Date.now() + FRESH_THUMBNAIL_CACHE_TTL_MS
            }
          )
        }
      })
    )
  }

  return result
}

async function ensureThumbnailCacheRoot(): Promise<void> {
  const cacheRoot = resolveHtmlThumbnailCacheRoot()
  await fs.promises.mkdir(cacheRoot, { recursive: true })
  allowLocalAssetRoot(cacheRoot)
}

async function captureThumbnail(request: Required<HtmlThumbnailRequest>): Promise<Buffer> {
  return withRenderPage(
    {
      width: request.captureWidth,
      height: request.captureHeight,
      timeoutMs: 25_000,
      contextKey: path.dirname(request.sourcePath)
    },
    async (page) => {
      const masterExpected = fs.existsSync(
        path.join(path.dirname(request.sourcePath), 'master', 'master.css')
      )
        ? '1'
        : '0'
      const masterElementsExpected = fs.existsSync(
        path.join(path.dirname(request.sourcePath), 'master', 'master.html')
      )
        ? '1'
        : '0'

      if (request.pageId) {
        const readyWaitPromise = waitForPrintReadyOnPage({
          page,
          pageId: request.pageId,
          timeoutMs: PRINT_READY_DEFAULT_TIMEOUT_MS
        })
        await navigatePageToSlideFile(page, request.sourcePath, {
          queryParams: {
            ...request.query,
            fit: 'off',
            print: '1',
            export: '1',
            pageId: request.pageId,
            printTimeoutMs: String(PRINT_READY_DEFAULT_TIMEOUT_MS),
            _ts: String(Date.now()),
            _pptMasterExpected: masterExpected,
            _pptMasterElementsExpected: masterElementsExpected
          }
        })
        await page.evaluate(FREEZE_PAGE_FOR_EXPORT_SCRIPT)
        await readyWaitPromise
        await settleFrozenSlideForCapture({
          page,
          freezeScript: FREEZE_PAGE_FOR_EXPORT_SCRIPT,
          initialSettleMs: PRINT_READY_SETTLE_MS,
          animationDrainMs: PRINT_READY_PASS_TWO_DELAY_MS,
          finalSettleMs: PRINT_READY_PASS_THREE_DELAY_MS
        })
      } else {
        await navigatePageToSlideFile(page, request.sourcePath, {
          queryParams: {
            ...request.query,
            _pptMasterExpected: masterExpected,
            _pptMasterElementsExpected: masterElementsExpected
          }
        })
        await waitForSlideDocumentReady(page, 0)
        await page.evaluate(FREEZE_PAGE_FOR_EXPORT_SCRIPT)
        await page.evaluate(
          `new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))`
        )
      }

      await waitForThumbnailMediaReady(page)

      return captureScaledPngScreenshot(page, {
        captureWidth: request.captureWidth,
        captureHeight: request.captureHeight,
        targetWidth: request.thumbnailWidth,
        targetHeight: request.thumbnailHeight
      })
    }
  )
}

async function persistTask(
  request: Required<HtmlThumbnailRequest>,
  status: HtmlThumbnailTaskStatus,
  thumbnailPath: string,
  error?: string,
  sourceMtimeMsOverride?: number,
  signatureOverride?: string
): Promise<void> {
  const sourceMtimeMs =
    sourceMtimeMsOverride ??
    (fs.existsSync(request.sourcePath)
      ? Math.floor((await fs.promises.stat(request.sourcePath)).mtimeMs)
      : 0)
  const signature =
    signatureOverride ??
    (status === 'completed' ? await requestSignature(request) : JSON.stringify(request))
  const memKey = thumbnailTaskKey(request.resourceType, request.resourceId, request.variant)
  if (status === 'completed' && thumbnailPath) {
    freshThumbnailMemoryCache.set(memKey, {
      signature,
      thumbnailPath,
      expiresAt: Date.now() + FRESH_THUMBNAIL_CACHE_TTL_MS
    })
  } else {
    freshThumbnailMemoryCache.delete(memKey)
  }
  await getDb().upsertThumbnailRecord({
    resourceType: request.resourceType,
    resourceId: request.resourceId,
    variant: request.variant,
    sourcePath: request.sourcePath,
    sourceMtimeMs,
    signature,
    thumbnailPath,
    status,
    error: error || null
  })
}

export async function enqueueHtmlThumbnail(
  request: HtmlThumbnailRequest,
  options: { force?: boolean; delayMs?: number } = {}
): Promise<HtmlThumbnailTask> {
  const normalized = normalizeRequest(request)
  validateRequest(normalized)
  const key = thumbnailTaskKey(
    normalized.resourceType,
    normalized.resourceId,
    normalized.variant
  )
  const existing = backgroundTasks.get(key)
  if (existing?.status === 'queued' || existing?.status === 'running') return { ...existing }

  if (!options.force) {
    const thumbnailPath = await getFreshHtmlThumbnailPath(normalized)
    if (thumbnailPath) {
      const completed: HtmlThumbnailTask = {
        resourceType: normalized.resourceType,
        resourceId: normalized.resourceId,
        variant: normalized.variant,
        status: 'completed',
        thumbnailPath
      }
      return { ...completed }
    }
  }

  const queued: HtmlThumbnailTask = {
    resourceType: normalized.resourceType,
    resourceId: normalized.resourceId,
    variant: normalized.variant,
    status: 'queued',
    thumbnailPath: null
  }
  backgroundTasks.set(key, queued)
  await persistTask(normalized, 'queued', queued.thumbnailPath || '')
  emitTaskChanged(queued)

  const readyAt = Date.now() + Math.max(0, options.delayMs || 0)
  void thumbnailLimit(async () => {
    const remainingDelayMs = readyAt - Date.now()
    if (remainingDelayMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, remainingDelayMs))
    }
    let pendingPath = ''
    try {
      const running = { ...queued, status: 'running' as const }
      backgroundTasks.set(key, running)
      await persistTask(normalized, 'running', '')
      emitTaskChanged(running)
      await ensureThumbnailCacheRoot()
      let png: Buffer | null = null
      let capturedSourceMtimeMs = 0
      let stableSignature = ''
      for (let attempt = 0; attempt < MAX_SOURCE_STABILITY_ATTEMPTS; attempt += 1) {
        const sigBefore = await requestSignature(normalized)
        const sourceMtimeBefore = Math.floor((await fs.promises.stat(normalized.sourcePath)).mtimeMs)
        const candidate = await captureThumbnail(normalized)
        const sigAfter = await requestSignature(normalized)
        const sourceMtimeAfter = Math.floor((await fs.promises.stat(normalized.sourcePath)).mtimeMs)
        if (sigBefore === sigAfter && sourceMtimeBefore === sourceMtimeAfter) {
          png = candidate
          stableSignature = sigAfter
          capturedSourceMtimeMs = sourceMtimeAfter
          break
        }
        png = null
      }
      if (!png) throw new Error('Thumbnail source changed during capture')
      const baseThumbnailPath = resolveHtmlThumbnailPath(
        normalized.resourceType,
        normalized.resourceId,
        normalized.variant,
        { width: normalized.captureWidth, height: normalized.captureHeight }
      )
      const contentDigest = createHash('sha256').update(png).digest('hex').slice(0, 16)
      const thumbnailPath = baseThumbnailPath.replace(/\.png$/i, `-${contentDigest}.png`)
      pendingPath = `${thumbnailPath}.tmp`
      await fs.promises.writeFile(pendingPath, png)
      await fs.promises.rename(pendingPath, thumbnailPath)
      const completed: HtmlThumbnailTask = {
        resourceType: normalized.resourceType,
        resourceId: normalized.resourceId,
        variant: normalized.variant,
        status: 'completed',
        thumbnailPath
      }
      await persistTask(
        normalized,
        'completed',
        thumbnailPath,
        undefined,
        capturedSourceMtimeMs,
        stableSignature
      )
      emitTaskChanged(completed)
      backgroundTasks.delete(key)
    } catch (error) {
      if (pendingPath) await fs.promises.rm(pendingPath, { force: true }).catch(() => undefined)
      const message = error instanceof Error ? error.message : String(error)
      const failed: HtmlThumbnailTask = {
        ...queued,
        status: 'failed',
        error: message
      }
      backgroundTasks.set(key, failed)
      await persistTask(normalized, 'failed', '', message).catch(() => undefined)
      emitTaskChanged(failed)
      backgroundTasks.delete(key)
    }
  }).catch(() => backgroundTasks.delete(key))

  return { ...queued }
}

export async function enqueueHtmlThumbnails(
  requests: HtmlThumbnailRequest[],
  options: { force?: boolean; delayMs?: number } = {}
): Promise<HtmlThumbnailTask[]> {
  if (requests.length === 0) return []
  // Single batched freshness lookup before enqueueing to eliminate N+1 DB & stat storms
  const canBatchLookup =
    !options.force && typeof getDb().getThumbnailRecords === 'function'
  const freshPaths = canBatchLookup
    ? await getFreshHtmlThumbnailPaths(requests)
    : new Map<string, string>()
  const tasks: HtmlThumbnailTask[] = []
  for (let index = 0; index < requests.length; index += 1) {
    const req = requests[index]
    const normalizedVariant = String(req.variant || 'default').trim() || 'default'
    const freshPath = !options.force ? freshPaths.get(String(req.resourceId || '').trim()) : undefined
    if (freshPath) {
      tasks.push({
        resourceType: req.resourceType,
        resourceId: String(req.resourceId || '').trim(),
        variant: normalizedVariant,
        status: 'completed',
        thumbnailPath: freshPath
      })
      continue
    }
    tasks.push(
      await enqueueHtmlThumbnail(req, {
        force: options.force,
        delayMs: options.delayMs
      })
    )
  }
  return tasks
}

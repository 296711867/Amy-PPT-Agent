import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { nanoid } from 'nanoid'
import { isPathInsideDir, normalizePathForCompare } from '@shared/path-safety'
import {
  getPreviewOrigin,
  getResourcesRoot,
  getUserDataRoot,
  getWebExportsRoot,
  getWebUploadsRoot
} from '../env'

export const MAX_UPLOAD_BYTES = 50 * 1024 * 1024
const DOWNLOAD_TOKEN_TTL_MS = 2 * 60 * 60 * 1000
const WEB_EXPORT_RETENTION_MS = 6 * 60 * 60 * 1000
const WEB_EXPORT_PRUNE_INTERVAL_MS = 15 * 60 * 1000
let lastExportPruneAt = 0

const ALLOWED_UPLOAD_EXTENSIONS = new Set([
  '.md',
  '.txt',
  '.text',
  '.csv',
  '.docx',
  '.pdf',
  '.pptx',
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
  '.gif',
  '.svg',
  '.mp4',
  '.webm',
  '.mov',
  '.ttf',
  '.otf',
  '.woff',
  '.woff2',
  '.xlsx',
  '.xls',
  '.json',
  '.zip',
  '.html',
  '.htm'
])

export interface PreviewMountEntry {
  mountId: string
  dirPath: string
  realDirPath: string
  createdAt: number
}

export interface DownloadTokenEntry {
  token: string
  filePath: string
  fileName: string
  expiresAt: number
}

const previewMounts = new Map<string, PreviewMountEntry>()
const downloadTokens = new Map<string, DownloadTokenEntry>()
const dynamicAllowedRoots = new Set<string>()

export { isPathInsideDir }

const safeRealpath = (targetPath: string): string | null => {
  try {
    return fs.realpathSync(targetPath)
  } catch {
    return null
  }
}

export function registerAllowedWorkspaceRoot(dirPath: string): void {
  const normalized = path.resolve(dirPath)
  dynamicAllowedRoots.add(normalized)
}

export function getAllowedFileRoots(): string[] {
  const roots = new Set<string>([
    getUserDataRoot(),
    getResourcesRoot(),
    getWebUploadsRoot(),
    getWebExportsRoot(),
    ...Array.from(dynamicAllowedRoots)
  ])
  return Array.from(roots)
}

export function isPathUnderAllowedRoots(targetPath: string): boolean {
  const realTarget = safeRealpath(targetPath) || path.resolve(targetPath)
  return getAllowedFileRoots().some((root) => {
    const realRoot = safeRealpath(root) || path.resolve(root)
    return isPathInsideDir(realTarget, realRoot)
  })
}

const computeMountId = (realDirPath: string): string =>
  crypto.createHash('sha256').update(normalizePathForCompare(realDirPath)).digest('hex').slice(0, 16)

export function registerPreviewMount(dirPath: string): PreviewMountEntry {
  const resolved = path.resolve(dirPath)
  if (!fs.existsSync(resolved)) {
    throw new Error(`Preview mount directory does not exist: ${resolved}`)
  }
  const realDirPath = fs.realpathSync(resolved)
  if (!isPathUnderAllowedRoots(realDirPath)) {
    throw new Error(`Preview mount directory is outside allowed roots: ${realDirPath}`)
  }
  const mountId = computeMountId(realDirPath)
  const existing = previewMounts.get(mountId)
  if (existing) return existing
  const entry: PreviewMountEntry = {
    mountId,
    dirPath: resolved,
    realDirPath,
    createdAt: Date.now()
  }
  previewMounts.set(mountId, entry)
  return entry
}

export function resolvePreviewMountFile(mountId: string, rawRelPath: string): string | null {
  const entry = previewMounts.get(mountId)
  if (!entry) return null

  const cleanedRel = rawRelPath
    .split('/')
    .map((segment) => {
      try {
        return decodeURIComponent(segment)
      } catch {
        return segment
      }
    })
    .filter((segment) => segment.length > 0 && segment !== '.')
    .join(path.sep)

  if (!cleanedRel || cleanedRel.includes('\0')) return null

  const candidate = path.resolve(entry.realDirPath, cleanedRel)
  if (!isPathInsideDir(candidate, entry.realDirPath)) return null

  const realCandidate = safeRealpath(candidate)
  if (!realCandidate) return null
  if (!isPathInsideDir(realCandidate, entry.realDirPath)) return null

  try {
    const stat = fs.statSync(realCandidate)
    if (!stat.isFile()) return null
    return realCandidate
  } catch {
    return null
  }
}

export function buildPreviewUrlForFile(
  filePath: string,
  options?: {
    revision?: string | number
    pageId?: string
    thumbnail?: boolean
    bridge?: boolean
  }
): { url: string; mountId: string; revision: string } {
  const resolvedFile = path.resolve(filePath)
  const dirPath = path.dirname(resolvedFile)
  const fileName = path.basename(resolvedFile)
  const mount = registerPreviewMount(dirPath)
  let sourceMtime = 0
  try {
    sourceMtime = Math.floor(fs.statSync(resolvedFile).mtimeMs)
  } catch {
    sourceMtime = Date.now()
  }
  const suffix =
    options?.revision != null && String(options.revision).trim() !== ''
      ? String(options.revision).trim()
      : '0'
  const revision = `p2-${sourceMtime}-${suffix}`
  const url = new URL(
    `/preview/${mount.mountId}/${encodeURIComponent(revision)}/${encodeURIComponent(fileName)}`,
    getPreviewOrigin()
  )
  if (options?.bridge !== false) {
    url.searchParams.set('pptBridge', '1')
  }
  if (options?.thumbnail) {
    url.searchParams.set('pptThumbnail', '1')
  }
  if (options?.pageId) {
    url.searchParams.set('pptPageId', options.pageId)
  }
  return { url: url.toString(), mountId: mount.mountId, revision }
}

const pruneExpiredDownloadTokens = (): void => {
  const now = Date.now()
  for (const [token, entry] of downloadTokens.entries()) {
    if (entry.expiresAt <= now) {
      downloadTokens.delete(token)
    }
  }
}

/**
 * Best-effort TTL cleanup for generated files in `web-exports` so repeated Web exports
 * never grow unbounded on disk while keeping active download tokens intact.
 */
export async function pruneExpiredWebExports(maxAgeMs = WEB_EXPORT_RETENTION_MS): Promise<number> {
  const exportsRoot = getWebExportsRoot()
  if (!fs.existsSync(exportsRoot)) return 0
  const cutoff = Date.now() - Math.max(60_000, maxAgeMs)
  const activeFiles = new Set(
    Array.from(downloadTokens.values()).map((entry) => normalizePathForCompare(entry.filePath))
  )
  const entries = await fs.promises.readdir(exportsRoot, { withFileTypes: true }).catch(() => [])
  let removed = 0
  for (const entry of entries) {
    const fullPath = path.join(exportsRoot, entry.name)
    if (activeFiles.has(normalizePathForCompare(fullPath))) continue
    const stat = await fs.promises.lstat(fullPath).catch(() => null)
    if (!stat || stat.isSymbolicLink()) continue
    if (stat.mtimeMs > cutoff) continue
    try {
      await fs.promises.rm(fullPath, { recursive: true, force: true })
      removed += 1
    } catch {
      // Ignore locked or already-removed export artifacts
    }
  }
  return removed
}

const maybePruneWebExports = (): void => {
  const now = Date.now()
  if (now - lastExportPruneAt < WEB_EXPORT_PRUNE_INTERVAL_MS) return
  lastExportPruneAt = now
  void pruneExpiredWebExports().catch(() => {})
}

export function registerDownloadToken(
  filePath: string,
  preferredFileName?: string
): { token: string; downloadUrl: string; fileName: string } {
  pruneExpiredDownloadTokens()
  maybePruneWebExports()
  const resolved = path.resolve(filePath)
  const realFile = safeRealpath(resolved) || resolved
  if (!fs.existsSync(realFile)) {
    throw new Error(`Export file not found: ${resolved}`)
  }
  const fileName = (preferredFileName || path.basename(realFile)).replace(/[\\/:*?"<>|]+/g, '_')
  const token = nanoid(24)
  downloadTokens.set(token, {
    token,
    filePath: realFile,
    fileName,
    expiresAt: Date.now() + DOWNLOAD_TOKEN_TTL_MS
  })
  return {
    token,
    downloadUrl: `/api/download/${token}`,
    fileName
  }
}

export function resolveDownloadToken(token: string): DownloadTokenEntry | null {
  pruneExpiredDownloadTokens()
  const entry = downloadTokens.get(token)
  if (!entry) return null
  if (entry.expiresAt <= Date.now()) {
    downloadTokens.delete(token)
    return null
  }
  if (!fs.existsSync(entry.filePath)) {
    downloadTokens.delete(token)
    return null
  }
  return entry
}

const sanitizeUploadName = (name: string): string => {
  const base = path.basename(name || 'upload.bin')
  const ext = path.extname(base).toLowerCase()
  const stem = path
    .basename(base, ext)
    .replace(/[\\/:*?"<>|\s]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64)
  return `${stem || 'file'}${ext}`
}

export async function saveUploadedBuffer(
  buffer: Buffer,
  originalName: string
): Promise<{ assetId: string; path: string; name: string; size: number }> {
  if (buffer.byteLength <= 0) {
    throw new Error('Uploaded file is empty')
  }
  if (buffer.byteLength > MAX_UPLOAD_BYTES) {
    throw new Error(`Uploaded file exceeds ${Math.round(MAX_UPLOAD_BYTES / 1024 / 1024)}MB limit`)
  }
  const safeName = sanitizeUploadName(originalName)
  const ext = path.extname(safeName).toLowerCase()
  if (!ext || !ALLOWED_UPLOAD_EXTENSIONS.has(ext)) {
    throw new Error(`Unsupported file extension: ${ext || '(none)'}`)
  }

  const assetId = nanoid(12)
  const uploadsRoot = getWebUploadsRoot()
  const targetPath = path.join(uploadsRoot, `${Date.now()}-${assetId}-${safeName}`)
  await fs.promises.writeFile(targetPath, buffer)
  return {
    assetId,
    path: targetPath,
    name: path.basename(originalName || safeName),
    size: buffer.byteLength
  }
}

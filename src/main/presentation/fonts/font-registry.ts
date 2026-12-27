/**
 * Font registry: bundled Google Fonts (local-first) + user-uploaded fonts infrastructure.
 * Used by buildScaffoldDocument to auto-inject font loading + CSS variables.
 * Presentation-domain capability; legacy tools/font-registry remains a forwarding shim.
 */

import crypto from 'crypto'
import fs from 'fs'
import path from 'path'
import { getResourcesRoot, getUserDataRoot } from '@server/env'
import { normalizeFontFileFormat, type FontFileFormat } from '@shared/font-file'

export { normalizeFontFileFormat } from '@shared/font-file'

export type FontSource = 'google' | 'uploaded' | 'system'
export type FontRole = 'title' | 'subtitle' | 'body'
export type FontScript = 'latin' | 'cjk'

export interface FontFileEntry {
  file: string
  weight: number
  style: 'normal' | 'italic'
  format?: FontFileFormat
  size?: number
  sha256?: string
  unicodeRange?: string
}

export interface FontRegistryEntry {
  id: string
  family: string
  source: 'uploaded'
  category: string
  role: FontRole[]
  scripts: FontScript[]
  createdAt: number
  updatedAt: number
  files: FontFileEntry[]
  strategy?: 'raw' | 'woff2' | 'unicode-split'
  sourceSha256?: string
  originalTotalSize?: number
  optimizedTotalSize?: number
  chunkCount?: number
  avgChunkSize?: number
  notice?: string
}

export interface AvailableFont {
  id: string
  family: string
  source: FontSource
  category: string
  role: FontRole[]
  scripts: FontScript[]
  files?: FontFileEntry[]
  strategy?: 'raw' | 'woff2' | 'unicode-split'
  originalTotalSize?: number
  optimizedTotalSize?: number
  chunkCount?: number
  avgChunkSize?: number
  notice?: string
}

export type ProjectFontResource = {
  sourcePath: string
  targetPath: string
}

export type ProjectFontResources = {
  css: string
  assets: ProjectFontResource[]
}

export interface FontRegistryFile {
  version: 1
  fonts: FontRegistryEntry[]
}

export interface GoogleFontEntry {
  id: string
  family: string
  /** Category for AI selection guidance */
  category: string
  role: FontRole[]
  scripts: FontScript[]
}

export interface SystemFontEntry extends GoogleFontEntry {
  source: 'system'
  fileNames: string[]
}

/**
 * Built-in Google Fonts catalog (local-first).
 * Key = font family name (must match titleFont/bodyFont in design contract).
 * Woff2 files live in resources/google-fonts/{FamilyName}/.
 */
const GOOGLE_FONTS: Record<string, GoogleFontEntry> = {
  Poppins: {
    id: 'google:poppins',
    family: 'Poppins',
    category: 'sans-body',
    role: ['body', 'subtitle', 'title'],
    scripts: ['latin']
  },
  Inter: {
    id: 'google:inter',
    family: 'Inter',
    category: 'sans-body',
    role: ['body', 'subtitle', 'title'],
    scripts: ['latin']
  },
  Montserrat: {
    id: 'google:montserrat',
    family: 'Montserrat',
    category: 'sans-title',
    role: ['title', 'subtitle'],
    scripts: ['latin']
  },
  'Space Grotesk': {
    id: 'google:space-grotesk',
    family: 'Space Grotesk',
    category: 'sans-title',
    role: ['title', 'subtitle', 'body'],
    scripts: ['latin']
  },
  'Bebas Neue': {
    id: 'google:bebas-neue',
    family: 'Bebas Neue',
    category: 'display',
    role: ['title', 'subtitle'],
    scripts: ['latin']
  },
  'Playfair Display': {
    id: 'google:playfair-display',
    family: 'Playfair Display',
    category: 'serif',
    role: ['title', 'subtitle'],
    scripts: ['latin']
  },
  Merriweather: {
    id: 'google:merriweather',
    family: 'Merriweather',
    category: 'serif',
    role: ['body', 'subtitle', 'title'],
    scripts: ['latin']
  },
  Caveat: {
    id: 'google:caveat',
    family: 'Caveat',
    category: 'handwriting',
    role: ['title', 'subtitle'],
    scripts: ['latin']
  },
  'Dancing Script': {
    id: 'google:dancing-script',
    family: 'Dancing Script',
    category: 'handwriting',
    role: ['title', 'subtitle'],
    scripts: ['latin']
  },
  'Fira Code': {
    id: 'google:fira-code',
    family: 'Fira Code',
    category: 'mono',
    role: ['body', 'subtitle'],
    scripts: ['latin']
  },
  'Noto Sans SC': {
    id: 'google:noto-sans-sc',
    family: 'Noto Sans SC',
    category: 'cjk-sans',
    role: ['body', 'subtitle', 'title'],
    scripts: ['cjk', 'latin']
  },
  'Noto Serif SC': {
    id: 'google:noto-serif-sc',
    family: 'Noto Serif SC',
    category: 'cjk-serif',
    role: ['body', 'subtitle', 'title'],
    scripts: ['cjk', 'latin']
  },
  'ZCOOL XiaoWei': {
    id: 'google:zcool-xiaowei',
    family: 'ZCOOL XiaoWei',
    category: 'cjk-display',
    role: ['title', 'subtitle'],
    scripts: ['cjk']
  },
  'Ma Shan Zheng': {
    id: 'google:ma-shan-zheng',
    family: 'Ma Shan Zheng',
    category: 'cjk-display',
    role: ['title', 'subtitle'],
    scripts: ['cjk']
  }
}

export const AVAILABLE_GOOGLE_FONTS = GOOGLE_FONTS

const SYSTEM_FONTS: Record<string, SystemFontEntry> = {
  'Microsoft YaHei': {
    id: 'system:microsoft-yahei',
    family: 'Microsoft YaHei',
    source: 'system',
    category: 'cjk-sans',
    role: ['title', 'subtitle', 'body'],
    scripts: ['cjk', 'latin'],
    fileNames: ['msyh.ttc', 'msyhbd.ttc']
  },
  Arial: {
    id: 'system:arial',
    family: 'Arial',
    source: 'system',
    category: 'sans-body',
    role: ['title', 'subtitle', 'body'],
    scripts: ['latin'],
    fileNames: ['arial.ttf']
  },
  Aptos: {
    id: 'system:aptos',
    family: 'Aptos',
    source: 'system',
    category: 'sans-body',
    role: ['title', 'subtitle', 'body'],
    scripts: ['latin'],
    fileNames: ['Aptos.ttf', 'AptosDisplay.ttf']
  },
  Calibri: {
    id: 'system:calibri',
    family: 'Calibri',
    source: 'system',
    category: 'sans-body',
    role: ['title', 'subtitle', 'body'],
    scripts: ['latin'],
    fileNames: ['calibri.ttf']
  },
  DengXian: {
    id: 'system:dengxian',
    family: 'DengXian',
    source: 'system',
    category: 'cjk-sans',
    role: ['title', 'subtitle', 'body'],
    scripts: ['cjk', 'latin'],
    fileNames: ['Deng.ttf', 'Dengb.ttf']
  },
  'Segoe UI': {
    id: 'system:segoe-ui',
    family: 'Segoe UI',
    source: 'system',
    category: 'sans-body',
    role: ['title', 'subtitle', 'body'],
    scripts: ['latin'],
    fileNames: ['segoeui.ttf']
  },
  'HarmonyOS Sans SC': {
    id: 'system:harmonyos-sans-sc',
    family: 'HarmonyOS Sans SC',
    source: 'system',
    category: 'cjk-sans',
    role: ['title', 'subtitle', 'body'],
    scripts: ['cjk', 'latin'],
    fileNames: [
      'HarmonyOS_Sans_SC_Regular.ttf',
      'HarmonyOS_Sans_SC_Medium.ttf',
      'HarmonyOS_Sans_SC_Bold.ttf'
    ]
  },
  'Source Han Sans CN': {
    id: 'system:source-han-sans-cn',
    family: 'Source Han Sans CN',
    source: 'system',
    category: 'cjk-sans',
    role: ['title', 'subtitle', 'body'],
    scripts: ['cjk', 'latin'],
    fileNames: [
      'SourceHanSansCN-Regular.otf',
      'SourceHanSansCN-Medium.otf',
      'SourceHanSansCN-Bold.otf',
      '思源黑体 CN Regular.otf',
      '思源黑体 CN Medium.otf',
      '思源黑体 CN Bold.otf'
    ]
  },
  'Source Han Serif CN': {
    id: 'system:source-han-serif-cn',
    family: 'Source Han Serif CN',
    source: 'system',
    category: 'cjk-serif',
    role: ['title', 'subtitle', 'body'],
    scripts: ['cjk', 'latin'],
    fileNames: [
      'SourceHanSerifCN-Regular.otf',
      'SourceHanSerifCN-SemiBold.otf',
      'SourceHanSerifCN-Bold.otf',
      'SourceHanSerifCN-Heavy.otf',
      '思源宋体 CN Regular.otf',
      '思源宋体 CN Bold.otf',
      '思源宋体 CN Heavy.otf'
    ]
  },
  'LXGW WenKai': {
    id: 'system:lxgw-wenkai',
    family: 'LXGW WenKai',
    source: 'system',
    category: 'cjk-serif',
    role: ['title', 'subtitle', 'body'],
    scripts: ['cjk', 'latin'],
    fileNames: ['LXGWWenKai-Regular.ttf', 'LXGWWenKai-Medium.ttf', 'LXGWWenKai-Bold.ttf']
  },
  'Smiley Sans': {
    id: 'system:smiley-sans',
    family: 'Smiley Sans',
    source: 'system',
    category: 'cjk-display',
    role: ['title', 'subtitle'],
    scripts: ['cjk', 'latin'],
    fileNames: ['SmileySans-Oblique.ttf', 'SmileySans-Oblique.otf']
  },
  STKaiti: {
    id: 'system:stkaiti',
    family: 'STKaiti',
    source: 'system',
    category: 'cjk-serif',
    role: ['title', 'subtitle', 'body'],
    scripts: ['cjk', 'latin'],
    fileNames: ['STKAITI.TTF', 'simkai.ttf']
  },
  STFangsong: {
    id: 'system:stfangsong',
    family: 'STFangsong',
    source: 'system',
    category: 'cjk-serif',
    role: ['title', 'subtitle', 'body'],
    scripts: ['cjk', 'latin'],
    fileNames: ['STFANGSO.TTF', 'simfang.ttf']
  },
  'Cascadia Code': {
    id: 'system:cascadia-code',
    family: 'Cascadia Code',
    source: 'system',
    category: 'mono',
    role: ['subtitle', 'body'],
    scripts: ['latin'],
    fileNames: ['CascadiaCode.ttf']
  },
  PangMenZhengDao: {
    id: 'system:pangmenzhengdao',
    family: 'PangMenZhengDao',
    source: 'system',
    category: 'cjk-display',
    role: ['title'],
    scripts: ['cjk', 'latin'],
    fileNames: ['庞门正道标题体.ttf']
  },
  OPPOSans: {
    id: 'system:oppo-sans',
    family: 'OPPOSans',
    source: 'system',
    category: 'cjk-sans',
    role: ['title', 'subtitle', 'body'],
    scripts: ['cjk', 'latin'],
    fileNames: ['OPPOSans-B.ttf', 'OPPOSans-M.ttf', 'OPPOSans-R.ttf']
  }
}

export const AVAILABLE_SYSTEM_FONTS = SYSTEM_FONTS

const getSystemFontRoots = (): string[] => {
  if (process.platform !== 'win32') return []
  const roots: string[] = [path.join(process.env.WINDIR || 'C:\\Windows', 'Fonts')]
  if (process.env.LOCALAPPDATA) {
    roots.push(path.join(process.env.LOCALAPPDATA, 'Microsoft', 'Windows', 'Fonts'))
  }
  return roots
}

let systemFontsCache: { expiresAt: number; items: SystemFontEntry[] } | null = null

export const isSystemFontAvailable = (font: SystemFontEntry): boolean => {
  const roots = getSystemFontRoots()
  return (
    roots.length > 0 &&
    roots.some((root) => font.fileNames.some((file) => fs.existsSync(path.join(root, file))))
  )
}

export const getAvailableSystemFonts = (): SystemFontEntry[] => {
  const now = Date.now()
  if (systemFontsCache && systemFontsCache.expiresAt > now) {
    return systemFontsCache.items
  }
  const items = Object.values(SYSTEM_FONTS).filter(isSystemFontAvailable)
  systemFontsCache = { expiresAt: now + 5_000, items }
  return items
}

const DEFAULT_REGISTRY: FontRegistryFile = { version: 1, fonts: [] }

const normalizeFamily = (value: string): string => value.replace(/\s+/g, ' ').trim()
export const cssEscapeString = (value: string): string =>
  value
    .replace(/[\r\n\0]+/g, '')
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/</g, '\\3c ')
    .replace(/>/g, '\\3e ')

export const assertValidFontFamilyName = (family: string): string => {
  const normalized = normalizeFamily(family)
  if (!normalized) throw new Error('字体族名称不能为空')
  if (normalized.length > 120) throw new Error('字体族名称不能超过 120 个字符')
  if (/[<>"'\\;{}\r\n\0]/.test(normalized)) {
    throw new Error('字体族名称包含非法字符（不支持 < > " \' \\ ; { }）')
  }
  return normalized
}

/** Bundled Google Fonts directory: resources/google-fonts/ */
export function getBundledFontsRoot(): string {
  return path.join(getResourcesRoot(), 'google-fonts')
}

/** Directory name for a font family: "Noto Sans SC" → "Noto_Sans_SC" */
const familyDirName = (family: string): string => family.replace(/ /g, '_')

export function getUserFontsRoot(): string {
  return path.join(getUserDataRoot(), 'userFonts')
}

export function getUserFontRegistryPath(): string {
  return path.join(getUserFontsRoot(), 'registry.json')
}

export function getUserFontFilesRoot(): string {
  return path.join(getUserFontsRoot(), 'files')
}

const normalizeRoles = (value: unknown): FontRole[] => {
  const roles = Array.isArray(value) ? value : []
  const normalized = roles.filter(
    (item): item is FontRole => item === 'title' || item === 'subtitle' || item === 'body'
  )
  return normalized.length > 0 ? Array.from(new Set(normalized)) : ['title', 'subtitle', 'body']
}

const normalizeScripts = (value: unknown): FontScript[] => {
  const scripts = Array.isArray(value) ? value : []
  const normalized = scripts.filter((item): item is FontScript => item === 'latin' || item === 'cjk')
  return normalized.length > 0 ? Array.from(new Set(normalized)) : []
}

const isSafeSinglePathSegment = (value: string): boolean =>
  Boolean(value) &&
  value !== '.' &&
  value !== '..' &&
  !value.includes('/') &&
  !value.includes('\\') &&
  !value.includes('\0')

export const sanitizeUnicodeRange = (value: unknown): string | undefined => {
  if (typeof value !== 'string') return undefined
  const trimmed = value.trim()
  if (!trimmed) return undefined
  return /^[U+0-9a-fA-F,\s?-]+$/.test(trimmed) ? trimmed : undefined
}

const normalizeFontFile = (value: unknown): FontFileEntry | null => {
  const record = value && typeof value === 'object' ? (value as Record<string, unknown>) : {}
  const file = String(record.file || '').trim()
  if (!isSafeSinglePathSegment(file)) return null
  const weight = Number(record.weight)
  const unicodeRange = sanitizeUnicodeRange(record.unicodeRange)
  return {
    file,
    weight: Number.isFinite(weight) ? Math.min(1000, Math.max(1, Math.floor(weight))) : 400,
    style: record.style === 'italic' ? 'italic' : 'normal',
    format: normalizeFontFileFormat(record.format, file),
    size: Number.isFinite(Number(record.size)) ? Math.max(0, Math.floor(Number(record.size))) : undefined,
    sha256: typeof record.sha256 === 'string' ? record.sha256 : undefined,
    ...(unicodeRange ? { unicodeRange } : {})
  }
}

const normalizeStrategy = (value: unknown): FontRegistryEntry['strategy'] =>
  value === 'raw' || value === 'woff2' || value === 'unicode-split' ? value : undefined

const parseOptionalNonNegInt = (value: unknown): number | undefined => {
  if (typeof value !== 'number' || !Number.isFinite(value)) return undefined
  return Math.max(0, Math.floor(value))
}

const normalizeUserFontEntry = (value: unknown): FontRegistryEntry | null => {
  const record = value && typeof value === 'object' ? (value as Record<string, unknown>) : {}
  const id = String(record.id || '').trim()
  const family = normalizeFamily(String(record.family || ''))
  const files = Array.isArray(record.files)
    ? record.files.map(normalizeFontFile).filter((item): item is FontFileEntry => Boolean(item))
    : []
  if (!isSafeSinglePathSegment(id) || !family || files.length === 0) return null
  const now = Math.floor(Date.now() / 1000)
  const strategy = normalizeStrategy(record.strategy)
  const originalTotalSize = parseOptionalNonNegInt(record.originalTotalSize)
  const optimizedTotalSize = parseOptionalNonNegInt(record.optimizedTotalSize)
  const rawChunkCount = parseOptionalNonNegInt(record.chunkCount)
  const chunkCount = rawChunkCount !== undefined ? Math.max(1, rawChunkCount) : undefined
  const avgChunkSize = parseOptionalNonNegInt(record.avgChunkSize)
  const createdAt = parseOptionalNonNegInt(record.createdAt) ?? now
  const updatedAt = parseOptionalNonNegInt(record.updatedAt) ?? now
  return {
    id,
    family,
    source: 'uploaded',
    category: String(record.category || 'brand').trim() || 'brand',
    role: normalizeRoles(record.role),
    scripts: normalizeScripts(record.scripts),
    createdAt,
    updatedAt,
    files,
    ...(strategy ? { strategy } : {}),
    ...(typeof record.sourceSha256 === 'string' && record.sourceSha256 ? { sourceSha256: record.sourceSha256 } : {}),
    ...(originalTotalSize !== undefined ? { originalTotalSize } : {}),
    ...(optimizedTotalSize !== undefined ? { optimizedTotalSize } : {}),
    ...(chunkCount !== undefined ? { chunkCount } : {}),
    ...(avgChunkSize !== undefined ? { avgChunkSize } : {}),
    ...(typeof record.notice === 'string' && record.notice.trim() ? { notice: record.notice.trim() } : {})
  }
}

export async function readUserFontRegistry(): Promise<FontRegistryFile> {
  const registryPath = getUserFontRegistryPath()
  try {
    const raw = await fs.promises.readFile(registryPath, 'utf-8')
    const parsed = JSON.parse(raw) as Partial<FontRegistryFile>
    const fonts = Array.isArray(parsed.fonts)
      ? parsed.fonts.map(normalizeUserFontEntry).filter((item): item is FontRegistryEntry => Boolean(item))
      : []
    return { version: 1, fonts }
  } catch (error) {
    // Always return a fresh object so callers can never mutate a shared module singleton
    if ((error as NodeJS.ErrnoException)?.code === 'ENOENT') return { version: 1, fonts: [] }
    throw error
  }
}

let registryMutationQueue: Promise<unknown> = Promise.resolve()

/**
 * Serialize all user-font registry mutations so concurrent long-running conversions
 * never suffer lost updates or `.tmp` rename collisions.
 */
export async function mutateUserFontRegistry<T>(
  mutator: (current: FontRegistryFile) => Promise<{ next?: FontRegistryFile; result: T }> | { next?: FontRegistryFile; result: T }
): Promise<T> {
  const run = async (): Promise<T> => {
    const current = await readUserFontRegistry()
    const { next, result } = await mutator(current)
    if (next) {
      await writeUserFontRegistry(next)
    }
    return result
  }
  const chained = registryMutationQueue.then(run, run)
  registryMutationQueue = chained.then(
    () => undefined,
    () => undefined
  )
  return chained
}

export async function writeUserFontRegistry(registry: FontRegistryFile): Promise<void> {
  const root = getUserFontsRoot()
  await fs.promises.mkdir(root, { recursive: true })
  const registryPath = getUserFontRegistryPath()
  const tmpPath = `${registryPath}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`
  const payload: FontRegistryFile = {
    version: 1,
    fonts: registry.fonts.map((entry) => ({
      ...entry,
      family: normalizeFamily(entry.family),
      role: normalizeRoles(entry.role),
      scripts: normalizeScripts(entry.scripts),
      files: entry.files.map((file) => ({
        ...file,
        style: file.style === 'italic' ? 'italic' : 'normal'
      }))
    }))
  }
  try {
    await fs.promises.writeFile(tmpPath, `${JSON.stringify(payload, null, 2)}\n`, 'utf-8')
    await fs.promises.rename(tmpPath, registryPath)
  } catch (error) {
    await fs.promises.rm(tmpPath, { force: true }).catch(() => undefined)
    throw error
  }
}

export function getGoogleFont(family: string): GoogleFontEntry | undefined {
  return GOOGLE_FONTS[normalizeFamily(family)]
}

export async function getUserFont(family: string): Promise<FontRegistryEntry | undefined> {
  const normalized = normalizeFamily(family)
  const registry = await readUserFontRegistry()
  return registry.fonts.find((entry) => entry.family === normalized)
}

export async function getAvailableFonts(): Promise<AvailableFont[]> {
  const registry = await readUserFontRegistry()
  return [
    ...Object.values(GOOGLE_FONTS).map((entry): AvailableFont => ({
      id: entry.id,
      family: entry.family,
      source: 'google',
      category: entry.category,
      role: entry.role,
      scripts: entry.scripts
    })),
    ...getAvailableSystemFonts().map((entry): AvailableFont => ({
      id: entry.id,
      family: entry.family,
      source: 'system',
      category: entry.category,
      role: entry.role,
      scripts: entry.scripts
    })),
    ...registry.fonts.map((entry): AvailableFont => ({
      id: entry.id,
      family: entry.family,
      source: 'uploaded',
      category: entry.category,
      role: entry.role,
      scripts: entry.scripts,
      files: entry.files,
      strategy: entry.strategy,
      originalTotalSize: entry.originalTotalSize,
      optimizedTotalSize: entry.optimizedTotalSize,
      chunkCount: entry.chunkCount,
      avgChunkSize: entry.avgChunkSize,
      notice: entry.notice
    }))
  ]
}

export async function assertFontFamilyAvailable(family: string, fieldName: string): Promise<void> {
  const normalized = normalizeFamily(family)
  if (!normalized) throw new Error(`${fieldName} 不能为空`)
  if (GOOGLE_FONTS[normalized]) return
  const system = SYSTEM_FONTS[normalized]
  if (system && isSystemFontAvailable(system)) return
  const uploaded = await getUserFont(normalized)
  if (uploaded) return
  throw new Error(`${fieldName} 不在可用字体列表中：${normalized}`)
}

export async function assertFontFamilyNameAvailableForUpload(family: string, currentFontId?: string): Promise<void> {
  const normalized = assertValidFontFamilyName(family)
  const lower = normalized.toLowerCase()
  if (Object.keys(GOOGLE_FONTS).some((k) => k.toLowerCase() === lower)) {
    throw new Error(`字体族名称与内置字体重名：${normalized}`)
  }
  const matchedSystem = Object.values(SYSTEM_FONTS).find((entry) => entry.family.toLowerCase() === lower)
  if (matchedSystem && isSystemFontAvailable(matchedSystem)) {
    throw new Error(`字体族已由系统提供：${normalized}`)
  }
  const registry = await readUserFontRegistry()
  const duplicate = registry.fonts.find(
    (entry) => entry.family.toLowerCase() === lower && entry.id !== currentFontId
  )
  if (duplicate) throw new Error(`字体族名称已存在：${normalized}`)
}

async function copyFontAssetIdempotent(src: string, dst: string): Promise<void> {
  try {
    await fs.promises.copyFile(src, dst, fs.constants.COPYFILE_EXCL)
  } catch (err) {
    const code = (err as NodeJS.ErrnoException)?.code
    if (code === 'EEXIST') return
    if (code === 'EPERM' || code === 'EBUSY') {
      try {
        const [srcStat, dstStat] = await Promise.all([fs.promises.stat(src), fs.promises.stat(dst)])
        if (dstStat.isFile() && dstStat.size === srcStat.size) return
      } catch {
        // Fall through to rethrow original error
      }
    }
    throw err
  }
}

export async function ensureUserFontsForProject(
  fontFamilies: string[],
  projectDir: string
): Promise<void> {
  const uniqueFamilies = Array.from(new Set(fontFamilies.map(normalizeFamily).filter(Boolean)))
  if (uniqueFamilies.length === 0) return
  const registry = await readUserFontRegistry()
  const userFonts = uniqueFamilies
    .map((family) => registry.fonts.find((entry) => entry.family === family))
    .filter((entry): entry is FontRegistryEntry => Boolean(entry))
  if (userFonts.length === 0) return

  for (const entry of userFonts) {
    if (!isSafeSinglePathSegment(entry.id)) continue
    const sourceDir = path.join(getUserFontFilesRoot(), entry.id)
    const targetDir = path.join(projectDir, 'assets', 'fonts', 'user-fonts', entry.id)
    await fs.promises.mkdir(targetDir, { recursive: true })
    for (const file of entry.files) {
      if (!isSafeSinglePathSegment(file.file)) continue
      const sourcePath = path.join(sourceDir, file.file)
      const targetPath = path.join(targetDir, file.file)
      await copyFontAssetIdempotent(sourcePath, targetPath)
    }
  }
}

/**
 * Copy bundled Google Fonts woff2 files into the project assets directory.
 * Returns the list of relative woff2 file paths copied.
 */
async function ensureGoogleFontsForProject(
  fontFamilies: string[],
  projectDir: string
): Promise<void> {
  const uniqueFamilies = Array.from(new Set(fontFamilies.map(normalizeFamily).filter(Boolean)))
  if (uniqueFamilies.length === 0) return

  const bundledRoot = getBundledFontsRoot()
  for (const family of uniqueFamilies) {
    const google = GOOGLE_FONTS[family]
    if (!google) continue
    const sourceDir = path.join(bundledRoot, familyDirName(family))
    const targetDir = path.join(projectDir, 'assets', 'fonts', 'google-fonts', familyDirName(family))
    // Read woff2 files from bundled resources
    let woff2Files: string[]
    try {
      woff2Files = (await fs.promises.readdir(sourceDir)).filter((f) => f.endsWith('.woff2'))
    } catch {
      throw new Error(`内置字体文件缺失：${family}（期望目录：${sourceDir}）`)
    }
    if (woff2Files.length === 0) {
      throw new Error(`内置字体目录为空：${family}`)
    }
    await fs.promises.mkdir(targetDir, { recursive: true })
    for (const file of woff2Files) {
      const src = path.join(sourceDir, file)
      const dst = path.join(targetDir, file)
      await copyFontAssetIdempotent(src, dst)
    }
  }
}

/**
 * Build @font-face CSS text from a bundled Google Font's faces.css,
 * rewriting ./ paths to the project-relative assets path.
 */
async function buildGoogleFontFaceTags(family: string, _projectDir: string): Promise<string[]> {
  const bundledRoot = getBundledFontsRoot()
  const sourceDir = path.join(bundledRoot, familyDirName(family))
  const facesCssPath = path.join(sourceDir, 'faces.css')
  const cssRaw = await fs.promises.readFile(facesCssPath, 'utf-8')
  const relPrefix = `./assets/fonts/google-fonts/${familyDirName(family)}/`

  // Parse each @font-face block, rewrite url("./...") to project-relative path
  const blocks = cssRaw.split(/@font-face\s*\{/).slice(1)
  return blocks.map((block) => {
    const body = block.slice(0, block.indexOf('}')).trim()
    // Replace url("./...") with the project-relative path
    const rewritten = body.replace(
      /url\(\s*"\.\/([^"]+)"\s*\)/g,
      (_, fileName) => `url("${relPrefix}${fileName}")`
    )
    return `<style data-ppt-fonts="google">@font-face{${rewritten}}</style>`
  })
}

export async function resolveProjectFontResources(
  fontFamilies: string[],
  projectDir: string
): Promise<ProjectFontResources> {
  const families = Array.from(new Set(fontFamilies.map(normalizeFamily).filter(Boolean)))
  const userRegistry = await readUserFontRegistry()
  const css: string[] = []
  const assets: ProjectFontResource[] = []

  for (const family of families) {
    await assertFontFamilyAvailable(family, '母版字体')
    const google = GOOGLE_FONTS[family]
    if (google) {
      const sourceDir = path.join(getBundledFontsRoot(), familyDirName(family))
      const targetDir = path.join(
        projectDir,
        'assets',
        'fonts',
        'google-fonts',
        familyDirName(family)
      )
      const files = (await fs.promises.readdir(sourceDir)).filter((file) => file.endsWith('.woff2'))
      if (files.length === 0) throw new Error(`内置字体目录为空：${family}`)
      assets.push(
        ...files.map((file) => ({ sourcePath: path.join(sourceDir, file), targetPath: path.join(targetDir, file) }))
      )
      const facesCssPath = path.join(sourceDir, 'faces.css')
      const facesCss = await fs.promises.readFile(facesCssPath, 'utf-8')
      css.push(
        ...facesCss
          .split(/@font-face\s*\{/)
          .slice(1)
          .map((block) => {
            const body = block.slice(0, block.indexOf('}')).trim()
            const relPrefix = `./assets/fonts/google-fonts/${familyDirName(family)}/`
            const rewritten = body.replace(
              /url\(\s*"\.\/([^"]+)"\s*\)/g,
              (_, fileName) => `url("${relPrefix}${fileName}")`
            )
            return `@font-face{${rewritten}}`
          })
      )
      continue
    }

    const uploaded = userRegistry.fonts.find((entry) => entry.family === family)
    if (uploaded) {
      for (const file of uploaded.files) {
        assets.push({
          sourcePath: path.join(getUserFontFilesRoot(), uploaded.id, file.file),
          targetPath: path.join(projectDir, 'assets', 'fonts', 'user-fonts', uploaded.id, file.file)
        })
        const rangeCss = file.unicodeRange ? `;unicode-range:${file.unicodeRange}` : ''
        css.push(
          `@font-face{font-family:"${cssEscapeString(uploaded.family)}";src:url("./assets/fonts/user-fonts/${uploaded.id}/${cssEscapeString(file.file)}") format("${normalizeFontFileFormat(file.format, file.file)}");font-weight:${file.weight};font-style:${file.style};font-display:swap${rangeCss}}`
        )
      }
      continue
    }
    const system = SYSTEM_FONTS[family]
    if (system && isSystemFontAvailable(system)) continue
    throw new Error(`字体不在可用字体列表中：${family}`)
  }

  return { css: css.join('\n'), assets }
}

export async function copyProjectFontResources(resources: ProjectFontResources): Promise<void> {
  for (const asset of resources.assets) {
    await fs.promises.mkdir(path.dirname(asset.targetPath), { recursive: true })
    await fs.promises.copyFile(asset.sourcePath, asset.targetPath)
  }
}

/**
 * Build system-owned font loading tags and CSS variables from design contract font names.
 * Throws for unknown fonts; the new font design intentionally does not silently fall back.
 */
export async function buildFontHeadTags(args: {
  titleFont: string
  subtitleFont?: string
  bodyFont: string
  projectDir: string
}): Promise<string> {
  const titleFont = normalizeFamily(args.titleFont)
  const subtitleFont = normalizeFamily(args.subtitleFont || args.bodyFont)
  const bodyFont = normalizeFamily(args.bodyFont)
  await assertFontFamilyAvailable(titleFont, 'titleFont')
  await assertFontFamilyAvailable(subtitleFont, 'subtitleFont')
  await assertFontFamilyAvailable(bodyFont, 'bodyFont')

  // Copy font files to project assets
  await ensureGoogleFontsForProject([titleFont, subtitleFont, bodyFont], args.projectDir)
  await ensureUserFontsForProject([titleFont, subtitleFont, bodyFont], args.projectDir)

  const userRegistry = await readUserFontRegistry()
  const families = Array.from(new Set([titleFont, subtitleFont, bodyFont]))
  const tags: string[] = []

  for (const family of families) {
    const google = GOOGLE_FONTS[family]
    if (google) {
      const faceTags = await buildGoogleFontFaceTags(family, args.projectDir)
      tags.push(...faceTags)
      continue
    }
    const uploaded = userRegistry.fonts.find((entry) => entry.family === family)
    if (uploaded) {
      for (const file of uploaded.files) {
        const fontUrl = `./assets/fonts/user-fonts/${uploaded.id}/${file.file}`
        const rangeCss = file.unicodeRange ? `;unicode-range:${file.unicodeRange}` : ''
        tags.push(
          `<style data-ppt-fonts="user">@font-face{font-family:"${cssEscapeString(uploaded.family)}";src:url("${cssEscapeString(fontUrl)}") format("${normalizeFontFileFormat(file.format, file.file)}");font-weight:${file.weight};font-style:${file.style};font-display:swap${rangeCss}}</style>`
        )
      }
      continue
    }
    const system = SYSTEM_FONTS[family]
    if (system && isSystemFontAvailable(system)) continue
    throw new Error(`字体不在可用字体列表中：${family}`)
  }

  tags.push(
    `<style data-ppt-fonts="1">:root{--ppt-title-font:"${cssEscapeString(titleFont)}";--ppt-subtitle-font:"${cssEscapeString(subtitleFont)}";--ppt-body-font:"${cssEscapeString(bodyFont)}"}</style>`
  )
  return tags.join('\n    ')
}

/**
 * JSON-safe array of available fonts for design contract prompt.
 */
export async function buildAvailableFontsForPrompt(): Promise<AvailableFont[]> {
  const fonts = await getAvailableFonts()
  return fonts.map(({ id, family, source, category, role, scripts }) => ({
    id,
    family,
    source,
    category,
    role,
    scripts
  }))
}

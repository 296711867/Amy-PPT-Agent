import { rpcBus as ipcMain } from '@server/rpc-bus'
import fs from 'fs'
import os from 'os'
import path from 'path'
import { nanoid } from 'nanoid'
import { getBindHost } from '@server/env'
import { localAssetUrl } from '@shared/local-asset'
import { isPathInsideDir } from '@shared/path-safety'
import { isPathUnderAllowedRoots } from '@server/files/mounts'
import {
  AVAILABLE_GOOGLE_FONTS,
  AVAILABLE_SYSTEM_FONTS,
  getAvailableSystemFonts,
  assertFontFamilyNameAvailableForUpload,
  assertValidFontFamilyName,
  cssEscapeString,
  getBundledFontsRoot,
  getUserFontFilesRoot,
  getUserFontsRoot,
  isSystemFontAvailable,
  mutateUserFontRegistry,
  readUserFontRegistry,
  normalizeFontFileFormat,
  type FontRole,
  type FontScript,
  type FontRegistryEntry
} from './font-registry'
import { deleteFontScheme, listFontSchemes, saveFontScheme } from './font-scheme-store'
import {
  convertAndOptimizeFontFile,
  detectFontConverterCapabilities,
  resolveVerifiedSystemFontPath,
  scanLocalSystemFonts,
  type FontOptimizationMode
} from './font-converter'

const MAX_FONT_FILE_SIZE_BYTES = 30 * 1024 * 1024
const MAX_UPLOAD_FILES_PER_REQUEST = 16
const SUPPORTED_FONT_EXTENSIONS = new Set(['.woff2', '.ttf', '.otf'])

const nowSeconds = (): number => Math.floor(Date.now() / 1000)

const sanitizeFileName = (value: string): string => {
  const base = path.basename(value).trim() || 'font.woff2'
  const extension = path.extname(base).toLowerCase()
  const stem = path.basename(base, extension).replace(/[^\p{L}\p{N}_.-]+/gu, '-').replace(/-+/g, '-')
  return `${stem || 'font'}${extension}`
}

const normalizeRoles = (value: unknown): FontRole[] => {
  const items = Array.isArray(value) ? value : []
  const roles = items.filter(
    (item): item is FontRole => item === 'title' || item === 'subtitle' || item === 'body'
  )
  return roles.length > 0 ? Array.from(new Set(roles)) : ['title', 'subtitle', 'body']
}

const normalizeScripts = (value: unknown): FontScript[] => {
  const items = Array.isArray(value) ? value : []
  const scripts = items.filter((item): item is FontScript => item === 'latin' || item === 'cjk')
  return Array.from(new Set(scripts))
}

const normalizeOptimizeMode = (value: unknown): FontOptimizationMode =>
  value === 'raw' || value === 'woff2' || value === 'unicode-split' || value === 'auto'
    ? value
    : 'auto'

const assertAllowedUploadSourcePath = async (rawPath: string): Promise<string> => {
  if (!rawPath || rawPath.includes('\0')) {
    throw new Error('非法的字体文件路径')
  }
  const resolved = path.resolve(rawPath)
  const lstat = await fs.promises.lstat(resolved)
  if (lstat.isSymbolicLink() || !lstat.isFile()) {
    throw new Error(`不是有效字体文件：${path.basename(resolved)}`)
  }
  const realPath = await fs.promises.realpath(resolved)
  const inAllowedRoots = isPathUnderAllowedRoots(realPath)
  const inTmp = isPathInsideDir(realPath, fs.realpathSync(os.tmpdir()))
  if (!inAllowedRoots && !inTmp) {
    throw new Error('仅允许处理通过上传入口提交的字体文件')
  }
  return realPath
}

const parseUploadPayload = (payload: unknown): {
  family: string
  category: string
  role: FontRole[]
  scripts: FontScript[]
  optimizeMode: FontOptimizationMode
  files: Array<{ path: string; weight: number; style: 'normal' | 'italic' }>
} => {
  const record = payload && typeof payload === 'object' ? (payload as Record<string, unknown>) : {}
  const family = assertValidFontFamilyName(String(record.family || ''))
  const files = Array.isArray(record.files) ? record.files : []
  const parsedFiles = files
    .map((item): { path: string; weight: number; style: 'normal' | 'italic' } | null => {
      const fileRecord = item && typeof item === 'object' ? (item as Record<string, unknown>) : {}
      const filePath = typeof fileRecord.path === 'string' ? fileRecord.path.trim() : ''
      if (!filePath) return null
      const weight = Number(fileRecord.weight)
      return {
        path: filePath,
        weight: Number.isFinite(weight) ? Math.min(1000, Math.max(1, Math.floor(weight))) : 400,
        style: fileRecord.style === 'italic' ? 'italic' : 'normal'
      }
    })
    .filter((item): item is { path: string; weight: number; style: 'normal' | 'italic' } =>
      Boolean(item)
    )
  if (parsedFiles.length === 0) throw new Error('请至少选择一个字体文件')
  if (parsedFiles.length > MAX_UPLOAD_FILES_PER_REQUEST) {
    throw new Error(`单次最多上传 ${MAX_UPLOAD_FILES_PER_REQUEST} 个字体文件`)
  }
  const scripts = normalizeScripts(record.scripts)
  if (scripts.length === 0) throw new Error('请选择适用文字')
  return {
    family,
    category: String(record.category || 'brand').trim() || 'brand',
    role: normalizeRoles(record.role),
    scripts,
    optimizeMode: normalizeOptimizeMode(record.optimizeMode),
    files: parsedFiles
  }
}

const isLoopbackHost = (host: string): boolean => {
  const normalized = host.trim().toLowerCase()
  return (
    normalized === '127.0.0.1' ||
    normalized === 'localhost' ||
    normalized === '::1' ||
    normalized === '::ffff:127.0.0.1'
  )
}

const isSystemFontScanDisabled = (): boolean => {
  if (
    process.env.AMY_PPT_DISABLE_SYSTEM_FONT_SCAN === '1' ||
    process.env.AMY_PPT_DISABLE_SYSTEM_FONT_SCAN === 'true'
  ) {
    return true
  }
  const allowRemote =
    process.env.AMY_PPT_ALLOW_REMOTE_SYSTEM_FONT_SCAN === '1' ||
    process.env.AMY_PPT_ALLOW_REMOTE_SYSTEM_FONT_SCAN === 'true'
  return !allowRemote && !isLoopbackHost(getBindHost())
}

const pickAvailableImportFamily = async (preferred: string): Promise<string> => {
  const base = preferred.replace(/\s+/g, ' ').trim() || 'Local Font'
  const registry = await readUserFontRegistry()
  const existingUser = new Set(registry.fonts.map((entry) => entry.family.toLowerCase()))
  const isTaken = (name: string): boolean => {
    if (AVAILABLE_GOOGLE_FONTS[name]) return true
    if (AVAILABLE_SYSTEM_FONTS[name] && isSystemFontAvailable(AVAILABLE_SYSTEM_FONTS[name])) return true
    return existingUser.has(name.toLowerCase())
  }
  if (!isTaken(base)) return base
  const webCandidate = `${base} Web`
  if (!isTaken(webCandidate)) return webCandidate
  for (let i = 2; i <= 99; i += 1) {
    const numbered = `${base} Web ${i}`
    if (!isTaken(numbered)) return numbered
  }
  return `${base} ${nanoid(4)}`
}

export function registerFontHandlers(): void {
  ipcMain.handle('fonts:list', async () => {
    const registry = await readUserFontRegistry()
    return {
      googleFonts: Object.values(AVAILABLE_GOOGLE_FONTS).map((font) => ({
        id: font.id,
        family: font.family,
        source: 'google',
        category: font.category,
        role: font.role,
        scripts: font.scripts
      })),
      systemFonts: getAvailableSystemFonts().map((font) => ({
        id: font.id,
        family: font.family,
        source: 'system',
        category: font.category,
        role: font.role,
        scripts: font.scripts
      })),
      userFonts: registry.fonts
    }
  })

  ipcMain.handle('fonts:converterInfo', async () => detectFontConverterCapabilities())

  ipcMain.handle('fonts:scanSystem', async (_event, payload?: { query?: string; onlyCjkOrOpenSource?: boolean }) => {
    if (isSystemFontScanDisabled()) {
      return {
        disabled: true,
        items: [],
        capabilities: await detectFontConverterCapabilities()
      }
    }
    const registry = await readUserFontRegistry()
    const existing = new Set(registry.fonts.map((entry) => entry.family.toLowerCase()))
    const [items, capabilities] = await Promise.all([
      scanLocalSystemFonts({
        existingUserFamilies: existing,
        query: typeof payload?.query === 'string' ? payload.query : undefined,
        onlyCjkOrOpenSource: Boolean(payload?.onlyCjkOrOpenSource)
      }),
      detectFontConverterCapabilities()
    ])
    return { disabled: false, items, capabilities }
  })

  ipcMain.handle('fonts:importSystemFont', async (_event, payload: unknown) => {
    if (isSystemFontScanDisabled()) {
      throw new Error('当前环境已禁用本机系统字体扫描导入')
    }
    const record = payload && typeof payload === 'object' ? (payload as Record<string, unknown>) : {}
    const systemFontId = typeof record.systemFontId === 'string' ? record.systemFontId.trim() : ''
    if (!systemFontId) throw new Error('缺少系统字体标识')

    const verified = await resolveVerifiedSystemFontPath(systemFontId)
    if (!verified) {
      throw new Error('未找到对应的本机可导入字体，请刷新扫描列表后重试')
    }

    const customFamily =
      typeof record.family === 'string' && record.family.trim()
        ? assertValidFontFamilyName(record.family)
        : await pickAvailableImportFamily(verified.family)
    await assertFontFamilyNameAvailableForUpload(customFamily)

    const optimizeMode = normalizeOptimizeMode(record.optimizeMode || verified.recommendedMode)
    const fontId = `font_${nanoid(10)}`
    const targetDir = path.join(getUserFontFilesRoot(), fontId)
    await fs.promises.mkdir(targetDir, { recursive: true })

    try {
      const converted = await convertAndOptimizeFontFile({
        inputPath: verified.realPath,
        outputDir: targetDir,
        baseFileName: sanitizeFileName(verified.fileName),
        weight: verified.weight,
        style: verified.style,
        mode: optimizeMode
      })

      const now = nowSeconds()
      const noticeParts = [converted.notice, verified.licenseHint].filter(Boolean)
      const font = await mutateUserFontRegistry(async (registry) => {
        const finalFamily =
          typeof record.family === 'string' && record.family.trim()
            ? assertValidFontFamilyName(record.family)
            : await pickAvailableImportFamily(verified.family)
        const duplicate = registry.fonts.find(
          (entry) => entry.family.toLowerCase() === finalFamily.toLowerCase()
        )
        if (duplicate) throw new Error(`字体族名称已存在：${finalFamily}`)
        const resolvedScripts = record.scripts ? normalizeScripts(record.scripts) : verified.scripts
        const entry: FontRegistryEntry = {
          id: fontId,
          family: finalFamily,
          source: 'uploaded',
          category:
            typeof record.category === 'string' && record.category.trim()
              ? record.category.trim()
              : verified.category,
          role: record.role ? normalizeRoles(record.role) : verified.role,
          scripts: resolvedScripts.length > 0 ? resolvedScripts : verified.scripts,
          createdAt: now,
          updatedAt: now,
          files: converted.files,
          strategy: converted.strategy,
          sourceSha256: converted.sourceSha256,
          originalTotalSize: converted.originalSize,
          optimizedTotalSize: converted.optimizedSize,
          chunkCount: converted.chunkCount,
          avgChunkSize: converted.avgChunkSize,
          notice: noticeParts.join('；') || undefined
        }
        return { next: { version: 1, fonts: [...registry.fonts, entry] }, result: entry }
      })
      return {
        success: true,
        font,
        optimization: {
          strategy: converted.strategy,
          originalTotalSize: converted.originalSize,
          optimizedTotalSize: converted.optimizedSize,
          savingsPercent: converted.savingsPercent,
          chunkCount: converted.chunkCount,
          avgChunkSize: converted.avgChunkSize,
          notice: font.notice
        }
      }
    } catch (error) {
      await fs.promises.rm(targetDir, { recursive: true, force: true }).catch(() => undefined)
      throw error
    }
  })

  ipcMain.handle('fonts:upload', async (_event, payload: unknown) => {
    const parsed = parseUploadPayload(payload)
    await assertFontFamilyNameAvailableForUpload(parsed.family)
    const fontId = `font_${nanoid(10)}`
    const targetDir = path.join(getUserFontFilesRoot(), fontId)
    await fs.promises.mkdir(targetDir, { recursive: true })

    const producedFiles: FontRegistryEntry['files'] = []
    let originalTotalSize = 0
    let optimizedTotalSize = 0
    let effectiveStrategy: FontRegistryEntry['strategy'] = 'raw'
    let firstSourceSha256: string | undefined
    const notices: string[] = []

    try {
      for (let idx = 0; idx < parsed.files.length; idx += 1) {
        const file = parsed.files[idx]
        const sourcePath = await assertAllowedUploadSourcePath(file.path)
        const stat = await fs.promises.stat(sourcePath)
        if (!stat.isFile()) throw new Error(`不是有效字体文件：${path.basename(sourcePath)}`)
        if (stat.size > MAX_FONT_FILE_SIZE_BYTES) {
          throw new Error(`字体文件过大：${path.basename(sourcePath)}，单文件上限 30MB`)
        }
        const ext = path.extname(sourcePath).toLowerCase()
        if (!SUPPORTED_FONT_EXTENSIONS.has(ext)) {
          if (ext === '.ttc') {
            throw new Error('暂不支持直接上传 TTC 字体集合；可使用已安装的系统字体，或拆分为 TTF/OTF 后上传')
          }
          throw new Error(`暂不支持的字体格式：${ext || 'unknown'}，支持 .woff2、.ttf、.otf`)
        }
        // Put weight/style/idx BEFORE stem so truncation never collides multi-weight uploads
        const strippedStem = path
          .basename(sourcePath, ext)
          .replace(/^\d{10,15}-[a-zA-Z0-9_-]{6,16}-/, '')
          .slice(0, 28)
        const safeName = sanitizeFileName(
          parsed.files.length > 1
            ? `w${file.weight}-${file.style === 'italic' ? 'i' : 'n'}-${idx}-${strippedStem || 'font'}${ext}`
            : `${strippedStem || 'font'}${ext}`
        )
        const converted = await convertAndOptimizeFontFile({
          inputPath: sourcePath,
          outputDir: targetDir,
          baseFileName: safeName,
          weight: file.weight,
          style: file.style,
          mode: parsed.optimizeMode
        })
        originalTotalSize += converted.originalSize
        optimizedTotalSize += converted.optimizedSize
        if (!firstSourceSha256) firstSourceSha256 = converted.sourceSha256
        if (converted.strategy === 'unicode-split') {
          effectiveStrategy = 'unicode-split'
        } else if (converted.strategy === 'woff2' && effectiveStrategy !== 'unicode-split') {
          effectiveStrategy = 'woff2'
        }
        if (converted.notice) notices.push(converted.notice)
        producedFiles.push(...converted.files)
      }

      const savingsPercent =
        originalTotalSize > 0
          ? Math.max(
              0,
              Math.min(99, Math.round(((originalTotalSize - optimizedTotalSize) / originalTotalSize) * 100))
            )
          : 0
      const avgChunkSize =
        producedFiles.length > 0 ? Math.round(optimizedTotalSize / producedFiles.length) : optimizedTotalSize
      const now = nowSeconds()
      const font = await mutateUserFontRegistry(async (registry) => {
        if (
          registry.fonts.some(
            (entry) => entry.family.toLowerCase() === parsed.family.toLowerCase()
          )
        ) {
          throw new Error(`字体族名称已存在：${parsed.family}`)
        }
        const entry: FontRegistryEntry = {
          id: fontId,
          family: parsed.family,
          source: 'uploaded',
          category: parsed.category,
          role: parsed.role,
          scripts: parsed.scripts,
          createdAt: now,
          updatedAt: now,
          files: producedFiles,
          strategy: effectiveStrategy,
          sourceSha256: firstSourceSha256,
          originalTotalSize,
          optimizedTotalSize,
          chunkCount: producedFiles.length,
          avgChunkSize,
          notice: notices.length > 0 ? Array.from(new Set(notices)).join('；') : undefined
        }
        return { next: { version: 1, fonts: [...registry.fonts, entry] }, result: entry }
      })
      return {
        success: true,
        font,
        optimization: {
          strategy: effectiveStrategy,
          originalTotalSize,
          optimizedTotalSize,
          savingsPercent,
          chunkCount: producedFiles.length,
          avgChunkSize,
          notice: font.notice
        }
      }
    } catch (error) {
      await fs.promises.rm(targetDir, { recursive: true, force: true }).catch(() => undefined)
      throw error
    }
  })

  ipcMain.handle('fonts:update', async (_event, payload: unknown) => {
    const record = payload && typeof payload === 'object' ? (payload as Record<string, unknown>) : {}
    const fontId = typeof record.id === 'string' ? record.id.trim() : ''
    if (!fontId) throw new Error('fontId 不能为空')
    const updated = await mutateUserFontRegistry(async (registry) => {
      const index = registry.fonts.findIndex((font) => font.id === fontId)
      if (index < 0) throw new Error('字体不存在')
      const current = registry.fonts[index]
      const family =
        typeof record.family === 'string' && record.family.trim()
          ? assertValidFontFamilyName(record.family)
          : current.family
      await assertFontFamilyNameAvailableForUpload(family, fontId)
      const nextScripts =
        record.scripts === undefined ? current.scripts : normalizeScripts(record.scripts)
      if (nextScripts.length === 0) throw new Error('请选择适用文字')
      const nextEntry: FontRegistryEntry = {
        ...current,
        family,
        category:
          typeof record.category === 'string' && record.category.trim()
            ? record.category.trim()
            : current.category,
        role: record.role === undefined ? current.role : normalizeRoles(record.role),
        scripts: nextScripts,
        updatedAt: nowSeconds()
      }
      const nextFonts = [...registry.fonts]
      nextFonts[index] = nextEntry
      return { next: { version: 1, fonts: nextFonts }, result: nextEntry }
    })
    return { success: true, font: updated }
  })

  ipcMain.handle('fonts:delete', async (_event, fontId: unknown) => {
    const id = typeof fontId === 'string' ? fontId.trim() : ''
    if (!id || !/^[a-zA-Z0-9_-]{3,80}$/.test(id)) throw new Error('非法的 fontId')
    await mutateUserFontRegistry((registry) => {
      const nextFonts = registry.fonts.filter((font) => font.id !== id)
      if (nextFonts.length === registry.fonts.length) throw new Error('字体不存在')
      return { next: { version: 1, fonts: nextFonts }, result: true }
    })
    const filesRoot = getUserFontFilesRoot()
    const targetDir = path.resolve(filesRoot, id)
    if (isPathInsideDir(targetDir, path.resolve(filesRoot))) {
      await fs.promises.rm(targetDir, { recursive: true, force: true })
    }
    return { success: true }
  })

  ipcMain.handle('fonts:revealFolder', async () => {
    const dir = getUserFontsRoot()
    await fs.promises.mkdir(dir, { recursive: true })
    return { success: true, path: dir }
  })

  ipcMain.handle('fonts:chooseFiles', async (_event, payload?: { filePaths?: string[] }) => {
    const filePaths = Array.isArray(payload?.filePaths)
      ? payload.filePaths.filter((p): p is string => typeof p === 'string' && p.trim().length > 0)
      : []
    return { canceled: filePaths.length === 0, filePaths }
  })

  ipcMain.handle('fonts:previewCss', async () => {
    const cssBlocks: string[] = []
    const dirName = (family: string) => family.replace(/ /g, '_')

    // Google fonts: read faces.css, rewrite url("./...") to local-asset://
    const bundledRoot = getBundledFontsRoot()
    for (const font of Object.values(AVAILABLE_GOOGLE_FONTS)) {
      const facesCssPath = path.join(bundledRoot, dirName(font.family), 'faces.css')
      try {
        const raw = await fs.promises.readFile(facesCssPath, 'utf-8')
        const fontDir = path.join(bundledRoot, dirName(font.family))
        const rewritten = raw.replace(
          /url\(\s*"\.\/([^"]+)"\s*\)/g,
          (_, fileName) => `url("${localAssetUrl(path.join(fontDir, fileName))}")`
        )
        cssBlocks.push(rewritten)
      } catch {
        // Skip fonts whose files aren't available yet
      }
    }

    // User-uploaded fonts (including unicode-range sliced chunks): emit @font-face with local-asset:// URLs
    const registry = await readUserFontRegistry()
    for (const entry of registry.fonts) {
      const fontDir = path.join(getUserFontFilesRoot(), entry.id)
      for (const file of entry.files) {
        const fileUrl = localAssetUrl(path.join(fontDir, file.file))
        const rangeCss = file.unicodeRange ? `;unicode-range:${file.unicodeRange}` : ''
        cssBlocks.push(
          `@font-face{font-family:"${cssEscapeString(entry.family)}";src:url("${cssEscapeString(fileUrl)}") format("${normalizeFontFileFormat(file.format, file.file)}");font-weight:${file.weight};font-style:${file.style};font-display:swap${rangeCss}}`
        )
      }
    }

    return cssBlocks.join('\n')
  })

  ipcMain.handle('fonts:listSchemes', async () => ({ items: await listFontSchemes() }))

  ipcMain.handle('fonts:saveScheme', async (_event, payload: unknown) => ({
    success: true,
    scheme: await saveFontScheme(payload)
  }))

  ipcMain.handle('fonts:deleteScheme', async (_event, schemeId: unknown) => {
    const id = typeof schemeId === 'string' ? schemeId.trim() : ''
    if (!id) throw new Error('字体组合 ID 不能为空')
    await deleteFontScheme(id)
    return { success: true }
  })
}

import fs from 'fs'
import path from 'path'
import { getWebExportsRoot } from '@server/env'
import { registerDownloadToken } from '@server/files/mounts'
import log from '@server/logger'
import { rpcBus as ipcMain } from '@server/rpc-bus'
import { customAlphabet } from 'nanoid'
import {
  listStyleCatalog,
  getStyleDetail,
  createStyleSkill,
  updateStyleSkill,
  hasStyleSkill,
  deleteStyleSkill,
  exportStylePackageZip,
  importStylePackageDirectory,
  importStylePackageZip
} from './catalog'
import type { IpcContext } from '../ipc/context'
import { resolveGlobalModelTimeouts, resolveModelConfigForTask } from '../config/model-config-utils'
import { parseStyleFile } from './import/file'
import { parseStyleImage } from './import/image'
import { parseStylePptx } from './import/pptx'
import { isSupportedImageMimeType, normalizeImageMimeType } from '@shared/image-mime'
import { getInstalledStylesPath, waitForStylesReady } from './style-runtime'
import {
  enqueueHtmlThumbnail,
  getFreshHtmlThumbnailPath,
  getFreshHtmlThumbnailPaths
} from '../io/thumbnails/html-thumbnail-service'
import { recommendStylesForTopic } from './recommendation'
import { getRecommendedFontSchemeIdForStyle } from '@shared/font-schemes'

const nanoidLower = customAlphabet('abcdefghijklmnopqrstuvwxyz0123456789', 12)
const MAX_STYLE_IMAGE_SIZE_BYTES = 5 * 1024 * 1024

function resolvePreviewPath(row: {
  id: string
  style: string
  source: string
  packageDir?: string | null
}): string | null {
  const installedRoot = getInstalledStylesPath()
  if (!installedRoot) return null
  const dir = row.packageDir
    ? path.join(installedRoot, row.packageDir)
    : row.source === 'builtin'
      ? path.join(installedRoot, 'system', row.style)
      : path.join(installedRoot, 'user', row.id)
  const htmlPath = path.join(dir, 'preview.html')
  return fs.existsSync(htmlPath) ? htmlPath : null
}

type StyleBasePayload = {
  label: string
  description: string
  category: string
  aliases: string[]
  prompt: string
  styleCase: string
}

type StylePayload = StyleBasePayload & {
  id: string
}

function parseAliases(value: string): string[] {
  try {
    const parsed = JSON.parse(value || '[]')
    return Array.isArray(parsed) ? parsed.map((item) => String(item)) : []
  } catch {
    return []
  }
}

export function registerStyleHandlers(ctx: IpcContext): void {
  const { db } = ctx
  const completeStylePackageImport = async (result: {
    id: string
    source: 'custom' | 'override'
  }): Promise<{ success: true; cancelled: false; id: string; source: 'custom' | 'override' }> => {
    const importedStyle = await db.getStyleRow(result.id)
    const previewPath = importedStyle ? resolvePreviewPath(importedStyle) : null
    if (previewPath) {
      await enqueueHtmlThumbnail(
        { resourceType: 'style', resourceId: result.id, sourcePath: previewPath },
        { force: true }
      )
    }
    return { success: true, cancelled: false, ...result }
  }

  ipcMain.handle('styles:get', async () => {
    await waitForStylesReady()
    log.info('[styles:get] requested')
    const styles = listStyleCatalog()
    const categories: Record<
      string,
      Array<{
        id: string
        label: string
        description: string
        source?: 'builtin' | 'custom' | 'override'
        editable?: boolean
        styleCase?: string
      }>
    > = {}
    for (const style of styles) {
      const category = style.category
      if (!categories[category]) categories[category] = []
      categories[category].push({
        id: style.id,
        label: style.label,
        description: style.description,
        source: style.source,
        editable: style.editable,
        styleCase: style.styleCase
      })
    }
    const defaultStyle =
      styles.find((item) => item.styleKey === 'minimal-white')?.id ?? styles[0]?.id ?? ''
    return { categories, defaultStyle }
  })

  ipcMain.handle('styles:getDetail', async (_event, styleId: string) => {
    await waitForStylesReady()
    return getStyleDetail(styleId)
  })

  ipcMain.handle('styles:list', async (_event, payload?: { sessionId?: string }) => {
    await waitForStylesReady()
    const sessionId = typeof payload?.sessionId === 'string' ? payload.sessionId.trim() : ''
    // Use hydrated in-memory style cache when available to avoid reading 84 full SKILL.md blobs from SQLite
    const cachedRows =
      typeof db.listStyleRowsSync === 'function' ? db.listStyleRowsSync() : []
    const allRows = cachedRows.length > 0 ? cachedRows : await db.listStyleRows()
    const rows = allRows.filter((row) => row.active !== false)
    rows.sort(
      (a, b) => b.updatedAt - a.updatedAt || b.createdAt - a.createdAt || a.id.localeCompare(b.id)
    )
    const previewPathById = new Map<string, string | null>()
    const thumbnailRequests: Array<{
      resourceType: 'style'
      resourceId: string
      sourcePath: string
    }> = []
    for (const row of rows) {
      const previewPath = resolvePreviewPath(row)
      previewPathById.set(row.id, previewPath)
      if (previewPath) {
        thumbnailRequests.push({
          resourceType: 'style',
          resourceId: row.id,
          sourcePath: previewPath
        })
      }
    }
    // Single batched DB lookup instead of 84x N+1 queries
    const freshThumbnails = await getFreshHtmlThumbnailPaths(thumbnailRequests)

    const items = rows.map((row) => {
      const previewPath = previewPathById.get(row.id) ?? null
      return {
        id: row.id,
        styleKey: row.style,
        label: row.styleName,
        name: {
          zh: row.styleNameZh || row.styleName,
          en: row.styleNameEn || ''
        },
        description: row.description,
        aliases: parseAliases(row.aliases),
        category: row.category || (row.source === 'builtin' ? '内置' : '自定义'),
        source: row.source,
        editable: row.source !== 'builtin',
        version: row.version,
        styleCase: row.styleCase,
        recommendedFontSchemeId: getRecommendedFontSchemeIdForStyle(row.style),
        packageDir: row.packageDir || '',
        favoriteAt: row.favoriteAt ?? null,
        previewPath,
        thumbnailPath: previewPath ? (freshThumbnails.get(row.id) ?? null) : null,
        createdAt: row.createdAt,
        updatedAt: row.updatedAt
      }
    })

    if (sessionId) {
      const snapshot = await db.getSessionStyleSnapshot(sessionId)
      if (snapshot && !items.some((item) => item.id === snapshot.styleId)) {
        const previewPath = resolvePreviewPath({
          id: snapshot.styleId,
          style: snapshot.styleKey,
          source: snapshot.source,
          packageDir: snapshot.packageDir
        })
        items.unshift({
          id: snapshot.styleId,
          styleKey: snapshot.styleKey,
          label: snapshot.styleName,
          name: {
            zh: snapshot.styleNameZh || snapshot.styleName,
            en: snapshot.styleNameEn || ''
          },
          description: snapshot.description,
          aliases: parseAliases(snapshot.aliases),
          category: snapshot.category || (snapshot.source === 'builtin' ? '内置' : '自定义'),
          source: snapshot.source,
          editable: false,
          version: snapshot.version,
          styleCase: snapshot.styleCase,
          recommendedFontSchemeId: getRecommendedFontSchemeIdForStyle(snapshot.styleKey),
          packageDir: snapshot.packageDir || '',
          favoriteAt: null,
          previewPath,
          thumbnailPath: previewPath
            ? await getFreshHtmlThumbnailPath({
                resourceType: 'style',
                resourceId: snapshot.styleId,
                sourcePath: previewPath
              })
            : null,
          createdAt: snapshot.createdAt,
          updatedAt: snapshot.createdAt
        })
      }
    }
    return {
      items
    }
  })

  ipcMain.handle('styles:setFavorite', async (_event, payload) => {
    const record = payload && typeof payload === 'object' ? (payload as Record<string, unknown>) : {}
    const styleId = String(record.styleId || '').trim()
    if (!styleId) return { success: false, styleId: '', favoriteAt: null }
    const nextFavoriteAt = record.favorite ? Math.floor(Date.now() / 1000) : null
    try {
      const favoriteAt = await db.setStyleFavorite(styleId, nextFavoriteAt)
      return { success: true, styleId, favoriteAt }
    } catch {
      return { success: false, styleId, favoriteAt: null }
    }
  })

  const parseBasePayload = (payload: unknown): StyleBasePayload => {
    const record =
      payload && typeof payload === 'object' ? (payload as Record<string, unknown>) : {}
    const label = String(record.label || '').trim()
    const description = String(record.description || '').trim()
    const category = String(record.category || '').trim()
    const styleSkill = String(record.styleSkill || '').trim()
    const aliases = Array.isArray(record.aliases)
      ? record.aliases
          .map((alias: unknown) => String(alias || '').trim())
          .filter((alias: string) => alias.length > 0)
      : []
    if (!label) {
      throw new Error('保存风格失败：label 必填。')
    }
    if (!styleSkill) {
      throw new Error('保存风格失败：styleSkill 不能为空。')
    }
    return {
      label,
      description,
      category,
      aliases,
      prompt: styleSkill,
      styleCase: String(record.styleCase || '').trim()
    }
  }

  const parseCreatePayload = (payload: unknown): StyleBasePayload => {
    log.info('[styles:create] payload requested')
    return parseBasePayload(payload)
  }

  const parseUpdatePayload = (payload: unknown): StylePayload => {
    const record =
      payload && typeof payload === 'object' ? (payload as Record<string, unknown>) : {}
    const id = String(record.id || '').trim()
    if (!id) {
      throw new Error('保存风格失败：id 必填。')
    }
    log.info('[styles:update] payload requested', { styleId: id })
    return {
      ...parseBasePayload(payload),
      id
    }
  }

  ipcMain.handle('styles:parseFile', async (_event, payload) => {
    const filePath = typeof payload?.filePath === 'string' ? payload.filePath.trim() : ''
    if (!filePath) throw new Error('文件路径为空')
    const activeModel = await resolveModelConfigForTask(ctx, {
      modelConfigId: payload?.modelConfigId,
      purpose: 'styles:parseFile'
    })
    const modelTimeouts = await resolveGlobalModelTimeouts(ctx)
    const styleImportDir = path.join(await ctx.resolveStoragePath(), 'style-import')
    await fs.promises.mkdir(styleImportDir, { recursive: true })
    return await parseStyleFile({
      filePath,
      provider: activeModel.provider,
      apiKey: activeModel.apiKey,
      model: activeModel.model,
      baseUrl: activeModel.baseUrl,
      maxTokens: activeModel.maxTokens,
      modelRuntime: ctx.modelRuntime,
      modelTimeoutMs: modelTimeouts.document,
      workspaceDir: styleImportDir
    })
  })

  ipcMain.handle('styles:parsePptx', async (_event, payload) => {
    const filePath = typeof payload?.filePath === 'string' ? payload.filePath.trim() : ''
    if (!filePath) throw new Error('文件路径为空')
    const activeModel = await resolveModelConfigForTask(ctx, {
      modelConfigId: payload?.modelConfigId,
      purpose: 'styles:parsePptx'
    })
    const modelTimeouts = await resolveGlobalModelTimeouts(ctx)
    const tmpRootDir = path.join(await ctx.resolveStoragePath(), 'tmpStyle')
    await fs.promises.mkdir(tmpRootDir, { recursive: true })
    return await parseStylePptx({
      filePath,
      provider: activeModel.provider,
      apiKey: activeModel.apiKey,
      model: activeModel.model,
      baseUrl: activeModel.baseUrl,
      maxTokens: activeModel.maxTokens,
      modelRuntime: ctx.modelRuntime,
      modelTimeoutMs: modelTimeouts.document,
      tmpRootDir
    })
  })

  ipcMain.handle('styles:parseImage', async (_event, payload) => {
    const imageBase64 = typeof payload?.imageBase64 === 'string' ? payload.imageBase64.trim() : ''
    const rawMimeType = typeof payload?.mimeType === 'string' ? payload.mimeType : ''
    const mimeType = normalizeImageMimeType(rawMimeType)
    if (!imageBase64) throw new Error('图片数据为空')
    if (!isSupportedImageMimeType(rawMimeType)) {
      throw new Error(`不支持的图片格式：${mimeType || 'unknown'}`)
    }
    let imageBuffer: Buffer
    try {
      imageBuffer = Buffer.from(imageBase64, 'base64')
    } catch {
      throw new Error('图片数据格式无效')
    }
    if (!imageBuffer.length) {
      throw new Error('图片数据为空')
    }
    if (imageBuffer.length > MAX_STYLE_IMAGE_SIZE_BYTES) {
      throw new Error(
        `图片过大（${(imageBuffer.length / 1024 / 1024).toFixed(1)}MB），图片上限 5MB`
      )
    }

    const activeModel = await resolveModelConfigForTask(ctx, {
      modelConfigId: payload?.modelConfigId,
      purpose: 'styles:parseImage'
    })
    const modelTimeouts = await resolveGlobalModelTimeouts(ctx)
    return await parseStyleImage({
      imageBase64,
      mimeType,
      provider: activeModel.provider,
      apiKey: activeModel.apiKey,
      model: activeModel.model,
      baseUrl: activeModel.baseUrl,
      maxTokens: activeModel.maxTokens,
      modelRuntime: ctx.modelRuntime,
      modelTimeoutMs: modelTimeouts.document
    })
  })

  ipcMain.handle('styles:importPackageZip', async (_event, payload?: { filePath?: string }) => {
    const filePath = typeof payload?.filePath === 'string' ? payload.filePath.trim() : ''
    if (!filePath) {
      return { success: false, cancelled: true, id: '', source: 'custom' as const }
    }
    const result = await importStylePackageZip(filePath)
    return completeStylePackageImport(result)
  })

  ipcMain.handle('styles:importPackageDirectory', async (_event, payload?: { dirPath?: string }) => {
    const dirPath = typeof payload?.dirPath === 'string' ? payload.dirPath.trim() : ''
    if (!dirPath) {
      return { success: false, cancelled: true, id: '', source: 'custom' as const }
    }
    const result = await importStylePackageDirectory(dirPath)
    return completeStylePackageImport(result)
  })

  ipcMain.handle('styles:exportPackageZip', async (_event, payload) => {
    const styleId = typeof payload?.styleId === 'string' ? payload.styleId.trim() : ''
    if (!styleId) throw new Error('styleId 为空')
    const detail = getStyleDetail(styleId)
    const safeName = (detail.styleKey || detail.id).replace(/[^a-z0-9-]/gi, '-').toLowerCase()
    const fileName = `${safeName}.zip`
    const outputPath = path.join(getWebExportsRoot(), `${Date.now()}-${fileName}`)
    const result = await exportStylePackageZip(styleId, outputPath)
    const dl = registerDownloadToken(outputPath, fileName)
    return {
      success: true,
      canceled: false,
      cancelled: false,
      downloadUrl: dl.downloadUrl,
      fileName: dl.fileName,
      ...result
    }
  })

  ipcMain.handle('styles:create', async (_event, payload) => {
    const parsed = parseCreatePayload(payload)
    let id = `style-${nanoidLower()}`
    while (hasStyleSkill(id)) {
      id = `style-${nanoidLower()}`
    }
    const result = await createStyleSkill({
      ...parsed,
      id
    })
    return { success: true, ...result }
  })

  ipcMain.handle('styles:update', async (_event, payload) => {
    const parsed = parseUpdatePayload(payload)
    const result = await updateStyleSkill(parsed)
    return { success: true, ...result }
  })

  ipcMain.handle('styles:recommend', async (_event, payload) => {
    await waitForStylesReady()
    const topic = typeof payload?.topic === 'string' ? payload.topic.trim() : ''
    const context = typeof payload?.context === 'string' ? payload.context.trim() : undefined
    const rows = (await db.listStyleRows()).filter((row) => row.active !== false)
    const candidates = rows.map((row) => ({
      id: row.id,
      styleKey: row.style,
      label: row.styleNameZh || row.styleName,
      description: row.description || '',
      category: row.category || '',
      styleCase: row.styleCase || ''
    }))
    let modelConfig: Awaited<ReturnType<typeof resolveModelConfigForTask>> | null = null
    try {
      modelConfig = await resolveModelConfigForTask(ctx, {
        modelConfigId: payload?.modelConfigId,
        purpose: 'styles:recommend'
      })
    } catch {
      modelConfig = null
    }
    const recommendations = await recommendStylesForTopic({
      topic: topic || '通用演示文稿',
      context,
      candidates,
      provider: modelConfig?.provider,
      apiKey: modelConfig?.apiKey,
      model: modelConfig?.model,
      baseUrl: modelConfig?.baseUrl,
      maxTokens: modelConfig?.maxTokens,
      modelRuntime: ctx.modelRuntime
    })
    return { recommendations }
  })

  ipcMain.handle('styles:delete', async (_event, styleId: string) => {
    const id = String(styleId || '').trim()
    if (!id) return { success: false, deleted: false }
    const result = await deleteStyleSkill(id)
    return { success: result.deleted, deleted: result.deleted }
  })
}

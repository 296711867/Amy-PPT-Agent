import { rpcBus as ipcMain } from '@server/rpc-bus'
import log from '@server/logger'
import type { ImageModelProvider } from '@shared/image-generation'
import type { IpcContext } from '../ipc/context'
import { readAppLocale, uiText } from './locale-utils'
import {
  buildImageCredentialScope,
  mergeCredentialConfig,
  parseJsonRecord,
  redactCredentialJson,
  stringifyJsonRecord
} from './credential-redaction'
import {
  isBbtImageModelConfig,
  resolveImageModelRuntimeConfig
} from './image-model-runtime-config'

const VALID_IMAGE_PROVIDERS = [
  'jimeng',
  'jimeng4',
  'agnes',
  'siliconflow',
  'openaiCompatible',
  'gemini',
  'seedream'
] as const

const resolveProvider = (provider: unknown): ImageModelProvider => {
  if (VALID_IMAGE_PROVIDERS.includes(provider as ImageModelProvider)) {
    return provider as ImageModelProvider
  }
  throw new Error('Unsupported image provider')
}

const normalizeModelConfig = (value: unknown): string => {
  const text = typeof value === 'string' ? value.trim() : ''
  if (!text) return '{}'
  try {
    const parsed = JSON.parse(text)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return '{}'
    return text
  } catch {
    return '{}'
  }
}

export function registerImageModelHandlers(ctx: IpcContext): void {
  const { db, encryptApiKey, decryptApiKey } = ctx

  ipcMain.handle('imageModels:list', async () => {
    return (await db.listImageModelConfigs()).map((config) => ({
      id: config.id,
      name: config.name,
      provider: resolveProvider(config.provider),
      active: config.active === 1,
      modelConfig: redactCredentialJson(
        stringifyJsonRecord(
          resolveImageModelRuntimeConfig({ config, decryptConfig: decryptApiKey })
        )
      ),
      createdAt: config.createdAt,
      updatedAt: config.updatedAt
    }))
  })

  ipcMain.handle('imageModels:upsert', async (_event, payload) => {
    const locale = await readAppLocale(ctx)
    const record =
      payload && typeof payload === 'object' ? (payload as Record<string, unknown>) : {}
    const name = typeof record.name === 'string' ? record.name.trim() : ''
    const provider = resolveProvider(record.provider)
    const modelConfig = normalizeModelConfig(record.modelConfig)
    const id =
      typeof record.id === 'string' && record.id.trim().length > 0 ? record.id.trim() : undefined
    if (!name) throw new Error(uiText(locale, '请填写生图模型名称。', 'Enter image model name.'))
    if (modelConfig === '{}') {
      throw new Error(uiText(locale, '请填写生图模型配置。', 'Enter image model config.'))
    }
    let mergedModelConfig = parseJsonRecord(modelConfig)
    if (!mergedModelConfig) {
      throw new Error(uiText(locale, '请填写生图模型配置。', 'Enter image model config.'))
    }
    if (id) {
      const existing = (await db.listImageModelConfigs()).find((config) => config.id === id)
      if (existing && !isBbtImageModelConfig(existing)) {
        const existingModelConfig = parseJsonRecord(decryptApiKey(existing.modelConfig || '{}'))
        if (
          existingModelConfig &&
          buildImageCredentialScope(existing.provider, existingModelConfig) ===
            buildImageCredentialScope(provider, mergedModelConfig)
        ) {
          mergedModelConfig = mergeCredentialConfig(
            existingModelConfig,
            mergedModelConfig
          ) as Record<string, unknown>
        }
      }
    }
    const savedId = await db.upsertImageModelConfig({
      id,
      name,
      provider,
      modelConfig: encryptApiKey(stringifyJsonRecord(mergedModelConfig)),
      active: record.active === true
    })
    return { success: true, id: savedId }
  })

  ipcMain.handle('imageModels:setActive', async (_event, id) => {
    const locale = await readAppLocale(ctx)
    if (typeof id !== 'string' || id.trim().length === 0) {
      throw new Error(
        uiText(locale, '生图模型配置 ID 不能为空。', 'Image model config ID is required.')
      )
    }
    try {
      await db.setActiveImageModelConfig(id.trim())
    } catch (error) {
      if (error instanceof Error && error.message === 'Image model config does not exist') {
        throw new Error(
          uiText(locale, '生图模型配置不存在。', 'Image model config does not exist.')
        )
      }
      throw error
    }
    return { success: true }
  })

  ipcMain.handle('imageModels:delete', async (_event, id) => {
    const locale = await readAppLocale(ctx)
    if (typeof id !== 'string' || id.trim().length === 0) {
      throw new Error(
        uiText(locale, '生图模型配置 ID 不能为空。', 'Image model config ID is required.')
      )
    }
    try {
      await db.deleteImageModelConfig(id.trim())
    } catch (error) {
      if (error instanceof Error && error.message === 'Image model config does not exist') {
        throw new Error(
          uiText(locale, '生图模型配置不存在。', 'Image model config does not exist.')
        )
      }
      throw error
    }
    return { success: true }
  })

  ipcMain.handle('imageModels:verify', async (_event, payload) => {
    const locale = await readAppLocale(ctx)
    const record =
      payload && typeof payload === 'object' ? (payload as Record<string, unknown>) : {}
    const provider = resolveProvider(record.provider)
    const modelConfig = normalizeModelConfig(record.modelConfig)
    log.info('[imageModels:verify] received', { provider, hasConfig: modelConfig !== '{}' })
    if (modelConfig === '{}') {
      return {
        valid: false,
        message: uiText(locale, '请先填写生图模型配置。', 'Enter image model config first.')
      }
    }
    return {
      valid: true,
      message: uiText(
        locale,
        '基础配置已通过检查。生图接口会在首次生成时验证。',
        'Basic configuration looks valid. The image endpoint is verified on first generation.'
      )
    }
  })
}

/** 配置域 IPC：设置、模型/图像模型配置、字体注册表、图像生成。 */
import { getIpc, pickBrowserFiles, uploadBrowserFiles } from "./core"
import type {
  FontConverterCapabilities,
  FontListItem,
  FontOptimizationMode,
  FontOptimizationSummary,
  FontRegistryResponse,
  FontRole,
  FontScript,
  ModelConfig,
  ScannedSystemFont,
  UploadFontPayload,
  UploadPrerequisitesResult
} from "./types"
import type { ThinkingParameterMode } from "@shared/model-config.js"
import type { ModelUsagePeriod, ModelUsageStats } from "@shared/model-usage"
import type {
  ImageGeneratePayload,
  ImageGenerateResult,
  ImageGenerationHistoryRecord,
  ImageModelConfig,
  ImageModelProvider,
  ImagePromptGeneratePayload,
  ImagePromptGenerateResult
} from "@shared/image-generation.js"
export const settingsIpc = {
  getSettings: () => getIpc().invoke('settings:get') as Promise<Record<string, unknown>>,
  getModelUsage: (period: ModelUsagePeriod) =>
    getIpc().invoke('settings:getModelUsage', period) as Promise<ModelUsageStats>,
  listModelConfigs: () => getIpc().invoke('settings:listModelConfigs') as Promise<ModelConfig[]>,
  listImageModelConfigs: () => getIpc().invoke('imageModels:list') as Promise<ImageModelConfig[]>,
  validateUploadPrerequisites: () =>
    getIpc().invoke('settings:validateUploadPrerequisites') as Promise<UploadPrerequisitesResult>,
  listFonts: () => getIpc().invoke('fonts:list') as Promise<FontRegistryResponse>,
  getFontConverterInfo: () =>
    getIpc().invoke('fonts:converterInfo') as Promise<FontConverterCapabilities>,
  scanSystemFonts: (payload?: { query?: string; onlyCjkOrOpenSource?: boolean }) =>
    getIpc().invoke('fonts:scanSystem', payload || {}) as Promise<{
      disabled: boolean
      items: ScannedSystemFont[]
      capabilities: FontConverterCapabilities
    }>,
  importSystemFont: (payload: {
    systemFontId: string
    family?: string
    optimizeMode?: FontOptimizationMode
    category?: string
    role?: FontRole[]
    scripts?: FontScript[]
  }) =>
    getIpc().invoke('fonts:importSystemFont', payload) as Promise<{
      success: true
      font: FontListItem
      optimization: FontOptimizationSummary
    }>,
  uploadFont: (payload: UploadFontPayload) =>
    getIpc().invoke('fonts:upload', payload) as Promise<{
      success: true
      font: FontListItem
      optimization?: FontOptimizationSummary
    }>,
  updateFont: (payload: {
    id: string
    family?: string
    category?: string
    role?: FontRole[]
    scripts?: FontScript[]
  }) => getIpc().invoke('fonts:update', payload) as Promise<{ success: true; font: FontListItem }>,
  deleteFont: (fontId: string) =>
    getIpc().invoke('fonts:delete', fontId) as Promise<{ success: true }>,
  revealFontsFolder: () => getIpc().invoke('fonts:revealFolder') as Promise<{ success: true }>,
  chooseFontFiles: async () => {
    const picked = await pickBrowserFiles({ accept: '.woff2,.ttf,.otf', multiple: true })
    if (picked.length === 0) return { canceled: true, filePaths: [] }
    const uploaded = await uploadBrowserFiles(picked)
    return { canceled: false, filePaths: uploaded.map((item) => item.path) }
  },
  loadFontPreviewCss: () => getIpc().invoke('fonts:previewCss') as Promise<string>,
  listFontSchemes: () =>
    getIpc().invoke('fonts:listSchemes') as Promise<{
      items: import('@shared/font-schemes').AvailableFontScheme[]
    }>,
  saveFontScheme: (payload: import('@shared/font-schemes').FontScheme) =>
    getIpc().invoke('fonts:saveScheme', payload) as Promise<{
      success: true
      scheme: import('@shared/font-schemes').AvailableFontScheme
    }>,
  deleteFontScheme: (schemeId: string) =>
    getIpc().invoke('fonts:deleteScheme', schemeId) as Promise<{ success: true }>,
  saveSettings: (settings: Record<string, unknown>) =>
    getIpc().invoke('settings:save', settings) as Promise<{ success: boolean }>,
  upsertModelConfig: (payload: {
    id?: string
    name: string
    provider: 'anthropic' | 'openai' | 'openai-responses' | 'google' | 'zhipu' | 'deepseek' | 'kimi'
    model: string
    apiKey: string
    baseUrl: string
    maxTokens?: number
    disableTemperature?: boolean
    thinkingParameterMode?: ThinkingParameterMode
    active?: boolean
  }) =>
    getIpc().invoke('settings:upsertModelConfig', payload) as Promise<{
      success: boolean
      id: string
    }>,
  setActiveModelConfig: (id: string) =>
    getIpc().invoke('settings:setActiveModelConfig', id) as Promise<{ success: boolean }>,
  deleteModelConfig: (id: string) =>
    getIpc().invoke('settings:deleteModelConfig', id) as Promise<{ success: boolean }>,
  upsertImageModelConfig: (payload: {
    id?: string
    name: string
    provider: ImageModelProvider
    active?: boolean
    modelConfig: string
  }) =>
    getIpc().invoke('imageModels:upsert', payload) as Promise<{
      success: boolean
      id: string
    }>,
  setActiveImageModelConfig: (id: string) =>
    getIpc().invoke('imageModels:setActive', id) as Promise<{ success: boolean }>,
  deleteImageModelConfig: (id: string) =>
    getIpc().invoke('imageModels:delete', id) as Promise<{ success: boolean }>,
  verifyImageModel: (payload: { provider: ImageModelProvider; modelConfig: string }) =>
    getIpc().invoke('imageModels:verify', payload) as Promise<{
      valid: boolean
      message?: string
    }>,
  verifyApiKey: (payload: {
    id?: string
    provider: string
    apiKey: string
    model: string
    baseUrl: string
    maxTokens?: number
    disableTemperature?: boolean
    thinkingParameterMode?: ThinkingParameterMode
    timeoutMs: number
  }) =>
    getIpc().invoke('settings:verifyApiKey', payload) as Promise<{
      valid: boolean
      message?: string
      thinkingParameterMode?: ThinkingParameterMode
    }>,
  chooseStoragePath: (pathOverride?: string) =>
    getIpc().invoke('settings:chooseStoragePath', pathOverride ? { path: pathOverride } : undefined) as Promise<{
      path: string | null
      error?: string
      webMode?: boolean
    }>,
  generateImage: (payload: ImageGeneratePayload) =>
    getIpc().invoke('images:generate', payload) as Promise<ImageGenerateResult>,
  generateImagePrompt: (payload: ImagePromptGeneratePayload) =>
    getIpc().invoke('images:generatePrompt', payload) as Promise<ImagePromptGenerateResult>,
  listImageGenerationHistory: (payload: { sessionId: string; pageId: string }) =>
    getIpc().invoke('images:listHistory', payload) as Promise<ImageGenerationHistoryRecord[]>,
  cancelImageGeneration: (sessionId: string) =>
    getIpc().invoke('images:cancel', sessionId) as Promise<{ success: boolean }>,
  getImageGenerationState: (sessionId: string) =>
    getIpc().invoke('images:getState', sessionId) as Promise<{
      runId: string
      sessionId: string
      pageId: string
      progress: number
      label: string
      status: 'running' | 'completed' | 'failed' | 'cancelled'
      error: string | null
      updatedAt: number
    } | null>,
}

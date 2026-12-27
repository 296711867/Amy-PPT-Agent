import {
  DEFAULT_THINKING_PARAMETER_MODE,
  normalizeThinkingParameterMode,
  type ThinkingParameterMode
} from '@shared/model-config'

export interface OpenAIModelOptionsInput {
  model: string
  apiKey: string
  baseUrl: string
  temperatureOptions: { temperature?: number }
  maxTokens: number
  useResponsesApi?: boolean
  thinkingParameterMode?: ThinkingParameterMode
}

// GLM-5.x 旗舰思考模型（glm-5 / glm-5.2 / glm-5.3 等）官方不支持关闭思考：
// thinking.type=disabled 在 coding 端点上可能触发空回合；对这类模型一律不发 thinking 参数。
// 但带 -flash / _flash 后缀的轻量快思考模型（如 glm-5.3-flash）实测原生支持 thinking.type=disabled，
// 在默认 auto 模式下关闭长思考可将单页生成提速 10x+ 并消除空回合。
const ALWAYS_THINKING_MODEL_RE = /^glm[-_]?([5-9]|[1-9]\d)(?!.*[-_]flash\b)/i

export const shouldDisableOpenAICompatibleThinking = (baseUrl: string, model?: string): boolean => {
  if (ALWAYS_THINKING_MODEL_RE.test((model || '').trim())) return false

  const resolvedBaseUrl = baseUrl.trim()
  if (!resolvedBaseUrl) return false

  try {
    const hostname = new URL(resolvedBaseUrl).hostname.toLowerCase().replace(/\.$/, '')
    return hostname !== 'api.openai.com'
  } catch {
    return true
  }
}

export const normalizeOpenAIBaseUrl = (baseUrl: string, useResponsesApi = false): string => {
  const resolvedBaseUrl = baseUrl.trim().replace(/\/+$/, '')
  if (!useResponsesApi) return resolvedBaseUrl
  return resolvedBaseUrl.replace(/\/responses$/i, '')
}

export const resolveOpenAIThinkingModelKwargs = ({
  baseUrl,
  model,
  useResponsesApi = false,
  thinkingParameterMode = DEFAULT_THINKING_PARAMETER_MODE
}: {
  baseUrl: string
  model?: string
  useResponsesApi?: boolean
  thinkingParameterMode?: ThinkingParameterMode
}): Record<string, unknown> => {
  if (useResponsesApi) return {}

  const mode = normalizeThinkingParameterMode(thinkingParameterMode)
  if (mode === 'omit') return {}

  return shouldDisableOpenAICompatibleThinking(baseUrl, model)
    ? { thinking: { type: 'disabled' } }
    : {}
}

export const buildOpenAIModelOptions = ({
  model,
  apiKey,
  baseUrl,
  temperatureOptions,
  maxTokens,
  useResponsesApi = false,
  thinkingParameterMode = DEFAULT_THINKING_PARAMETER_MODE
}: OpenAIModelOptionsInput) => {
  const resolvedBaseUrl = normalizeOpenAIBaseUrl(baseUrl, useResponsesApi)
  const modelKwargs = resolveOpenAIThinkingModelKwargs({
    baseUrl: resolvedBaseUrl,
    model,
    useResponsesApi,
    thinkingParameterMode
  })

  return {
    model,
    apiKey,
    ...temperatureOptions,
    maxTokens,
    configuration: resolvedBaseUrl ? { baseURL: resolvedBaseUrl } : undefined,
    modelKwargs
  }
}

export const isOpenAIResponsesProvider = (provider: string): boolean => {
  return provider === 'openai-responses'
}

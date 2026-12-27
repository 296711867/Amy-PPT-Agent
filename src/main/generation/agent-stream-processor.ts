import log from '@server/logger'
import type { GenerateChunkEvent } from '@shared/generation'
import { logAgentToolEvents } from '../utils/agent-tool-logger'

export interface DeckToolStatusChunk {
  type?: string
  label?: string
  detail?: string
  progress?: number
  pageId?: string
  agentName?: string
}

export interface StreamProcessOptions {
  emit?: (chunk: GenerateChunkEvent) => void
  runId: string
  stage: string
  totalPages: number
  provider: string
  model: string
  sessionId: string
  workerLabel?: string
  /**
   * Called for each `deck_tool_status` custom chunk.
   * Return `true` to break the stream loop (e.g. all pages written).
   */
  onCustom?: (custom: DeckToolStatusChunk) => boolean | void
  /** Called when `updates.model` is detected — the model is actively thinking. */
  onModelThinking?: (defaultProgress: number) => void
}

const extractMessageText = (content: unknown): string => {
  if (typeof content === 'string') return content.trim()
  if (Array.isArray(content)) {
    return content
      .map((part) => {
        if (typeof part === 'string') return part
        if (part && typeof part === 'object') {
          const rec = part as Record<string, unknown>
          if (typeof rec.text === 'string') return rec.text
          if (typeof rec.content === 'string') return rec.content
        }
        return ''
      })
      .join('')
      .trim()
  }
  return ''
}

const MAIN_GRAPH_NODE_KEYS = ['model', 'tools', 'agent', 'call_model', 'action'] as const

const extractMessageRecordsFromNode = (data: unknown): Record<string, unknown>[] => {
  if (!data || typeof data !== 'object') return []
  const collected: Record<string, unknown>[] = []
  const visitContainer = (container: unknown, allowNestedNodes: boolean): void => {
    if (!container || typeof container !== 'object') return
    if (Array.isArray(container)) {
      for (const item of container) {
        if (item && typeof item === 'object' && !Array.isArray(item)) {
          collected.push(item as Record<string, unknown>)
        }
      }
      return
    }
    const record = container as Record<string, unknown>
    if (Array.isArray(record.messages)) {
      for (const msg of record.messages) {
        if (msg && typeof msg === 'object' && !Array.isArray(msg)) {
          collected.push(msg as Record<string, unknown>)
        }
      }
    }
    if (allowNestedNodes) {
      for (const key of MAIN_GRAPH_NODE_KEYS) {
        const nested = record[key]
        if (nested && typeof nested === 'object') {
          visitContainer(nested, false)
        }
      }
    }
    if (
      !Array.isArray(record.messages) &&
      (record.type !== undefined || record.role !== undefined || record.content !== undefined)
    ) {
      collected.push(record)
    }
  }
  visitContainer(data, true)
  return collected
}

/** Extract the final AI message text carried by an updates-mode or messages-mode chunk. */
export const readAssistantTextFromChunkData = (data: unknown): string => {
  if (!data || typeof data !== 'object') return ''
  const messages = Array.isArray(data)
    ? data.length > 0 && data[0] && typeof data[0] === 'object'
      ? [data[0] as Record<string, unknown>]
      : []
    : extractMessageRecordsFromNode(data)
  let text = ''
  for (const msgRecord of messages) {
    const type = readMessageType(msgRecord)
    if (type !== 'ai' && type !== 'assistant' && type !== 'aimessage' && type !== 'aimessagechunk') {
      continue
    }
    const extracted = extractMessageText(msgRecord.content)
    if (extracted) {
      text = extracted
    }
  }
  return text
}

const CONVERSATION_MESSAGE_TYPES = new Set([
  'ai',
  'assistant',
  'aimessage',
  'aimessagechunk',
  'human',
  'user',
  'tool'
])

const readMessageType = (record: Record<string, unknown>): string => {
  const raw = String(record.type ?? record.role ?? '').toLowerCase()
  if (raw && raw !== 'constructor') return raw
  const kwargs = (record.kwargs ?? record.lc_kwargs) as Record<string, unknown> | undefined
  if (kwargs && typeof kwargs === 'object') {
    const nested = String(kwargs.type ?? kwargs.role ?? '').toLowerCase()
    if (nested) return nested
  }
  const ctor = String(record.constructor?.name || '').toLowerCase()
  if (ctor.includes('aimessage')) return 'ai'
  if (ctor.includes('humanmessage')) return 'human'
  if (ctor.includes('toolmessage')) return 'tool'
  return raw
}

const isAssistantLikeType = (type: string): boolean =>
  type === 'ai' || type === 'assistant' || type === 'aimessage' || type === 'aimessagechunk'

const readMessageToolCalls = (record: Record<string, unknown>): unknown[] => {
  const direct = record.tool_calls
  if (Array.isArray(direct) && direct.length > 0) return direct
  const chunks = record.tool_call_chunks
  if (Array.isArray(chunks) && chunks.length > 0) return chunks
  const kwargs = (record.additional_kwargs ?? record.kwargs ?? record.lc_kwargs) as
    | Record<string, unknown>
    | undefined
  const fromKwargs = kwargs?.tool_calls
  if (Array.isArray(fromKwargs) && fromKwargs.length > 0) return fromKwargs
  const nestedAdditional = (kwargs?.additional_kwargs as Record<string, unknown> | undefined)
    ?.tool_calls
  return Array.isArray(nestedAdditional) ? nestedAdditional : []
}

const scoreMessageRichness = (record: Record<string, unknown>): number => {
  const textLen = extractMessageText(record.content).length
  const toolCount = readMessageToolCalls(record).length
  return toolCount * 10_000 + textLen
}

/**
 * 从 updates 分片里累积主图（不含 subagent 子图）的会话消息，供空回合
 * 续跑时把完整历史发回同一个 agent。RemoveMessage 等非会话消息被过滤。
 * 仅遍历顶层 messages 及已知主图节点（model/tools/agent/call_model/action），
 * 同 ID 消息支持由空/残缺 chunk 升级为完整消息。
 */
const collectConversationMessages = (
  data: unknown,
  collected: Map<string, unknown>
): { sawToolCall: boolean; sawHumanMessage: boolean } => {
  let sawToolCall = false
  let sawHumanMessage = false
  const messages = extractMessageRecordsFromNode(data)
  if (messages.length === 0) return { sawToolCall, sawHumanMessage }
  for (const record of messages) {
    const type = readMessageType(record)
    if (!CONVERSATION_MESSAGE_TYPES.has(type)) continue
    const toolCalls = readMessageToolCalls(record)
    const text = extractMessageText(record.content)
    // Skip empty assistant turns (no text and no tool_calls) so continuation never replays
    // `[user, ai(""), user]`, which causes OpenAI-compatible endpoints (e.g. GLM coding API)
    // to silently return empty turns in a positive-feedback loop.
    if (isAssistantLikeType(type) && toolCalls.length === 0 && !text) {
      continue
    }
    const id = typeof record.id === 'string' && record.id ? record.id : `idx:${collected.size}`
    const existing = collected.get(id)
    if (existing && typeof existing === 'object') {
      if (scoreMessageRichness(record) > scoreMessageRichness(existing as Record<string, unknown>)) {
        collected.set(id, record)
      }
    } else {
      collected.set(id, record)
    }
    if (type === 'human' || type === 'user') sawHumanMessage = true
    if (type === 'tool' || toolCalls.length > 0) sawToolCall = true
  }
  return { sawToolCall, sawHumanMessage }
}

const inspectMessagesModeChunk = (
  data: unknown
): { deltaText: string; sawToolCall: boolean } => {
  const candidate = Array.isArray(data) ? data[0] : data
  if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) {
    return { deltaText: '', sawToolCall: false }
  }
  const record = candidate as Record<string, unknown>
  const type = readMessageType(record)
  if (type === 'tool') {
    return { deltaText: '', sawToolCall: true }
  }
  if (!isAssistantLikeType(type)) {
    return { deltaText: '', sawToolCall: false }
  }
  const toolCalls = readMessageToolCalls(record)
  const rawContent = record.content
  const deltaText =
    typeof rawContent === 'string'
      ? rawContent
      : Array.isArray(rawContent)
        ? rawContent
            .map((part) => {
              if (typeof part === 'string') return part
              if (part && typeof part === 'object') {
                const rec = part as Record<string, unknown>
                if (typeof rec.text === 'string') return rec.text
                if (typeof rec.content === 'string') return rec.content
              }
              return ''
            })
            .join('')
        : ''
  return { deltaText, sawToolCall: toolCalls.length > 0 }
}

export interface AgentStreamCoreResult {
  finalAssistantText: string
  /** 主图会话消息（含 AI/工具轮），供失败回合续跑复用。 */
  conversationMessages: unknown[]
  /** 本轮流内是否出现过任何工具调用或工具结果。 */
  sawToolCall: boolean
  /** 累积消息里是否已包含初始 user 消息。 */
  sawHumanMessage: boolean
}

export async function processAgentStreamCore(
  stream: AsyncIterable<unknown>,
  options: StreamProcessOptions
): Promise<AgentStreamCoreResult> {
  const { sessionId, workerLabel, onCustom, onModelThinking } = options
  let firstChunkLogged = false
  const seenToolEvents = new Set<string>()
  let finalAssistantText = ''
  let streamedAssistantText = ''
  const collectedMessages = new Map<string, unknown>()
  let sawToolCall = false
  let sawHumanMessage = false

  for await (const chunk of stream) {
    if (!firstChunkLogged) {
      firstChunkLogged = true
      log.info('[deepagent] stream first chunk', { sessionId, worker: workerLabel })
    }
    if (!Array.isArray(chunk) || chunk.length < 3) continue
    const parts = chunk as unknown[]
    const namespace = parts[0]
    const mode = parts[1] as string
    const data = parts[2]

    // subgraphs 模式下子图（subagent）命名空间是非空数组；主图是空数组（或非数组兼容桩）。
    // 会话消息与最终文本只从主图收集，避免把 subagent 内部历史混进主会话。
    const isMainGraph = !Array.isArray(namespace) || namespace.length === 0

    if (mode === 'updates') {
      logAgentToolEvents(data, seenToolEvents, { tag: 'deepagent', source: 'updates' })
      if (isMainGraph) {
        const assistantText = readAssistantTextFromChunkData(data)
        if (assistantText) finalAssistantText = assistantText
        const collected = collectConversationMessages(data, collectedMessages)
        sawToolCall = sawToolCall || collected.sawToolCall
        sawHumanMessage = sawHumanMessage || collected.sawHumanMessage
      }
    } else if (mode === 'messages') {
      logAgentToolEvents(data, seenToolEvents, { tag: 'deepagent', source: 'messages' })
      if (isMainGraph) {
        const msgSignal = inspectMessagesModeChunk(data)
        if (msgSignal.deltaText) {
          streamedAssistantText += msgSignal.deltaText
        }
        if (msgSignal.sawToolCall) {
          sawToolCall = true
        }
      }
    }

    if (mode === 'custom' && data && typeof data === 'object') {
      const custom = data as DeckToolStatusChunk
      if (custom.type === 'deck_tool_status' && custom.label) {
        const shouldBreak = onCustom?.(custom)
        if (shouldBreak) break
      }
      continue
    }

    if (mode === 'updates' && data && typeof data === 'object') {
      const updates = data as Record<string, unknown>
      if (updates.model) onModelThinking?.(42)
    }
  }

  return {
    finalAssistantText: finalAssistantText || streamedAssistantText.trim(),
    conversationMessages: [...collectedMessages.values()],
    sawToolCall,
    sawHumanMessage
  }
}

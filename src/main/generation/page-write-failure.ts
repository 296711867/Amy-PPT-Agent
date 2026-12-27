import * as cheerio from 'cheerio'

/**
 * 单页生成结束时若目标页从未成功写盘，外层只能报「页面未写入」。
 * 但写盘工具此前可能已被质量校验拒绝过（如 font-below-floor），
 * 若不把最近一次拒绝原因并进最终错误，重试提示词就拿不到具体违规，
 * 模型会原样重写同样的片段，重试在同一个校验上反复耗尽。
 */

export interface WriteToolStatusLikeChunk {
  label?: string
  detail?: string
}

// 工具状态事件发出前 label 会经 progressLabel 归一化：
// 「验证失败/落盘校验失败/…」统一变成「已失败 / Failed」，
// 因此除原始 label 外还必须匹配归一化后的失败 label。
const WRITE_VALIDATION_FAILURE_LABEL_RE = /已失败|Failed|验证失败|校验失败|写入失败/

// 写盘被拒的 detail 特征（字号/间距下限、模板骨架、远程资源、渲染/Deck 回滚、骨架缺失）。
// 其他工具的失败状态（如动画配置失败）不应被并入「页面未写入」的上下文。
const WRITE_VALIDATION_DETAIL_RE =
  /低于当前画布|下限|已恢复写入前页面|写入内容丢失|远程 script|缺少 \.ppt-page|质量校验未通过/

/**
 * 从写盘工具状态事件里识别「校验失败」类状态（验证失败 / 落盘校验失败 /
 * 模板骨架校验失败 / 外链资源校验失败 / 渲染质量校验失败 / Deck 一致性校验失败
 * / 写入失败（I-7 意外异常），含被 progressLabel 归一化成「已失败」的形式），
 * 返回应记录的失败摘要；与写盘校验无关的事件返回 null。
 */
export function extractWriteValidationFailure(
  chunk: WriteToolStatusLikeChunk
): string | null {
  const label = (chunk.label || '').trim()
  const detail = (chunk.detail || '').trim()
  if (!label || !detail) return null
  if (!WRITE_VALIDATION_FAILURE_LABEL_RE.test(label)) return null
  // 「写入失败」承载任意异常文本（fs/序列化等），detail 无固定特征，
  // 直接放行，否则真实原因又会退化成「模型没有调用工具」。
  if (/写入失败/.test(label)) return `${label}: ${detail}`
  if (!WRITE_VALIDATION_DETAIL_RE.test(detail)) return null
  return `${label}: ${detail}`
}

export interface PageNotWrittenMessageArgs {
  pageId: string
  writeToolName: string
  lastWriteValidationFailure: string
  /**
   * 模型整轮既没有调用任何工具、也没有输出正文（GLM-5.x 等思考模型在
   * coding 端点上的已知空回合现象）。此时错误文案必须指向「模型空回合」，
   * 而不是误导性的「模型没有调用写盘工具」。
   */
  modelReturnedEmptyTurn?: boolean
}

export function buildPageNotWrittenMessage(args: PageNotWrittenMessageArgs): string {
  const lines = [
    args.modelReturnedEmptyTurn
      ? `页面未写入 (${args.pageId})：模型连续返回空回合（没有任何工具调用，也没有正文输出），${args.writeToolName} 未被执行。`
      : `页面未写入 (${args.pageId})：模型没有成功调用 ${args.writeToolName} 写入目标 page 文件。`,
    `必须调用 ${args.writeToolName}(pageId="${args.pageId}", content=完整创意页面片段)，不要只在最终回复里描述 HTML。`
  ]
  if (args.lastWriteValidationFailure) {
    lines.push(
      `最近一次写盘被质量校验拒绝，必须修正下列问题后重新调用写盘工具：${args.lastWriteValidationFailure}`
    )
  }
  return lines.join(' ')
}

/**
 * 空回合判定：模型整轮没有任何工具调用、也没有输出可救援的正文。
 * 满足时优先走「同会话续跑」而不是立刻整页重试。
 */
export function isModelEmptyTurn(args: {
  sawToolCall: boolean
  finalAssistantText: string
}): boolean {
  return !args.sawToolCall && !args.finalAssistantText.trim()
}

/**
 * 空回合续跑指令：发回同一个 agent 会话，把模型从「思考完就停」的
 * 状态拉回工具调用，比整页重建重试便宜一个数量级。
 */
export function buildEmptyTurnContinuationMessage(args: {
  pageId: string
  writeToolName: string
  continuationRound: number
  allowDirectHtmlRescue?: boolean
}): string {
  if (args.allowDirectHtmlRescue) {
    return [
      `Continue the slide task (rescue round ${args.continuationRound}).`,
      `Your previous turn ended empty without calling ${args.writeToolName}.`,
      `Either call ${args.writeToolName}(pageId="${args.pageId}", content=完整创意页面片段) now, OR if tool calling is blocked, output ONLY the complete creative page HTML <div>...</div> fragment (including any local PPT.createChart inline <script> if this is a chart slide) inside a single \`\`\`html fenced code block with no extra commentary.`
    ].join(' ')
  }
  return [
    `Continue the slide task (continuation ${args.continuationRound}).`,
    `Your previous turn ended without calling any tool and without producing text. Nothing has been written yet.`,
    `Call ${args.writeToolName}(pageId="${args.pageId}", content=完整创意页面片段) now with the complete creative page fragment.`,
    'Do not reply with text only, do not apologize, and do not restate the plan.'
  ].join(' ')
}

const HTML_ROOT_TAG_RE = /<(div|section|main|article|header|footer)\b/i
const HTML_ROOT_CLOSE_RE = /<\/(?:div|section|main|article|header|footer)>/i

const UNSAFE_RESCUE_SCRIPT_RE =
  /\b(?:fetch|XMLHttpRequest|WebSocket|EventSource|eval|import\s*\(|window\.open|document\.cookie|document\.write|localStorage|sessionStorage|indexedDB|location\s*[.=]|navigator\.sendBeacon)\b|https?:\/\/|["'`(]\s*\/\//i
const UNSAFE_FUNCTION_CTOR_RE = /\bFunction\s*\(/

/**
 * Only allow self-contained local Chart.js initialization scripts that invoke `PPT.createChart(...)`
 * and contain zero network/storage/eval/navigation primitives.
 */
function isSafeLocalChartInitScript(scriptEl: { attribs?: Record<string, string> }, code: string): boolean {
  if (scriptEl.attribs?.src) return false
  const trimmed = code.trim()
  if (!trimmed || trimmed.length > 20_000) return false
  if (!/\bPPT\.createChart\s*\(/.test(trimmed)) return false
  if (UNSAFE_RESCUE_SCRIPT_RE.test(trimmed) || UNSAFE_FUNCTION_CTOR_RE.test(trimmed)) return false
  return true
}

function sliceHtmlFragment(source: string): string | null {
  let body = source
  const bodyMatch = /<body[^>]*>([\s\S]*)<\/body>/i.exec(source)
  if (bodyMatch) body = bodyMatch[1]

  // Strip surrounding non-HTML prose before first root tag while keeping any trailing <script>
  const startMatch = HTML_ROOT_TAG_RE.exec(body)
  if (!startMatch) return null
  const tailSlice = body.slice(startMatch.index)

  const $ = cheerio.load(tailSlice, null, false)
  // Sanitize every <script>: drop remote scripts and any non-chart/unsafe inline scripts,
  // while preserving validated local PPT.createChart initialization blocks.
  const preservedSiblingScripts: string[] = []
  $('script').each((_idx, el) => {
    const $el = $(el)
    const code = ($el.text() || $el.html() || '').trim()
    if (!isSafeLocalChartInitScript(el as { attribs?: Record<string, string> }, code)) {
      $el.remove()
    }
  })

  // Keep only top-level structural HTML elements + validated chart <script> siblings,
  // discarding trailing markdown commentary text nodes.
  const keptNodes: string[] = []
  for (const node of $.root().contents().toArray()) {
    if (node.type === 'tag' || node.type === 'script') {
      const tagName = String((node as { name?: string }).name || '').toLowerCase()
      if (tagName === 'script') {
        const scriptHtml = $.html(node)
        if (scriptHtml) preservedSiblingScripts.push(scriptHtml)
        continue
      }
      if (/^(div|section|main|article|header|footer|style)$/.test(tagName)) {
        const chunkHtml = $.html(node)
        if (chunkHtml) keptNodes.push(chunkHtml)
      }
    }
  }

  const fragment = [...keptNodes, ...preservedSiblingScripts].join('\n').trim()
  if (fragment.length < 120) return null
  if (!HTML_ROOT_CLOSE_RE.test(fragment)) return null
  return fragment
}

/**
 * 模型未调用写盘工具、但把页面 HTML 写在了最终文本回复里时，
 * 从回复中提取可落盘的创意片段（优先 ```html 围栏块，其次正文中的 HTML）。
 * 提取结果交给 persistPageHtmlFromFragment 走正常修复/校验管道。
 */
export function extractHtmlFragmentCandidate(text: string): string | null {
  const raw = String(text || '').trim()
  if (!raw) return null
  const fencedCandidates: string[] = []
  const fenceRe = /```(?:html)?\s*([\s\S]*?)```/g
  let match: RegExpExecArray | null
  while ((match = fenceRe.exec(raw)) !== null) {
    fencedCandidates.push(match[1])
  }
  fencedCandidates.sort((a, b) => b.length - a.length)
  for (const candidate of [...fencedCandidates, raw]) {
    const fragment = sliceHtmlFragment(candidate)
    if (fragment) return fragment
  }
  return null
}

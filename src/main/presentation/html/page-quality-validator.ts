import * as cheerio from 'cheerio'
import type { AnyNode } from 'domhandler'
import {
  AUXILIARY_TEXT_SELECTORS,
  DEFAULT_LAYOUT_RULES,
  normalizeUnifiedRules,
  resolveCanvasFontFloors,
  type LayoutRulesProfile
} from '@shared/layout-rules'
import type { SlideSizePreset } from '@shared/slide-size'
import type { DesignerValidationContext } from '@shared/designer/types'
import { isKnownIconId, resolveCloseIconId, searchIcons } from '../icons/icon-registry'
import { validateDesignerSlots } from './validate-designer-slots'

/**
 * Harness 质量校验器。
 *
 * 在 HTML 落盘前，机械判定那些 prompt 约束不住、但确定性可检查的问题
 * （如 emoji 当图标、内容区 padding 突破下限）。不达标时由调用方抛出
 * PageWriteValidationError，让 agent 在 ReAct 循环内带反馈重写。
 *
 * 设计原则：只查确定性可判定、低误判的项目。不确定的（如对齐一致性、
 * 画布越界）留给 prompt，不在这里猜。
 */

export interface QualityViolation {
  /** 机器可读的规则 code，如 'emoji-as-icon' */
  code: string
  severity: 'error' | 'warn'
  /** 具体位置/值，便于定位 */
  detail: string
  /** 给 LLM 的修复指令 */
  fix: string
}

// 真正的 emoji 范围（表情、动物、物品、符号补充、旗帜）。
// 刻意排除 →←↑↓ 这类箭头与 ★ 等可能合法的排版符号，降低误判。
const EMOJI_REGEX =
  /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{1F000}-\u{1F02F}\u{2B00}-\u{2BFF}\u{1F1E6}-\u{1F1FF}\u{1F900}-\u{1F9FF}]/u

function containsEmoji(text: string): boolean {
  return EMOJI_REGEX.test(text)
}

function firstEmoji(text: string): string {
  return (text.match(EMOJI_REGEX) || ['?'])[0]
}

/**
 * 从 class 字符串解析水平 padding（Tailwind `px-N` 或 `px-[Npx]`）。
 * 返回 px 数值；未声明则返回 null。
 */
function parseHorizontalPaddingFromClass(cls: string | undefined): number | null {
  if (!cls) return null
  // px-[Npx] 或 px-[N]（任意值语法）
  const arbitrary = /(?:^|\s)px-\[(\d+(?:\.\d+)?)(?:px)?\]/.exec(cls)
  if (arbitrary) return Math.round(parseFloat(arbitrary[1]))
  // px-N（Tailwind spacing scale，N × 4px）
  const scalar = /(?:^|\s)px-(\d+)(?=\s|$)/.exec(cls)
  if (scalar) return parseInt(scalar[1], 10) * 4
  return null
}

/**
 * 从内联 style 解析水平 padding，堵住 LLM 用 style="padding:..." 绕过 class 检测的漏洞。
 * 支持 padding 简写（1/2/3/4 值）与 padding-left / padding-right。
 */
function parseHorizontalPaddingFromStyle(style: string | undefined): number | null {
  if (!style) return null
  const padMatch = /padding\s*:\s*([^;]+)/i.exec(style)
  if (padMatch) {
    const parts = padMatch[1]
      .trim()
      .split(/\s+/)
      .map((p) => parseFloat(p))
      .filter((n) => Number.isFinite(n))
    // padding: a (四向=a) | a b (上下=a 左右=b) | a b c (左右=b) | a b c d (右=b 左=d)
    if (parts.length === 1) return Math.round(parts[0])
    if (parts.length >= 2) return Math.round(parts[1]) // 第 2 个值始终是水平(right)
  }
  const pl = /padding-left\s*:\s*([\d.]+)/i.exec(style)
  const pr = /padding-right\s*:\s*([\d.]+)/i.exec(style)
  if (pl && pr) return Math.round((parseFloat(pl[1]) + parseFloat(pr[1])) / 2)
  if (pl) return Math.round(parseFloat(pl[1]))
  if (pr) return Math.round(parseFloat(pr[1]))
  return null
}

/** 综合解析水平 padding：先 class，后内联 style（堵绕过）。 */
function resolveHorizontalPaddingPx(
  cls: string | undefined,
  style: string | undefined
): number | null {
  return parseHorizontalPaddingFromClass(cls) ?? parseHorizontalPaddingFromStyle(style)
}

const AUXILIARY_SELECTOR = AUXILIARY_TEXT_SELECTORS.join(',')

const TAILWIND_TEXT_SIZE_PX: Record<string, number> = {
  xs: 12,
  sm: 14,
  base: 16,
  lg: 18,
  xl: 20,
  '2xl': 24,
  '3xl': 30,
  '4xl': 36,
  '5xl': 48,
  '6xl': 60,
  '7xl': 72,
  '8xl': 96,
  '9xl': 128
}

const TAILWIND_TEXT_ARBITRARY_RE = /(?:^|\s)text-\[(\d+(?:\.\d+)?)px\](?=\s|$)/
const TAILWIND_TEXT_TOKEN_RE = /(?:^|\s)text-(xs|sm|base|lg|xl|2xl|3xl|4xl|5xl|6xl|7xl|8xl|9xl)(?=\s|$)/
const TAILWIND_TEXT_TOKEN_REPLACE_RE =
  /text-(?:xs|sm|base|lg|xl|2xl|3xl|4xl|5xl|6xl|7xl|8xl|9xl)(?=\s|$)/

function parseExplicitFontSizePx(cls: string | undefined, style: string | undefined): number | null {
  const arbitrary = TAILWIND_TEXT_ARBITRARY_RE.exec(cls || '')
  if (arbitrary) return Number.parseFloat(arbitrary[1])
  const token = TAILWIND_TEXT_TOKEN_RE.exec(cls || '')
  if (token) return TAILWIND_TEXT_SIZE_PX[token[1]] ?? null
  const inline = /font-size\s*:\s*(\d+(?:\.\d+)?)px/i.exec(style || '')
  return inline ? Number.parseFloat(inline[1]) : null
}

/** Rule 3 与修复函数共用的文本元素选择器。 */
const TEXT_FLOOR_SELECTOR =
  'h1,h2,h3,h4,h5,h6,p,li,blockquote,td,th,label,button,span,footer,small,figcaption'

interface FloorCandidate {
  $el: cheerio.Cheerio<AnyNode>
  cls: string
  style: string
  explicitPx: number
  isHeading: boolean
  floor: number
}

/** Shared candidate iterator so repairExplicitFontFloors and Rule 3 never drift apart. */
function forEachBelowFloorCandidate(
  $: cheerio.CheerioAPI,
  slideSize: SlideSizePreset,
  strictFontFloor: boolean,
  visitor: (candidate: FloorCandidate) => void
): void {
  const { bodyFloorPx, headingFloorPx } = resolveCanvasFontFloors(slideSize.height, strictFontFloor)
  $(TEXT_FLOOR_SELECTOR).each((_i, el) => {
    const $el = $(el)
    if ($el.closest('script,style,svg,canvas,.katex').length > 0) return
    if (!$el.text().trim()) return
    if (!strictFontFloor && $el.closest(AUXILIARY_SELECTOR).length > 0) return
    const cls = $el.attr('class') || ''
    const style = $el.attr('style') || ''
    const explicitPx = parseExplicitFontSizePx(cls, style)
    if (explicitPx === null) return
    const tag = ($el.prop('tagName') || '').toLowerCase()
    const isHeading = /^h[1-6]$/.test(tag) || $el.attr('data-role') === 'title'
    const floor = isHeading ? headingFloorPx : bodyFloorPx
    if (explicitPx >= floor) return
    visitor({ $el, cls, style, explicitPx, isHeading, floor })
  })
}

export interface FontFloorFix {
  locator: string
  fromPx: number
  toPx: number
}

/**
 * 确定性修复：把低于画布字号下限的显式字号（text-[Npx]、text-xl 等语义档、
 * 内联 font-size）抬高到对应下限。只处理会被 font-below-floor 拒绝的元素，
 * 辅助标记文本按 strictFontFloor 开关决定是否豁免。
 */
export function repairExplicitFontFloors(
  html: string,
  slideSize: SlideSizePreset,
  options: { layoutRules?: LayoutRulesProfile } = {}
): { html: string; fixes: FontFloorFix[] } {
  const rules = options.layoutRules ? normalizeUnifiedRules(options.layoutRules) : DEFAULT_LAYOUT_RULES
  const strictFontFloor = rules.enabled && rules.antiHabits.strictFontFloor
  const $ = cheerio.load(html, { scriptingEnabled: false })
  const fixes: FontFloorFix[] = []
  forEachBelowFloorCandidate($, slideSize, strictFontFloor, ({ $el, cls, style, explicitPx, floor }) => {
    const locator = elementLocator($el)
    if (TAILWIND_TEXT_ARBITRARY_RE.test(cls)) {
      $el.attr('class', cls.replace(/text-\[\d+(?:\.\d+)?px\]/, `text-[${floor}px]`))
    } else if (TAILWIND_TEXT_TOKEN_RE.test(cls)) {
      $el.attr('class', cls.replace(TAILWIND_TEXT_TOKEN_REPLACE_RE, `text-[${floor}px]`))
    } else if (/font-size\s*:\s*[\d.]+px/i.test(style)) {
      $el.attr('style', style.replace(/font-size\s*:\s*[\d.]+px/i, `font-size: ${floor}px`))
    } else {
      return
    }
    fixes.push({ locator, fromPx: explicitPx, toPx: floor })
  })
  return { html: $.html(), fixes }
}

function elementLocator($el: cheerio.Cheerio<AnyNode>): string {
  const tag = ($el.prop('tagName') || 'div').toLowerCase()
  const cls = ($el.attr('class') || '').trim()
  return cls ? `<${tag} class="${cls.slice(0, 56)}">` : `<${tag}>`
}

/** px → Tailwind spacing step（px-N 里 N = ceil(px/4)） */
function toTailwindSpacing(px: number): number {
  return Math.max(1, Math.ceil(px / 4))
}

/** 判断 class 是否"图标底托"：圆形/大圆角 + 固定尺寸 w/h，且尺寸是图标级（≤ 96px，排除大卡片）。 */
function looksLikeIconBacking(cls: string | undefined): boolean {
  if (!cls) return false
  // 圆形或大圆角矩形（rounded-full / [50%] / xl / 2xl / 3xl）
  const hasRound = /(?:^|\s)rounded-(full|\[50%\]|xl|2xl|3xl)(?:\s|$|\[)/.test(cls)
  if (!hasRound) return false
  // 固定尺寸 w-N h-N（标量）
  const wScalar = /(?:^|\s)w-(\d+)(?=\s|$)/.exec(cls)
  const hScalar = /(?:^|\s)h-(\d+)(?=\s|$)/.exec(cls)
  if (wScalar && hScalar) {
    const wPx = parseInt(wScalar[1], 10) * 4
    const hPx = parseInt(hScalar[1], 10) * 4
    return wPx <= 96 && hPx <= 96 // 图标级尺寸，排除大卡片
  }
  // 固定尺寸 w-[Npx] h-[Npx]（任意值）
  const wArb = /(?:^|\s)w-\[(\d+)(?:px)?\]/.exec(cls)
  const hArb = /(?:^|\s)h-\[(\d+)(?:px)?\]/.exec(cls)
  if (wArb && hArb) {
    return parseInt(wArb[1], 10) <= 96 && parseInt(hArb[1], 10) <= 96
  }
  return false
}

/** 把 class 字符串里和尺寸/圆角相关的 token 取出来，给 detail 用。 */
function summarizeBackingClass(cls: string): string {
  return cls
    .split(/\s+/)
    .filter((c) => /rounded|w-|h-/.test(c))
    .slice(0, 4)
    .join(' ')
}

/** 判断是否"大字号图标位 span"：text-xl 及以上。 */
function isLargeIconText($el: cheerio.Cheerio<AnyNode>): boolean {
  const tag = $el.prop('tagName')
  if (!tag || tag.toLowerCase() !== 'span') return false
  const cls = $el.attr('class') || ''
  return /(?:^|\s)text-(xl|2xl|3xl|4xl|5xl|6xl|7xl|8xl|9xl)(?:\s|$)/.test(cls)
}

/**
 * 校验单页 HTML。返回所有违规；空数组表示达标。
 *
 * @param html 已包裹（含 section/main/.ppt-page-root）的完整落盘 HTML
 * @param slideSize 当前画布尺寸，用于按宽度计算 padding 下限
 */
const FOOTER_MICROTEXT_PATTERN =
  /^(?:第\s*\d+\s*页|page\s*\d+(?:\s*\/\s*\d+)?|p\.?\s*\d+|\d{1,2}\s*\/\s*\d{1,2}|©|copyright\b|版权所有|汇报人\s*[:：]|演讲人\s*[:：]|报告人\s*[:：]|数据来源\s*[:：]|资料来源\s*[:：]|信息来源\s*[:：]|来源\s*[:：]|注\s*[:：]|备注\s*[:：]|免责声明|confidential|internal\s+use\s+only)/i

const KICKER_TEXT_PATTERN =
  /^(?:PART\s*0?\d+|SECTION\s*0?\d+|CHAPTER\s*0?\d+|MODULE\s*0?\d+|STEP\s*0?\d+|0?\d+\s*[\/|·•-]\s*[A-Z][A-Z0-9\s&-]{1,28}|[A-Z]{2,}(?:[\s&/-]+[A-Z0-9]{2,}){0,3})$/

const BOTTOM_TAKEAWAY_SELECTOR =
  '[data-role="takeaway"],[data-role="summary"],[data-role="conclusion-bar"],[data-ppt-role="takeaway"]'

const isCoverOrDividerIntent = (layoutIntent?: string): boolean => {
  const normalized = String(layoutIntent || '').trim().toLowerCase()
  return (
    normalized === 'cover' ||
    normalized === 'title' ||
    normalized === 'section-divider' ||
    normalized === 'divider' ||
    normalized === 'ending' ||
    normalized === 'quote'
  )
}

export function validatePageQuality(
  html: string,
  slideSize: SlideSizePreset,
  options: {
    preserveTemplateLayout?: boolean
    layoutRules?: LayoutRulesProfile
    layoutIntent?: string
    designerContext?: DesignerValidationContext
  } = {}
): QualityViolation[] {
  const violations: QualityViolation[] = []
  const rules = options.layoutRules
    ? normalizeUnifiedRules(options.layoutRules)
    : DEFAULT_LAYOUT_RULES
  const anti = rules.enabled ? rules.antiHabits : null
  const strictFontFloor = Boolean(anti?.strictFontFloor)
  const $ = cheerio.load(html, { scriptingEnabled: false })
  const designerSlotResult = options.designerContext?.designerPolicy
    ? validateDesignerSlots($, options.designerContext)
    : null
  const exemptNodes = designerSlotResult?.exemptNodes ?? new Set<AnyNode>()
  if (designerSlotResult && designerSlotResult.violations.length > 0) {
    violations.push(...designerSlotResult.violations)
  }

  // ---- Rule 1: emoji 当图标 ----
  // 1a. 图标底托（rounded-full + 固定尺寸）内含 emoji —— 底托里本应是 <svg>
  $('[class]').each((_i, el) => {
    const $el = $(el)
    const cls = $el.attr('class') || ''
    if (!looksLikeIconBacking(cls)) return
    const text = $el.text().trim()
    if (containsEmoji(text)) {
      violations.push({
        code: 'emoji-as-icon',
        severity: 'error',
        detail: `图标底托 (${summarizeBackingClass(cls)}) 内含 emoji "${firstEmoji(text)}"，本应是内联 SVG`,
        fix: '把底托里的 emoji 换成内联 SVG 图标（<svg>...</svg>），禁止用 emoji 充当图标或装饰锚点'
      })
    }
  })

  // 1b. 大字号 span 里的 emoji —— 图标位用 emoji 的常见写法。
  // 跳过已在图标底托内的 span：那种情况由 1a 统一报告，避免重复。
  $('span[class]').each((_i, el) => {
    const $el = $(el)
    if (!isLargeIconText($el)) return
    const insideBacking = $el
      .parents()
      .toArray()
      .some((p) => looksLikeIconBacking($(p).attr('class')))
    if (insideBacking) return
    const text = $el.text().trim()
    if (containsEmoji(text)) {
      violations.push({
        code: 'emoji-as-icon',
        severity: 'error',
        detail: `大字号 span 内含 emoji "${firstEmoji(text)}"，疑似当图标用`,
        fix: '图标位必须是内联 SVG；若该 emoji 属正文内容，请移到正文中性字号处，不要用 text-xl+ 放大'
      })
    }
  })

  // ---- Rule 2: 内容区水平 padding 下限 ----
  const floorPx = Math.round(slideSize.width * 0.06)
  const floorTw = toTailwindSpacing(floorPx)

  // persisted HTML 形如 .ppt-page-root > section[data-page-scaffold] > main[data-role=content] > 用户根容器
  // 校验 main 的直接子元素（内容区根容器）水平 padding 是否达到下限。
  let $roots = $('main[data-role="content"] > *')
  if ($roots.length === 0) {
    // 兼容没有 main 包装的退化情形：取 section 直接子元素
    $roots = $('[data-page-scaffold] > *')
  }
  let rootsWithExplicitSafeArea = 0
  let rootsRequiringSafeArea = 0
  $roots.each((_i, el) => {
    const $el = $(el)
    const cls = $el.attr('class') || ''
    const style = $el.attr('style') || ''
    // Imported templates commonly use several absolutely positioned top-level
    // blocks. Their x/width coordinates define the safe area; padding on each
    // block is not a page gutter and must not be judged as one.
    const usesAbsoluteTemplateCoordinates =
      options.preserveTemplateLayout &&
      /(?:^|;)\s*position\s*:\s*(?:absolute|fixed)\b/i.test(style)
    if (usesAbsoluteTemplateCoordinates) {
      return
    }
    rootsRequiringSafeArea += 1
    const px = resolveHorizontalPaddingPx(cls, style)
    if (px === null) return
    rootsWithExplicitSafeArea += 1
    if (px < floorPx) {
      // 定位片段：让 LLM 知道改哪个元素（pi 模式 D：精确错误加速修正）
      const tag = ($el.prop('tagName') || 'div').toLowerCase()
      const locator = cls ? `<${tag} class="${cls.slice(0, 48)}">` : `<${tag}>`
      const viaStyle = style && parseHorizontalPaddingFromClass(cls) === null
      violations.push({
        code: 'padding-below-floor',
        severity: 'error',
        detail: `内容区根容器 ${locator} 水平 padding 仅 ${px}px${viaStyle ? '（来自内联 style，非 class px-N）' : ''}，低于下限 ${floorPx}px（画布宽 ${slideSize.width}px 的 6%）`,
        fix: `把该元素的水平 padding 改为 px-${floorTw}（${floorPx}px）或更大；禁用 px-10/px-12/px-16/px-20，也不要用内联 style 写更小的 padding 绕过；内容过多时先压缩文案而非贴边`
      })
    }
  })

  if (rootsRequiringSafeArea > 0 && rootsWithExplicitSafeArea === 0) {
    violations.push({
      code: 'safe-area-implicit',
      severity: 'warn',
      detail: `内容区的 ${rootsRequiringSafeArea} 个根容器都没有显式水平 padding，无法静态确认文字是否位于安全区内`,
      fix: `在承载正文的根容器上显式设置至少 px-${floorTw}（${floorPx}px）的水平 padding；只有全出血背景和装饰层可以贴边`
    })
  }

  // ---- Rule 3: 显式小字号（strictFontFloor 开启时封死 12px auxiliary 后门） ----
  forEachBelowFloorCandidate($, slideSize, strictFontFloor, ({ $el, explicitPx, isHeading, floor }) => {
    violations.push({
      code: 'font-below-floor',
      severity: 'error',
      detail: `${elementLocator($el)} 显式字号 ${explicitPx}px，低于当前画布${isHeading ? '标题' : '正文'}下限 ${floor}px`,
      fix: `把该文字提高到至少 ${floor}px；内容放不下时先精简文案或更换构图，不要缩小到投影不可读，更不要试图用 auxiliary/small 绕过`
    })
  })

  // ---- Rule 4: Web UI 倾向与装饰胶囊堆砌 ----
  const interactiveCount = $('nav,input,select,textarea,form,button,[role="button"],[role="tab"]').length
  if (interactiveCount > 0) {
    violations.push({
      code: 'interactive-ui-controls',
      severity: anti?.forbidWebUiClutter && !options.preserveTemplateLayout ? 'error' : 'warn',
      detail: `检测到 ${interactiveCount} 个导航、按钮、表单或交互控件，页面被写成了网页控件而非原生演示画面`,
      fix: '移除 <nav>/<button>/<input>/<form>/role="tab" 等伪网页控件，改为静态文字、图形或原生 PPT 模块'
    })
  }

  if (anti?.forbidWebUiClutter && !options.preserveTemplateLayout) {
    const pillBadgeCount = $('[class]')
      .toArray()
      .filter((node) => {
        const $node = $(node)
        if ($node.closest('script,style,svg,canvas,table').length > 0) return false
        const cls = $node.attr('class') || ''
        if (!/(?:^|\s)rounded-full(?:\s|$)/.test(cls)) return false
        if (looksLikeIconBacking(cls)) return false
        const text = $node.text().replace(/\s+/g, ' ').trim()
        return text.length >= 2 && text.length <= 24 && $node.children().length <= 1
      }).length
    if (pillBadgeCount >= 6) {
      violations.push({
        code: 'anti-habit-web-ui-clutter',
        severity: 'error',
        detail: `检测到 ${pillBadgeCount} 个圆角胶囊标签堆砌，页面视觉噪点过高`,
        fix: '删除装饰性胶囊标签，把核心信息直接融入标题、指标或结构化正文模块（整页胶囊数控制在 0-3 个以内）'
      })
    }
  }

  const cardLikeCount = $('[class]').toArray().filter((node) => {
    const cls = $(node).attr('class') || ''
    return /(?:^|\s)(?:card|panel|tile)(?:\s|$)|rounded-(?:xl|2xl|3xl)[\s\S]*(?:shadow|border)|(?:shadow|border)[\s\S]*rounded-(?:xl|2xl|3xl)/i.test(
      cls
    )
  }).length
  if (cardLikeCount >= 6) {
    violations.push({
      code: 'card-wall-density',
      severity: 'warn',
      detail: `检测到 ${cardLikeCount} 个卡片式容器，页面可能退化为 dashboard、bento 或功能卡片墙`,
      fix: '重新确定一个主结论和主视觉，把次要内容压缩为 0–2 个支撑区；只有确实并列的信息才保留同组卡片'
    })
  }

  // ---- Rule 5: under-fill 孤儿页（极保守兜底，prompt 主力管一般情况）----
  // 只在「文本极少 + 无任何主体视觉」同时满足时触发，避免误伤章节扉页/金句页/
  // 图表页/目录页（它们要么有大字号主体，要么有图/图表/列表，文本量也够）。
  const $content = $('main[data-role="content"]')
  if ($content.length > 0) {
    const contentText = $content.text().replace(/\s+/g, '')
    const hasLargeText =
      /(?:^|\s)text-(5xl|6xl|7xl|8xl|9xl)(?:\s|$)/.test($content.attr('class') || '') ||
      $content.find('[class],[style]').toArray().some((node) => {
        const $n = $(node)
        const c = $n.attr('class') || ''
        if (/(?:^|\s)text-(5xl|6xl|7xl|8xl|9xl)(?:\s|$)/.test(c)) return true
        const explicitPx = parseExplicitFontSizePx(c, $n.attr('style'))
        return explicitPx !== null && explicitPx >= 48
      })
    const hasVisualSubject =
      $content.find('svg').length > 0 ||
      $content.find('img').length > 0 ||
      $content.find('[data-role="image-placeholder"]').length > 0 ||
      $content.find('[data-chart], [data-ppt-chart]').length > 0 ||
      /PPT\.createChart|@ppt-chart-height=/.test($content.html() || '')
    // 文本极少（< 80 字符去空白）、无大字号主体、无视觉主体 → 极可能是填不满的孤页
    if (contentText.length < 80 && !hasLargeText && !hasVisualSubject) {
      violations.push({
        code: 'under-fill-orphan',
        severity: 'error',
        detail: `内容区文本仅 ${contentText.length} 字符，且无大字号主体（text-5xl+）、无图表/图像/SVG 等视觉主体，疑似填不满的孤页`,
        fix: '内容不足以撑满画布时必须主动扩充：放大主体（hero 数字/图表占满 zone）、补 evidence rail（1-2 张支撑卡片/指标）、加视觉锚点（图示/时间线/对比），或扩展论点（背景/对比/启示）。不要交半空的内容页'
      })
    }
  }

  // ---- Rule 6: 未知图标 id（data-icon 引用了全集里没有的 id，替换器已保留原样）----
  $('[data-icon]').each((_i, el) => {
    const $el = $(el)
    const id = ($el.attr('data-icon') || '').trim()
    const tagName = String($el.prop('tagName') || '').toLowerCase()
    if (!id || tagName !== 'svg') {
      violations.push({
        code: 'unknown-icon-id',
        severity: 'error',
        detail: !id
          ? '图标引用缺少 data-icon id。'
          : `图标 id "${id}" 使用在 <${tagName || 'unknown'}> 上，data-icon 只能用于 <svg>。`,
        fix: !id
          ? '填写有效图标 id，或删除这个空图标；不确定时调用 search_icons。'
          : `改为 <svg data-icon="${id}" class="..."></svg>，不要把 data-icon 写在 div/span 等标签上。`
      })
      return
    }
    if (id && !isKnownIconId(id)) {
      // I-9：错误信息必须带可执行的候选——只说"未知 id"模型重试会原样重写
      // （实测 graduation 重试三次全部失败）。优先给唯一前缀纠正，其次列模糊搜索候选。
      const closeId = resolveCloseIconId(id)
      const suggestions =
        closeId !== null
          ? [closeId]
          : searchIcons(id, 5)
              .map((item) => item.id)
              .filter(Boolean)
      const suggestionText =
        suggestions.length > 0 ? `可改用：${suggestions.join('、')}` : '调用 search_icons 工具查正确 id'
      violations.push({
        code: 'unknown-icon-id',
        severity: 'error',
        detail: `未知图标 id "${id}"，不在可用图标库中（拼写错误？）`,
        fix: `把 data-icon="${id}" 改成正确 id；${suggestionText}`
      })
    }
  })

  // ---- Rules 7-11: 统一「PPT 陋习清零」硬门禁 ----
  if (anti && !options.preserveTemplateLayout) {
    // Rule 7: 严禁各种底部小字（页脚/页码/版权/汇报人/底部来源/注释）
    if (anti.forbidFooterMicroText) {
      const explicitFooters = $(AUXILIARY_SELECTOR)
        .toArray()
        .filter((node) => {
          const $node = $(node)
          if ($node.closest('script,style,svg,canvas,table').length > 0) return false
          return $node.text().replace(/\s+/g, ' ').trim().length > 0
        })
      if (explicitFooters.length > 0) {
        const sample = $(explicitFooters[0]).text().replace(/\s+/g, ' ').trim().slice(0, 48)
        violations.push({
          code: 'anti-habit-footer-microtext',
          severity: 'error',
          detail: `检测到禁止的页脚/辅助小字元素 ${elementLocator($(explicitFooters[0]))}（“${sample}”）`,
          fix: '彻底删除 <footer>/<small>/<figcaption> 及所有页脚、页码、版权、来源注释小字，保持页面底部干净留白'
        })
      } else {
        // 检测未用 <footer> 标签但具有明显页脚/来源/页码特征的短文本块
        let footerMicroHit: { locator: string; text: string } | null = null
        $('p,span,div').each((_i, el) => {
          if (footerMicroHit) return
          if (exemptNodes.has(el)) return
          const $el = $(el)
          if ($el.closest('script,style,svg,canvas,table,.katex').length > 0) return
          if ($el.children('p,div,section,article,ul,ol,table,canvas,svg').length > 0) return
          const text = $el.text().replace(/\s+/g, ' ').trim()
          if (!text || text.length > 90) return
          const cls = $el.attr('class') || ''
          const style = $el.attr('style') || ''
          const explicitPx = parseExplicitFontSizePx(cls, style)
          const hasFooterText = FOOTER_MICROTEXT_PATTERN.test(text)
          const hasBottomHint =
            /(?:^|\s)(?:bottom-0|bottom-1|bottom-2|bottom-3|bottom-4|bottom-5|bottom-6|bottom-8|mt-auto|border-t)(?:\s|$)/.test(
              cls
            ) || /(?:bottom\s*:\s*\d|border-top\s*:)/i.test(style)
          if (hasFooterText || (hasBottomHint && explicitPx !== null && explicitPx <= 16)) {
            footerMicroHit = { locator: elementLocator($el), text: text.slice(0, 48) }
          }
        })
        if (footerMicroHit) {
          const hit = footerMicroHit as { locator: string; text: string }
          violations.push({
            code: 'anti-habit-footer-microtext',
            severity: 'error',
            detail: `检测到底部小字/页码/来源标注 ${hit.locator}（“${hit.text}”）`,
            fix: '删除页面底部的页码、日期、汇报人、版权、来源或细线微缩文字；必要来源请移至演讲备注或专门参考页'
          })
        }
      }
    }

    // Rule 8: 严禁主标题下加小字/副标题（受 allowCoverSubtitle 控制）
    const isCoverPage = isCoverOrDividerIntent(options.layoutIntent)
    const allowSubtitleHere = isCoverPage && anti.allowCoverSubtitle
    if (anti.forbidTitleSubtext && !allowSubtitleHere) {
      const explicitSubtitles = $('[data-role="subtitle"],[data-ppt-text-role="subtitle"]')
        .toArray()
        .filter((node) => $(node).text().replace(/\s+/g, ' ').trim().length > 0)
      if (explicitSubtitles.length > 0) {
        const sample = $(explicitSubtitles[0]).text().replace(/\s+/g, ' ').trim().slice(0, 48)
        violations.push({
          code: 'anti-habit-title-subtext',
          severity: 'error',
          detail: `检测到禁止的主标题下副标题 ${elementLocator($(explicitSubtitles[0]))}（“${sample}”）`,
          fix: '删除主标题下方的副标题、导语或英文翻译小字，用主标题直接表达本页核心结论'
        })
      } else {
        // 检查 <header> / [data-role="title"] 内紧随 h1 后的附加小字段落
        const $titleHeading = $('header h1, [data-role="title"] h1, [data-block-id="title"] h1').first()
        if ($titleHeading.length > 0) {
          const $next = $titleHeading.nextAll('p,span,div').first()
          if ($next.length > 0 && !exemptNodes.has($next[0]) && $next.children('article,section,ul,ol,table,canvas,svg').length === 0) {
            const subText = $next.text().replace(/\s+/g, ' ').trim()
            const subPx = parseExplicitFontSizePx($next.attr('class'), $next.attr('style'))
            const titlePx =
              parseExplicitFontSizePx($titleHeading.attr('class'), $titleHeading.attr('style')) ?? 44
            if (
              subText.length > 0 &&
              subText.length <= 95 &&
              (subPx === null || subPx <= Math.round(titlePx * 0.65))
            ) {
              violations.push({
                code: 'anti-habit-title-subtext',
                severity: 'error',
                detail: `主标题 <h1> 下方存在多余小字/副标题 ${elementLocator($next)}（“${subText.slice(0, 48)}”）`,
                fix: '删除紧跟在 <h1> 下方的副标题、英文翻译或解释性小字；如有重要信息，请融入主标题或正文模块'
              })
            }
          }
        }
      }
    }

    // Rule 9: 严禁主标题上方加眉标/英文小标签
    if (anti.forbidTitleKicker) {
      const explicitKickers = $(
        '[data-role="kicker"],[data-role="eyebrow"],[data-ppt-text-role="kicker"]'
      )
        .toArray()
        .filter((node) => $(node).text().replace(/\s+/g, ' ').trim().length > 0)
      if (explicitKickers.length > 0) {
        const sample = $(explicitKickers[0]).text().replace(/\s+/g, ' ').trim().slice(0, 40)
        violations.push({
          code: 'anti-habit-title-kicker',
          severity: 'error',
          detail: `检测到禁止的标题上方眉标 ${elementLocator($(explicitKickers[0]))}（“${sample}”）`,
          fix: '删除标题上方的眉标（kicker/eyebrow）、PART 编号或英文小标签，直接以主标题作为视觉起点'
        })
      } else {
        const $h1 = $('h1').first()
        if ($h1.length > 0) {
          const $prev = $h1.prevAll('p,span,div').first()
          if ($prev.length > 0 && !exemptNodes.has($prev[0]) && $prev.children('svg,img,canvas,table').length === 0) {
            const prevText = $prev.text().replace(/\s+/g, ' ').trim()
            const prevCls = $prev.attr('class') || ''
            const looksLikeKicker =
              prevText.length > 0 &&
              prevText.length <= 42 &&
              (KICKER_TEXT_PATTERN.test(prevText) ||
                /(?:^|\s)(?:uppercase|tracking-widest|tracking-wider|rounded-full)(?:\s|$)/.test(
                  prevCls
                ))
            if (looksLikeKicker) {
              violations.push({
                code: 'anti-habit-title-kicker',
                severity: 'error',
                detail: `主标题上方存在多余眉标/英文标签 ${elementLocator($prev)}（“${prevText}”）`,
                fix: '删除 <h1> 上方的眉标、PART/SECTION 编号标签或装饰胶囊，让主标题干净居中/左对齐起笔'
              })
            }
          }
        }
      }
    }

    // Rule 10: 严禁模块小标题下再加微缩英文副标或灰色小字说明
    if (anti.forbidModuleSubtext) {
      let moduleSubHit: { locator: string; text: string } | null = null
      $('h2,h3,h4').each((_i, heading) => {
        if (moduleSubHit) return
        const $h = $(heading)
        if ($h.closest('header,[data-role="title"],table').length > 0) return
        const $next = $h.next('p,span,div')
        if ($next.length === 0 || exemptNodes.has($next[0]) || $next.children().length > 0) return
        const text = $next.text().replace(/\s+/g, ' ').trim()
        if (!text || text.length > 48) return
        const cls = $next.attr('class') || ''
        const px = parseExplicitFontSizePx(cls, $next.attr('style'))
        const isTinyOrEnglishMicroTag =
          (px !== null && px <= 16) ||
          (/^[A-Za-z0-9\s&/_-]{3,42}$/.test(text) &&
            /(?:uppercase|tracking-|opacity-|text-xs|text-sm|text-\[1[0-6]px\])/.test(cls))
        if (isTinyOrEnglishMicroTag) {
          moduleSubHit = { locator: elementLocator($next), text }
        }
      })
      if (moduleSubHit) {
        const hit = moduleSubHit as { locator: string; text: string }
        violations.push({
          code: 'anti-habit-module-subtext',
          severity: 'error',
          detail: `模块小标题下方存在微缩副标/英文装饰小字 ${hit.locator}（“${hit.text}”）`,
          fix: '删除卡片或模块小标题下方的微缩英文翻译或灰色装饰副标，直接呈现 ≥18px 的正文要点'
        })
      }
    }

    // Rule 11: 严禁底部总结横条
    if (anti.forbidBottomTakeawayBar && rules.summaryLineMode === 'off') {
      const takeawayEls = $(BOTTOM_TAKEAWAY_SELECTOR)
        .toArray()
        .filter((node) => $(node).text().replace(/\s+/g, ' ').trim().length > 0)
      if (takeawayEls.length > 0) {
        const sample = $(takeawayEls[0]).text().replace(/\s+/g, ' ').trim().slice(0, 48)
        violations.push({
          code: 'anti-habit-bottom-takeaway',
          severity: 'error',
          detail: `检测到禁止的底部总结横条 ${elementLocator($(takeawayEls[0]))}（“${sample}”）`,
          fix: '删除底部总结/结论横条，将核心结论提炼到主标题中并释放底部留白'
        })
      }
    }
  }

  // ---- Rule 12: 静态盒模型横向越界风险（w-full + 正左外边距/位移必冲出画布右侧） ----
  if (!options.preserveTemplateLayout) {
    $('[class]').each((_i, el) => {
      const $el = $(el)
      if ($el.closest('script,style,svg,canvas').length > 0) return
      const cls = $el.attr('class') || ''
      const isFullWidth = /(?:^|\s)(?:w-full|w-\[100%\])(?:\s|$)/.test(cls)
      if (!isFullWidth) return
      const isPositionedDecorative = /(?:^|\s)(?:absolute|fixed)(?:\s|$)/.test(cls)
      if (isPositionedDecorative) return
      const positiveShiftMatch =
        /(?:^|\s)(ml-\[\d+(?:\.\d+)?(?:%|px|rem)\]|ml-(?:[4-9]|[1-9]\d+)|translate-x-\[?\d+)/.exec(
          cls
        )
      if (positiveShiftMatch) {
        violations.push({
          code: 'box-horizontal-overflow-risk',
          severity: 'error',
          detail: `${elementLocator($el)} 同时使用了 w-full 与正左偏移 ${positiveShiftMatch[1]}，总宽度超过 100% 会冲出画布右边缘`,
          fix: '移除 w-full 或改用缩减宽度（如 w-[84%] ml-auto）或父容器 pl-* + flex-1 min-w-0，严禁 w-full 与正 ml-*/translate-x-* 混用'
        })
      }
    })
  }

  return violations
}

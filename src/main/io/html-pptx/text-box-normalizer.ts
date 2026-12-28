import type { HtmlToPptxTextBox } from '@arcsin1/html2pptx'
import type { PptxExportLayout } from './static-background'

export interface LeadingWhitespaceOffset {
  rawXIn: number
  rawYIn: number
  rawWIn: number
  rawHIn: number
  deltaXIn: number
  trimmedText: string
}

export interface TextBoxNormalizationResult {
  texts: HtmlToPptxTextBox[]
  normalizedCount: number
}

type ExtendedTextBox = HtmlToPptxTextBox & {
  rotate?: number
  rotation?: number
  valign?: string
  verticalAlign?: string
  align?: string
}

const getRunFontSize = (run: NonNullable<HtmlToPptxTextBox['runs']>[number]): number => {
  const legacyOptions = (run as { options?: { fontSize?: number } }).options
  return run.fontSize ?? legacyOptions?.fontSize ?? 0
}

const isSingleLineTopAlignedEligible = (box: ExtendedTextBox): boolean =>
  box.wrap === false &&
  !/[\r\n\u2028\u2029]/u.test(box.text) &&
  !box.rotate &&
  !box.rotation &&
  ['top', 't'].includes(box.valign ?? box.verticalAlign ?? 'top') &&
  !(box.runs ?? []).some((run) => /[\r\n\u2028\u2029]/u.test(run.text ?? ''))

/**
 * Build a browser script that measures leading whitespace width for single-line,
 * left-aligned, horizontal LTR extracted text elements whose text starts with
 * leading whitespace (e.g. `&nbsp;&nbsp;TOPS`).
 *
 * Upstream @arcsin1/html2pptx anchors `x` to the untrimmed element left edge while
 * trimming leading whitespace out of `text`, shifting the visible glyphs left by
 * the trimmed whitespace width. Measuring the exact DOM Range offset between the
 * untrimmed text node start and its first non-whitespace character restores exact
 * Chromium horizontal alignment without affecting elements without leading spaces.
 */
export function buildCollectLeadingWhitespaceOffsetsScript(layout: PptxExportLayout): string {
  const { slideWidthIn, slideHeightIn, captureWidthPx, captureHeightPx } = layout
  if (![slideWidthIn, slideHeightIn, captureWidthPx, captureHeightPx].every((v) => Number.isFinite(v) && v > 0)) {
    throw new RangeError('Invalid PPTX export layout for leading whitespace measurement')
  }
  return String.raw`(() => {
  const root = document.querySelector('.ppt-page-root') || document.body
  const rootRect = root.getBoundingClientRect()
  const out = []
  if (!rootRect.width || !rootRect.height) return out
  const sx = ${slideWidthIn} / (rootRect.width || ${captureWidthPx})
  const sy = ${slideHeightIn} / (rootRect.height || ${captureHeightPx})
  for (const el of root.querySelectorAll('[data-pptx-extracted-text]')) {
    const node = el.firstChild
    const style = getComputedStyle(el)
    if (
      el.childNodes.length !== 1 ||
      node?.nodeType !== 3 ||
      !/^\s+\S/u.test(node.data) ||
      /[\r\n\u2028\u2029]/u.test(node.data) ||
      style.direction !== 'ltr' ||
      style.writingMode !== 'horizontal-tb' ||
      !['left', 'start'].includes(style.textAlign) ||
      style.transform !== 'none' ||
      style.visibility !== 'visible' ||
      parseFloat(style.textIndent) !== 0
    ) {
      continue
    }
    const range = document.createRange()
    range.selectNodeContents(node)
    if (range.getClientRects().length !== 1) continue
    const rawRect = range.getBoundingClientRect()
    const firstNonWsIdx = node.data.search(/\S/u)
    if (
      firstNonWsIdx <= 0 ||
      !rawRect.width ||
      !rawRect.height ||
      Math.abs(el.getBoundingClientRect().left - rawRect.left) > 0.5
    ) {
      continue
    }
    const codePoint = node.data.codePointAt(firstNonWsIdx) || 0
    range.setStart(node, firstNonWsIdx)
    range.setEnd(node, firstNonWsIdx + (codePoint > 0xffff ? 2 : 1))
    const firstGlyphRect = range.getBoundingClientRect()
    const deltaXIn = (firstGlyphRect.left - rawRect.left) * sx
    if (deltaXIn > 0.005 && deltaXIn < rawRect.width * sx) {
      out.push({
        rawXIn: (rawRect.left - rootRect.left) * sx,
        rawYIn: (rawRect.top - rootRect.top) * sy,
        rawWIn: rawRect.width * sx,
        rawHIn: rawRect.height * sy,
        deltaXIn,
        trimmedText: node.data.trim()
      })
    }
  }
  return out
})()`
}

export const COLLECT_LEADING_WHITESPACE_OFFSETS_SCRIPT =
  buildCollectLeadingWhitespaceOffsetsScript({
    captureWidthPx: 1600,
    captureHeightPx: 900,
    slideWidthIn: 40 / 3,
    slideHeightIn: 7.5
  })

/**
 * Remove abnormally inflated fixed `<a:lnSpc><a:spcPts/></a:lnSpc>` from single-line
 * non-wrapping text boxes (e.g. a smaller inline unit `<span>` inheriting a larger
 * parent paragraph's `line-height`).
 *
 * Verified empirically in Microsoft PowerPoint COM: when a single-line box has a fixed
 * `lineSpacing` both > 1.5x its largest font size and taller than the box itself,
 * PowerPoint pushes the single line downward past the baseline. Omitting `lineSpacing`
 * restores exact baseline alignment without disturbing normal text boxes.
 */
export function normalizePptxTextBoxes(
  texts: readonly HtmlToPptxTextBox[]
): TextBoxNormalizationResult {
  let normalizedCount = 0
  const result: HtmlToPptxTextBox[] = texts.map((rawBox) => {
    const box = rawBox as ExtendedTextBox
    const maxFontSize =
      box.runs && box.runs.length > 0
        ? box.runs.reduce((max, run) => Math.max(max, getRunFontSize(run) || box.fontSize), 0)
        : box.fontSize
    const spacing = box.lineSpacing ?? 0
    if (
      !isSingleLineTopAlignedEligible(box) ||
      !Number.isFinite(spacing) ||
      !(maxFontSize > 0 && box.h > 0 && spacing > 0 && spacing > maxFontSize * 1.5 && spacing > box.h * 72)
    ) {
      return rawBox
    }
    const copy = Object.assign({}, rawBox)
    delete copy.lineSpacing
    normalizedCount += 1
    return copy
  })

  return { texts: result, normalizedCount }
}

/**
 * Advance `x` (and tighten `w`) on single-line, left-aligned text boxes whose DOM
 * text node had leading whitespace trimmed by html2pptx without advancing `x`.
 * Strictly requires a 1-to-1 unique match and is idempotent against already-shifted boxes.
 */
export function applyLeadingWhitespaceOffsets(
  texts: readonly HtmlToPptxTextBox[],
  offsets: readonly LeadingWhitespaceOffset[],
  layout: PptxExportLayout
): TextBoxNormalizationResult {
  if (offsets.length === 0 || texts.length === 0) {
    return { texts: [...texts], normalizedCount: 0 }
  }

  const pxIn = layout.slideWidthIn / layout.captureWidthPx
  const pyIn = layout.slideHeightIn / layout.captureHeightPx
  let normalizedCount = 0

  const matches = (box: ExtendedTextBox, offset: LeadingWhitespaceOffset): boolean =>
    isSingleLineTopAlignedEligible(box) &&
    ['left', 'l', 'start'].includes(box.align ?? 'left') &&
    box.text === offset.trimmedText &&
    offset.deltaXIn > 0.005 &&
    offset.deltaXIn < offset.rawWIn &&
    box.w > offset.deltaXIn &&
    Math.abs(box.x - offset.rawXIn) < Math.min(pxIn * 2.5, offset.deltaXIn * 0.45) &&
    Math.abs(box.y - offset.rawYIn) < Math.max(pyIn * 3, offset.rawHIn * 0.35) &&
    Math.abs(box.w - offset.rawWIn) < Math.max(pxIn * 10, offset.rawWIn * 0.45) &&
    Math.abs(box.h - offset.rawHIn) < Math.max(pyIn * 5, offset.rawHIn * 0.55)

  const result: HtmlToPptxTextBox[] = texts.map((rawBox) => {
    const box = rawBox as ExtendedTextBox
    const matchingOffsets = offsets.filter((offset) => matches(box, offset))
    const target = matchingOffsets[0]
    if (
      !target ||
      matchingOffsets.length !== 1 ||
      texts.filter((candidate) => matches(candidate as ExtendedTextBox, target)).length !== 1
    ) {
      return rawBox
    }
    normalizedCount += 1
    return Object.assign({}, rawBox, {
      x: rawBox.x + target.deltaXIn,
      w: Math.max(0.08, rawBox.w - target.deltaXIn)
    })
  })

  return { texts: result, normalizedCount }
}

import * as cheerio from 'cheerio'
import log from '@server/logger'
import { getIconInner, getIconRootAttrs, getIconViewBox, resolveCloseIconId } from './icon-registry'

const SAFE_ROOT_ATTRIBUTES = new Set([
  'class',
  'style',
  'id',
  'role',
  'tabindex',
  'focusable',
  'width',
  'height',
  'x',
  'y',
  'preserveaspectratio',
  'opacity',
  'transform',
  'vector-effect',
  'color'
])

const UNSAFE_STYLE_VALUE =
  /(?:url\s*\(|expression\s*\(|@import|javascript\s*:|behavior\s*:|-moz-binding)/i

const isSafeRootAttribute = (name: string, value: string): boolean => {
  const normalized = name.toLowerCase()
  if (normalized === 'style') return !UNSAFE_STYLE_VALUE.test(value)
  return (
    SAFE_ROOT_ATTRIBUTES.has(normalized) ||
    normalized.startsWith('aria-') ||
    normalized === 'data-motion' ||
    normalized === 'data-anim' ||
    normalized.startsWith('data-anim-')
  )
}

const DEFAULT_ICON_SIZE_PX = 24

const parseTailwindSizePx = (classAttr: string | undefined, axis: 'w' | 'h'): number | null => {
  if (!classAttr) return null
  const tokens = classAttr.split(/\s+/).filter(Boolean)
  for (let i = tokens.length - 1; i >= 0; i -= 1) {
    const base = tokens[i].split(':').pop() || tokens[i]
    const arbitrary = new RegExp(`^(?:${axis}|size)-\\[(\\d+(?:\\.\\d+)?)(px|rem)?\\]$`).exec(base)
    if (arbitrary) {
      const value = Number.parseFloat(arbitrary[1])
      if (Number.isFinite(value) && value > 0) {
        return Math.round(arbitrary[2] === 'rem' ? value * 16 : value)
      }
    }
    const scale = new RegExp(`^(?:${axis}|size)-(\\d+(?:\\.5)?)$`).exec(base)
    if (scale) {
      const value = Number.parseFloat(scale[1])
      if (Number.isFinite(value) && value > 0) {
        return Math.round(value * 4)
      }
    }
  }
  return null
}

const parseInlineSizePx = (styleAttr: string | undefined, prop: 'width' | 'height'): number | null => {
  if (!styleAttr) return null
  const match = new RegExp(`(?:^|;)\\s*${prop}\\s*:\\s*(\\d+(?:\\.\\d+)?)(px|rem)?`, 'i').exec(
    styleAttr
  )
  if (!match) return null
  const value = Number.parseFloat(match[1])
  if (!Number.isFinite(value) || value <= 0) return null
  return Math.round((match[2] || '').toLowerCase() === 'rem' ? value * 16 : value)
}

const hasAnyCssSizing = (classAttr: string | undefined, styleAttr: string | undefined): boolean => {
  if (parseTailwindSizePx(classAttr, 'w') !== null || parseTailwindSizePx(classAttr, 'h') !== null) {
    return true
  }
  if (parseInlineSizePx(styleAttr, 'width') !== null || parseInlineSizePx(styleAttr, 'height') !== null) {
    return true
  }
  return /(?:^|\s)(?:[a-z0-9-]+:)?(?:w|h|size)-/i.test(classAttr || '')
}

/**
 * 把 HTML 里的 `data-icon="id"` 引用替换成真实 lucide SVG inner markup。
 *
 * - 已知 id：保留原 class/style，注入 viewBox + strokeAttrs，塞 inner，移除 data-icon → 完整 svg
 * - 未知 id：保留原样（不替换），收集到 unknownIds（校验由 page-quality-validator 做）
 *
 * 替换器只做转换、不抛错；校验分层在 validator，符合现有 harness 设计。
 */
export function replaceDataIcons(html: string): { html: string; unknownIds: string[] } {
  // 快速跳过：绝大多数页不含图标引用，避免无谓的 cheerio 解析
  if (!html.includes('data-icon')) return { html, unknownIds: [] }

  const $ = cheerio.load(html, { scriptingEnabled: false })
  const unknownIds: string[] = []
  const viewBox = getIconViewBox()

  const applyTrustedIcon = ($el: cheerio.Cheerio<any>, resolvedId: string, inner: string): void => {
    for (const [name, value] of Object.entries($el.attr() || {})) {
      if (name.toLowerCase() === 'data-icon') continue
      if (!isSafeRootAttribute(name, value)) $el.removeAttr(name)
    }
    $el.attr('viewBox', viewBox)
    const rootAttrs = getIconRootAttrs(resolvedId)
    const trustedSvg = cheerio.load(`<svg ${rootAttrs}></svg>`, {
      scriptingEnabled: false
    })('svg')
    for (const [name, value] of Object.entries(trustedSvg.attr() || {})) {
      $el.attr(name, value)
    }

    // Chromium SVG layout ignores CSS width/height classes (e.g. Tailwind w-8 h-8) on an <svg>
    // nested inside another <svg> unless explicit width/height SVG attributes are set, causing
    // icons to blow up to 100% of the parent diagram viewBox. Also guard bare HTML <svg> icons
    // with zero sizing so they don't fall back to the 300x150 default replaced element box.
    const isNestedInSvg = $el.parents('svg').length > 0
    const classAttr = $el.attr('class')
    const styleAttr = $el.attr('style')
    const hasWidthAttr = Boolean(($el.attr('width') || '').trim())
    const hasHeightAttr = Boolean(($el.attr('height') || '').trim())
    if (isNestedInSvg || (!hasWidthAttr && !hasHeightAttr && !hasAnyCssSizing(classAttr, styleAttr))) {
      const parsedW = parseTailwindSizePx(classAttr, 'w') ?? parseInlineSizePx(styleAttr, 'width')
      const parsedH = parseTailwindSizePx(classAttr, 'h') ?? parseInlineSizePx(styleAttr, 'height')
      const resolvedW = parsedW ?? parsedH ?? DEFAULT_ICON_SIZE_PX
      const resolvedH = parsedH ?? parsedW ?? DEFAULT_ICON_SIZE_PX
      if (!hasWidthAttr) $el.attr('width', String(resolvedW))
      if (!hasHeightAttr) $el.attr('height', String(resolvedH))
    }

    $el.html(inner)
    $el.removeAttr('data-icon')
  }

  $('[data-icon]').each((_index, el) => {
    const $el = $(el)
    const id = ($el.attr('data-icon') || '').trim()
    if (!id) {
      if (!unknownIds.includes('(empty)')) unknownIds.push('(empty)')
      return
    }
    const tagName = String($el.prop('tagName') || '').toLowerCase()
    if (tagName !== 'svg') {
      if (!unknownIds.includes(id)) unknownIds.push(id)
      return
    }
    const inner = getIconInner(id)
    if (inner === null) {
      const closeId = resolveCloseIconId(id)
      if (closeId !== null) {
        const closeInner = getIconInner(closeId)
        if (closeInner !== null) {
          log.info('[page-writer] corrected unknown icon id to unique prefix match', {
            from: id,
            to: closeId
          })
          applyTrustedIcon($el, closeId, closeInner)
          return
        }
      }
      if (!unknownIds.includes(id)) unknownIds.push(id)
      return
    }
    applyTrustedIcon($el, id, inner)
  })

  return { html: $.html(), unknownIds }
}

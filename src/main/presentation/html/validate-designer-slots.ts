/**
 * 模块 B · DesignerPolicy 语义槽位校验器
 *
 * 无 designerPolicy 时直接返回空集合。
 * 只有通过完整语义校验的 logo、presenter、chapter、badge 获得豁免。
 * 普通 title、body、panel、hero 等节点仍接受原有页面质量规则。
 *
 * 页面质量门禁接入时应使用与本函数相同的 Cheerio 实例，
 * 并且仅在 Rule 7–10 中通过 exemptNodes.has(node) 判断豁免。
 *
 * 本文件提供校验及豁免集合，未修改第五个文件 page-quality-validator.ts。
 */

import type * as cheerio from 'cheerio'
import type { AnyNode } from 'domhandler'
import {
  ASSET_ROLES,
  SLOT_ROLES,
  CANVAS_WIDTH,
  CANVAS_HEIGHT,
  validateDesignerPolicy
} from '@shared/designer/schema'
import type { DesignerValidationContext } from '@shared/designer/types'
import type { QualityViolation } from './page-quality-validator'

export interface DesignerSlotValidationResult {
  exemptNodes: Set<AnyNode>
  violations: QualityViolation[]
}

const SEMANTIC_ROLES = [
  'logo',
  'presenter',
  'chapter',
  'badge'
] as const

const SAFE_SLOT_ID = /^[a-z0-9][a-z0-9_-]{0,63}$/i

const CHAPTER_PATTERN =
  /^(?:\d{1,3}|第[零〇一二三四五六七八九十百两\d]+[章部节篇]|(?:chapter|part)[\s.]+\d{1,3})$/i

const FOOTER_PATTERN =
  /©|版权|著作权|版权所有|保留所有权利|来源|出处|参考资料|参考文献|免责声明|仅供参考|不构成|页码|第?[\d一二三四五六七八九十百]+页|copyright|allrightsreserved|sources?|references?|disclaimer|page\d|^[-—·]?(?:p\.?)?\d+(?:[/／]\d+)?[-—·]?$/i

const FORBIDDEN_ANCESTORS = [
  '[data-designer-slot]',
  'footer',
  '.footer',
  '[role="contentinfo"]',
  'small',
  'figcaption',
  'script',
  'style',
  'svg',
  'canvas',
  'table',
  'template',
  '[hidden]'
].join(',')

const FORBIDDEN_STYLE_PROPERTY =
  /^(?:inset|margin|padding|translate|scale|rotate|transform|zoom|offset|animation|transition|bottom|right|font$|all$|min-|max-)/

const PIXEL_VALUE = /^(?:\d+(?:\.\d+)?px|0)$/

function normalizeSlotText(value: string): string {
  return value
    .normalize('NFKC')
    .replace(/[\p{Cf}\uFE0F]/gu, '')
    .trim()
}

/**
 * 只解析静态、明确的内联声明。
 * 拒绝重复属性、重要性覆盖和可能改变定位结果的声明。
 */
function parseInlineStyles(
  value: string
): Map<string, string> | undefined {
  const fields = new Map<string, string>()

  for (const part of value.toLowerCase().split(';')) {
    if (!part.trim()) continue

    const separator = part.indexOf(':')

    if (separator < 1) return undefined

    const key = part.slice(0, separator).trim()
    const field = part.slice(separator + 1).trim()

    if (
      !key ||
      !field ||
      fields.has(key) ||
      /[\\!{}]|\/\*/.test(part) ||
      FORBIDDEN_STYLE_PROPERTY.test(key)
    ) {
      return undefined
    }

    fields.set(key, field)
  }

  return fields
}

function readPixel(
  styles: Map<string, string> | undefined,
  name: string
): number {
  const value = styles?.get(name) ?? ''

  return PIXEL_VALUE.test(value) ? Number.parseFloat(value) : Number.NaN
}

function makeViolation(
  id: string,
  role: string,
  reason: string
): QualityViolation {
  return {
    code: 'designer-slot-violation',
    severity: 'error',
    detail: `设计师槽位 ${id || '?'}（${role || '?'}）${reason}`,
    fix: '按原型恢复槽位 ID、角色、数量、位置和字号，删除伪装的页脚、版权、页码、来源或免责声明。'
  }
}

export function validateDesignerSlots(
  $: cheerio.CheerioAPI,
  ctx: DesignerValidationContext
): DesignerSlotValidationResult {
  const exemptNodes = new Set<AnyNode>()
  const violations: QualityViolation[] = []

  const result: DesignerSlotValidationResult = {
    exemptNodes,
    violations
  }

  // 保证无设计师策略的既有路径不增加任何 DOM 遍历或校验行为。
  if (!ctx.designerPolicy) return result

  const policy = validateDesignerPolicy(ctx.designerPolicy)
  const pageRole = ctx.designerPageRole

  const definitions =
    ctx.designerSlots !== undefined
      ? new Map(ctx.designerSlots.map((slot) => [slot.id, slot]))
      : undefined

  const items = $('[data-designer-slot],[data-designer-role]')
    .toArray()
    .map((node) => {
      const element = $(node)

      return {
        node,
        id: element.attr('data-designer-slot') ?? '',
        role: element.attr('data-designer-role') ?? ''
      }
    })

  const idCounts = new Map<string, number>()
  const roleCounts = new Map<string, number>()

  // 先完成全页计数。
  // 同一角色一旦超出上限，该角色的所有节点均不可豁免。
  for (const { id, role } of items) {
    idCounts.set(id, (idCounts.get(id) ?? 0) + 1)
    roleCounts.set(role, (roleCounts.get(role) ?? 0) + 1)
  }

  for (const { node, id, role } of items) {
    const element = $(node)

    const fail = (reason: string): void => {
      violations.push(makeViolation(id, role, reason))
    }

    if (!SAFE_SLOT_ID.test(id)) {
      fail('缺少合法的 data-designer-slot 标识')
      continue
    }

    if (!SLOT_ROLES.some((candidate) => candidate === role)) {
      fail('缺少合法的 data-designer-role 角色')
      continue
    }

    if (idCounts.get(id) !== 1) {
      fail('存在重复的槽位 ID')
      continue
    }

    if (definitions) {
      const definition = definitions.get(id)

      if (!definition) {
        fail('未在当前原型中声明')
        continue
      }

      if (definition.role !== role) {
        fail(`与原型角色 ${definition.role} 不匹配`)
        continue
      }
    } else {
      // 无原型上下文时，禁止以已知角色名冒充另一个角色。
      const reservedMismatch = SLOT_ROLES.some(
        (candidate) => candidate === id && candidate !== role
      )

      if (reservedMismatch) {
        fail('槽位 ID 与声明角色冲突')
        continue
      }
    }

    if (element.parents(FORBIDDEN_ANCESTORS).length > 0) {
      fail('位于页脚、隐藏容器、嵌套槽位或非原生文本容器中')
      continue
    }

    if (
      element.is(
        'footer,small,figcaption,.footer,[role="contentinfo"],[hidden]'
      )
    ) {
      fail('使用了禁止豁免的页脚或辅助元素')
      continue
    }

    const isImage = ASSET_ROLES.some((candidate) => candidate === role)
    const text = normalizeSlotText(element.text())
    const compactText = text.replace(/\s+/g, '')

    if (isImage) {
      if (!element.is('img')) {
        fail('图片槽位必须使用独立的 img 元素')
        continue
      }

      const src = element.attr('src')?.trim()

      if (!src) {
        fail('图片槽位缺少有效图片地址')
        continue
      }

      if (/^(?:javascript|vbscript):/i.test(src)) {
        fail('图片槽位包含不安全地址')
        continue
      }
    } else {
      if (!element.is('div')) {
        fail('文字和面板槽位必须使用原生 div 元素')
        continue
      }

      if (element.children().not('br').length > 0) {
        fail('槽位包含额外的嵌套元素')
        continue
      }

      if (role === 'panel') {
        if (text) {
          fail('面板槽位不得承载文字')
          continue
        }
      } else if (!text) {
        fail('文字槽位为空')
        continue
      }
    }

    const semanticRole = SEMANTIC_ROLES.find(
      (candidate) => candidate === role
    )

    // 普通文字与普通图片只完成身份、标签及绑定结构校验。
    // 不将它们加入 Rule 7–10 的豁免集合。
    if (!semanticRole) continue

    const allowedCount = policy[semanticRole].max
    const actualCount = roleCounts.get(semanticRole) ?? 0

    if (!Number.isInteger(allowedCount) || actualCount > allowedCount) {
      fail(`全页出现 ${actualCount} 次，策略最多允许 ${allowedCount} 次`)
      continue
    }

    const styles = parseInlineStyles(element.attr('style') ?? '')

    if (!styles || styles.get('position') !== 'absolute') {
      fail('必须使用可静态核验的绝对定位和明确的内联样式')
      continue
    }

    const top = readPixel(styles, 'top')
    const left = readPixel(styles, 'left')
    const width = readPixel(styles, 'width')
    const height = readPixel(styles, 'height')
    const fontSize = readPixel(styles, 'font-size')

    if (!Number.isFinite(top)) {
      fail('缺少有效的像素 top 坐标')
      continue
    }

    if (
      styles.has('width') &&
      !(Number.isFinite(width) && width > 0 && width <= CANVAS_WIDTH)
    ) {
      fail('宽度无效或超出画布')
      continue
    }

    if (
      styles.has('height') &&
      !(
        Number.isFinite(height) &&
        height > 0 &&
        top + height <= CANVAS_HEIGHT + 0.001
      )
    ) {
      fail('高度无效或超出画布')
      continue
    }

    if (
      styles.has('left') &&
      !(
        Number.isFinite(left) &&
        left >= 0 &&
        left + (Number.isFinite(width) ? width : 0) <= CANVAS_WIDTH + 0.001
      )
    ) {
      fail('水平位置无效或超出画布')
      continue
    }

    if (
      styles.get('display') === 'none' ||
      styles.get('visibility') === 'hidden' ||
      styles.get('visibility') === 'collapse' ||
      styles.get('opacity') === '0'
    ) {
      fail('隐藏节点不得获得设计师豁免')
      continue
    }

    if (semanticRole !== 'logo') {
      if (
        !Number.isFinite(fontSize) ||
        fontSize < Math.max(18, policy.minFontPx)
      ) {
        fail(`字号不得低于 ${Math.max(18, policy.minFontPx)}px`)
        continue
      }
    }

    switch (semanticRole) {
      case 'logo': {
        const maxWidth = Math.min(
          192,
          CANVAS_WIDTH * policy.logo.maxWidthRatio
        )

        if (top < 0 || top > 96) {
          fail('Logo 必须位于页面顶部 0..96px 区域')
          continue
        }

        if (!Number.isFinite(width) || width <= 0 || width > maxWidth) {
          fail(`Logo 宽度必须大于 0 且不超过 ${maxWidth}px`)
          continue
        }

        if (!Number.isFinite(height) || height <= 0 || height > 90) {
          fail('Logo 高度必须大于 0 且不超过 90px')
          continue
        }

        const alt = normalizeSlotText(element.attr('alt') ?? '')

        if (FOOTER_PATTERN.test(alt.replace(/\s+/g, ''))) {
          fail('Logo 替代文本包含页码、版权或来源信息')
          continue
        }

        break
      }

      case 'presenter': {
        if (pageRole !== 'cover' && pageRole !== 'ending') {
          fail('汇报人仅允许出现在封面页或结束页')
          continue
        }

        if (top < 240 || top > 780) {
          fail('汇报人 top 必须位于 240..780px')
          continue
        }

        if (fontSize < 20 || fontSize > 32) {
          fail('汇报人字号必须位于 20..32px')
          continue
        }

        if (FOOTER_PATTERN.test(compactText)) {
          fail('汇报人槽位不得承载页码、版权、数据来源或免责声明')
          continue
        }

        const className = element.attr('class') ?? ''
        const elementId = element.attr('id') ?? ''

        if (
          /(?:^|[\s_-])(?:footer|copyright|page-number|pagination|disclaimer|source)(?:$|[\s_-])/i.test(
            `${className} ${elementId}`
          )
        ) {
          fail('汇报人槽位使用了页脚或来源标识')
          continue
        }

        break
      }

      case 'chapter': {
        if (pageRole !== 'section' && pageRole !== 'toc') {
          fail('章节编号仅允许出现在章节页或目录页')
          continue
        }

        if (top < 48 || top > 600) {
          fail('章节编号 top 必须位于 48..600px')
          continue
        }

        if (fontSize < 28 || fontSize > 96) {
          fail('章节编号字号必须位于 28..96px')
          continue
        }

        if (!CHAPTER_PATTERN.test(text)) {
          fail('章节槽位仅允许纯编号，例如 01、第一章或 CHAPTER 01')
          continue
        }

        break
      }

      case 'badge': {
        if (pageRole !== 'character') {
          fail('角色标签仅允许出现在角色介绍页')
          continue
        }

        if (top < 120 || top > 760) {
          fail('角色标签 top 必须位于 120..760px')
          continue
        }

        if (fontSize < 18 || fontSize > 28) {
          fail('角色标签字号必须位于 18..28px')
          continue
        }

        if ([...text].length > 12) {
          fail('单个角色标签不得超过 12 个字符')
          continue
        }

        if (FOOTER_PATTERN.test(compactText)) {
          fail('角色标签不得伪装为版权、页码、来源或免责声明')
          continue
        }

        break
      }
    }

    exemptNodes.add(node)
  }

  return result
}

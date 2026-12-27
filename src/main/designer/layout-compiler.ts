/**
 * 模块 B · 确定性版式编译器
 *
 * 12 个原型的位置、角色、尺寸和绑定约束来自经过校验的 Skill JSON。
 * 5 个家族共享同一套编译流程，各自提供独立的矢量装饰语法。
 *
 * 编译器只依赖输入数据，不读取磁盘、不生成随机数、不请求网络。
 * 图片由上游登记器复制到 ./assets/images/<fileName>。
 *
 * 已在内存中使用模拟原型和 DOM 替身检查 12 × 5 组合、
 * 重复编译一致性、A05 竖排、必填槽位与图片裁切。
 * 仓库当前尚无实际 designer-skills 资源包。
 * 真实 html2pptx 裁切、字体度量和最终对象可编辑性仍需导出验证。
 */

import { load } from 'cheerio'
import {
  ASSET_ROLES,
  CANVAS_WIDTH,
  CANVAS_HEIGHT,
  validateComposeDesignerDeckInput,
  validateDesignAssetRecord
} from '@shared/designer/schema'
import type {
  ArchetypeId,
  ArchetypeSlotSpec,
  Box,
  ComposeDesignerDeckInput,
  DesignAssetRecord,
  DesignerSkillBundle,
  HexColor,
  MotifKind,
  PageRole,
  UiFamilyPreset
} from '@shared/designer/types'
import { escapeHtml } from '../presentation/html/escape'
import { validateDesignerSlots } from '../presentation/html/validate-designer-slots'

export interface CompiledDesignerSlide {
  title: string
  html: string
  bg: HexColor
  layoutIntent: string
  pageRole: PageRole
  archetypeId: ArchetypeId
  slots: ArchetypeSlotSpec[]
  contentOutline?: string
  visualFormat?: string
  audienceMove?: string
  layoutId?: string
}

export interface CompiledDesignerDeck {
  slides: CompiledDesignerSlide[]
  usedAssets: DesignAssetRecord[]
  warnings: string[]
}

interface TextBinding {
  slot: ArchetypeSlotSpec
  value: string
}

interface TypesetText {
  px: number
  line: number
  cut: boolean
  body: string
  count: number
}

const CANVAS: Box = [0, 0, CANVAS_WIDTH, CANVAS_HEIGHT]

const LAYER = {
  background: 0,
  shade: 110,
  vignette: 120,
  watermark: 150,
  panel: 300,
  ornament: 350,
  image: 450,
  hero: 600,
  text: 800
} as const

function cleanText(value: string): string {
  return value
    .replace(/\r\n?/g, '\n')
    .replace(
      /[\p{Extended_Pictographic}\p{Regional_Indicator}\p{Emoji_Modifier}\u200D\uFE0F\u20E3\x00-\x08\x0B-\x1F]/gu,
      ''
    )
    .trim()
}

function fontFamily(value: string): string {
  const names = value
    .split(',')
    .map((name) => name.trim().replace(/^['"]|['"]$/g, ''))

  if (
    names.length === 0 ||
    names.some((name) => !/^[\p{L}\p{N} _.-]+$/u.test(name))
  ) {
    throw new Error(`Invalid designer font family: ${value}`)
  }

  return escapeHtml(
    names.map((name) => `'${name}'`).join(',') + ',sans-serif'
  )
}

function relativeLuminance(color: string): number {
  const channels = [1, 3, 5].map((offset) => {
    const value = parseInt(color.slice(offset, offset + 2), 16) / 255

    return value <= 0.04045
      ? value / 12.92
      : ((value + 0.055) / 1.055) ** 2.4
  })

  return (
    channels[0] * 0.2126 +
    channels[1] * 0.7152 +
    channels[2] * 0.0722
  )
}

function readableInk(background: string, preferred: string): string {
  const bg = relativeLuminance(background) + 0.05
  const fg = relativeLuminance(preferred) + 0.05
  const ratio = Math.max(bg / fg, fg / bg)

  if (ratio >= 4.5) return preferred

  return bg > 0.179 ? '#000000' : '#FFFFFF'
}

function cssNumber(value: number): string {
  if (!Number.isFinite(value)) {
    throw new Error('Non-finite designer layout coordinate')
  }

  return String(Math.round(value * 1000) / 1000)
}

function place(box: Box, z: number): string {
  const [x, y, width, height] = box

  return [
    'position:absolute',
    `left:${cssNumber(x)}px`,
    `top:${cssNumber(y)}px`,
    `width:${cssNumber(width)}px`,
    `height:${cssNumber(height)}px`,
    `z-index:${Math.floor(z)}`,
    'box-sizing:border-box',
    'overflow:hidden'
  ].join(';') + ';'
}

function slotAttributes(slot: ArchetypeSlotSpec): string {
  return (
    `data-designer-slot="${escapeHtml(slot.id)}" ` +
    `data-designer-role="${escapeHtml(slot.role)}"`
  )
}

function isImageSlot(slot: ArchetypeSlotSpec): boolean {
  return ASSET_ROLES.some((role) => role === slot.role)
}

function overlap(a: Box, b: Box): boolean {
  return (
    a[0] < b[0] + b[2] &&
    a[0] + a[2] > b[0] &&
    a[1] < b[1] + b[3] &&
    a[1] + a[3] > b[1]
  )
}

function imageLayer(slot: ArchetypeSlotSpec): number {
  if (slot.role === 'background') return LAYER.background + slot.z
  if (slot.role === 'hero') return LAYER.hero + slot.z

  return LAYER.image + slot.z
}

function renderImage(slot: ArchetypeSlotSpec, asset: DesignAssetRecord): string {
  const [x, y, width, height] = slot.box
  const fit = slot.fit ?? (slot.role === 'background' ? 'cover' : 'contain')
  const anchor = slot.anchor ?? 'center'
  const z = imageLayer(slot)

  const horizontal =
    anchor.endsWith('left') ? 0 : anchor.endsWith('right') ? 1 : 0.5

  const vertical =
    anchor.startsWith('top') ? 0 : anchor.startsWith('bottom') ? 1 : 0.5

  const noClamp = slot.role === 'logo' ? '' : 'max-width:none;max-height:none;'
  const image = (box: Box): string => {
    return (
      `<img ${slotAttributes(slot)} ` +
      `alt="" src="./assets/images/${escapeHtml(asset.fileName)}" ` +
      `style="${place(box, z)}${noClamp}display:block">`
    )
  }

  // 对带大面积透明留白的立绘抠图，按 contentBox 紧密缩放并直接按真实坐标定位，
  // 既消除透明边距导致的显小问题，又避免内层裁切框与 PowerPoint 渲染不一致或挤压变形。
  const [cx, cy, cw, ch] = asset.contentBox
  const hasTightAlphaContent =
    slot.role === 'hero' &&
    fit === 'contain' &&
    asset.alpha &&
    cw > 0 &&
    ch > 0 &&
    (cw < asset.width * 0.92 || ch < asset.height * 0.92)

  if (hasTightAlphaContent) {
    const scale = Math.min(width / cw, height / ch)
    const subjW = cw * scale
    const subjH = ch * scale
    const imageWidth = asset.width * scale
    const imageHeight = asset.height * scale
    const left = x + (width - subjW) * horizontal - cx * scale
    const top = y + (height - subjH) * vertical - cy * scale

    return image([left, top, imageWidth, imageHeight])
  }

  const scale =
    fit === 'cover'
      ? Math.max(width / asset.width, height / asset.height)
      : Math.min(width / asset.width, height / asset.height)

  const imageWidth = asset.width * scale
  const imageHeight = asset.height * scale

  const dx = (width - imageWidth) * horizontal
  const dy = (height - imageHeight) * vertical

  if (
    fit === 'contain' ||
    (imageWidth <= width + 0.001 && imageHeight <= height + 0.001)
  ) {
    return image([x + dx, y + dy, imageWidth, imageHeight])
  }

  if (slot.role === 'logo') {
    throw new Error(`Logo slot ${slot.id} must fit without cropping`)
  }

  // cover 使用明确的裁切窗口和按真实比例计算的图片坐标。
  // 不依赖 object-fit、object-position 或 CSS transform。
  return (
    `<div style="${place(slot.box, z)}">` +
    image([dx, dy, imageWidth, imageHeight]) +
    '</div>'
  )
}

function renderPanel(slot: ArchetypeSlotSpec, family: UiFamilyPreset): string {
  const pop = family.id === 'pop-cartoon'
  const airy = family.id === 'airy-romance'

  const radius = family.panelRadiusPx ?? (airy ? 32 : pop ? 24 : 0)
  const borderWidth = pop ? 5 : 1

  const style =
    place(slot.box, LAYER.panel + slot.z) +
    `background:${family.colors.surface};` +
    `opacity:${family.panelOpacity};` +
    `border:${borderWidth}px solid ${family.colors.border};` +
    `border-radius:${radius}px;`

  return `<div ${slotAttributes(slot)} style="${style}"></div>`
}

function renderOrnaments(
  family: UiFamilyPreset,
  maxDecorations: number,
  title?: ArchetypeSlotSpec
): string {
  const { accent, border } = family.colors
  const elements: string[] = []
  const limit = Math.floor(maxDecorations)

  const add = (kind: MotifKind, shape: string): void => {
    if (family.motifs.includes(kind) && elements.length < limit) {
      elements.push(shape)
    }
  }

  const x = Math.max(28, (title?.box[0] ?? 100) - 22)
  const y = Math.min(850, (title?.box[1] ?? 80) + 28)

  const star =
    `<path fill="${accent}" ` +
    `d="M${x} ${y - 14}l3 11 11 3-11 3-3 11-3-11-11-3 11-3Z"/>`

  const corners = [
    [46, 46],
    [1554, 46],
    [46, 854],
    [1554, 854]
  ]
    .map(
      ([u, v]) =>
        `<path fill="${accent}" d="M${u} ${v - 8}l8 8-8 8-8-8Z"/>`
    )
    .join('')

  switch (family.id) {
    case 'fantasy-dark-gold': {
      add(
        'line',
        `<rect x="46" y="46" width="1508" height="808" ` +
          `stroke="${border}" stroke-width="1.2"/>` +
          `<path stroke="${accent}" stroke-width="1.5" ` +
          `d="M180 46Q800 8 1420 46M180 854Q800 892 1420 854"/>` +
          `<path stroke="${border}" stroke-width="0.8" ` +
          `d="M220 52Q800 24 1380 52M220 848Q800 876 1380 848"/>`
      )

      add('star4', star)

      add(
        'diamond',
        corners +
          `<path stroke="${accent}" stroke-width="1.2" ` +
          `d="M784 36L800 24L816 36L800 48Z` +
          `M784 864L800 852L816 864L800 876Z"/>`
      )

      break
    }

    case 'urban-tech': {
      add(
        'slash',
        `<polygon fill="${accent}" points="0,0 570,0 515,35 0,35"/>` +
          `<polygon fill="${accent}" points="1210,900 1260,868 1600,868 1600,900"/>` +
          `<polygon fill="${accent}" points="585,0 615,0 560,35 530,35"/>` +
          `<path stroke="${accent}" stroke-width="9" ` +
          `d="M1440 60l20 15-20 15m32-30 20 15-20 15"/>`
      )

      add(
        'line',
        `<path stroke="${border}" stroke-width="4" ` +
          `d="M42 150V64H128M1558 750V836H1472M42 780V836H98"/>` +
          `<path stroke="${accent}" stroke-width="3" ` +
          `d="M1510 814h42M1510 824h25M64 84h24M64 94h12"/>`
      )

      add(
        'roundRect',
        `<rect x="1290" y="49" width="122" height="45" ` +
          `rx="3" fill="${accent}"/>` +
          `<path stroke="${border}" stroke-width="5" ` +
          `d="M1308 62v19m14-19v19m14-19v19m25-19v19m14-19v19"/>`
      )

      break
    }

    case 'retro-cinema': {
      add(
        'line',
        `<path stroke="${border}" stroke-width="1.3" ` +
          `d="M38 38H1562V862H38ZM46 46H1554V854H46Z"/>` +
          `<path stroke="${accent}" stroke-width="1" ` +
          `d="M70 58H260M1340 58H1530M70 842H260M1340 842H1530"/>`
      )

      add(
        'star4',
        star +
          `<circle cx="${x}" cy="${y}" r="17" ` +
          `stroke="${accent}" stroke-width="1"/>` +
          `<path stroke="${accent}" stroke-width="1" ` +
          `d="M${x - 12} ${y - 12}l24 24m-24 0 24-24"/>`
      )

      add('diamond', corners)

      break
    }

    case 'airy-romance': {
      add(
        'roundRect',
        `<rect x="32" y="32" width="1536" height="836" ` +
          `rx="40" stroke="${border}" stroke-width="1.2"/>` +
          `<rect x="42" y="42" width="1516" height="816" ` +
          `rx="33" stroke="${accent}" stroke-width="0.8"/>`
      )

      add(
        'diamond',
        `<path stroke="${accent}" stroke-width="1.2" ` +
          `d="M530 831H792l8-8 8 8-8 8-8-8M808 831H1070"/>` +
          `<path stroke="${border}" stroke-width="1" ` +
          `d="M650 69H794l6-6 6 6-6 6-6-6M806 69H950"/>`
      )

      add('star4', star)

      add(
        'line',
        `<path stroke="${border}" stroke-width="1" ` +
          `d="M96 796Q288 834 470 798M1130 98Q1312 60 1504 98"/>`
      )

      break
    }

    case 'pop-cartoon': {
      add(
        'slash',
        `<polygon points="0,0 300,0 0,160" ` +
          `fill="${accent}" stroke="${border}" stroke-width="8"/>` +
          `<polygon points="1220,900 1600,712 1600,900" ` +
          `fill="${accent}" stroke="${border}" stroke-width="8"/>`
      )

      add(
        'roundRect',
        `<rect x="1300" y="42" width="236" height="36" rx="18" ` +
          `fill="${accent}" stroke="${border}" stroke-width="6"/>` +
          `<rect x="64" y="816" width="112" height="32" rx="16" ` +
          `fill="${accent}" stroke="${border}" stroke-width="5"/>`
      )

      add('star4', star)

      add(
        'diamond',
        `<path fill="${accent}" stroke="${border}" stroke-width="4" ` +
          `d="M1460 144l18 18-18 18-18-18Z` +
          `M148 706l14 14-14 14-14-14Z"/>`
      )

      break
    }
  }

  if (elements.length === 0) return ''

  return (
    '<svg xmlns="http://www.w3.org/2000/svg" ' +
    'width="1600" height="900" viewBox="0 0 1600 900" ' +
    `fill="none" aria-hidden="true" style="${place(CANVAS, LAYER.ornament)}">` +
    elements.join('') +
    '</svg>'
  )
}

function fontLimits(
  slot: ArchetypeSlotSpec,
  policyFloor: number
): { min: number; max: number } {
  const minimum = Math.ceil(Math.max(18, policyFloor))

  switch (slot.role) {
    case 'presenter':
      return { min: Math.max(20, minimum), max: 32 }

    case 'chapter':
      return { min: Math.max(28, minimum), max: 96 }

    case 'badge':
      return { min: minimum, max: 28 }

    default:
      return { min: minimum, max: 160 }
  }
}

function estimateGlyphWidth(character: string, fontPx: number): number {
  if (character === ' ') return fontPx * 0.36

  if (/^[ilI1.,:;!|'`]$/.test(character)) {
    return fontPx * 0.42
  }

  if (/^[a-z0-9]$/.test(character)) {
    return fontPx * 0.68
  }

  if (/^[A-Z]$/.test(character)) {
    return fontPx * 0.82
  }

  return fontPx
}

function typesetText(
  slot: ArchetypeSlotSpec,
  text: string,
  preferredPx: number,
  policyFloor: number,
  availableChars: number
): TypesetText {
  const [, , width, height] = slot.box
  const { min, max } = fontLimits(slot, policyFloor)

  const cap = Math.floor(
    Math.min(
      availableChars,
      slot.maxChars ?? Infinity,
      slot.role === 'badge' ? 12 : Infinity
    )
  )

  const characters = [...text]
  const protectedText =
    slot.role === 'chapter' || slot.role === 'presenter'

  if (min > max) {
    throw new Error(
      `Slot ${slot.id} has incompatible font limits ${min}..${max}px`
    )
  }

  if (cap < 1) {
    throw new Error(`No text budget remains for slot ${slot.id}`)
  }

  if (protectedText && characters.length > cap) {
    throw new Error(`Semantic slot ${slot.id} exceeds its character budget`)
  }

  const lineRatio = slot.role === 'body' ? 1.32 : 1.12
  const startingPx = Math.min(max, Math.max(min, Math.floor(preferredPx)))

  for (let px = startingPx; px >= min; px--) {
    const line = Math.ceil(px * lineRatio)
    const rows = slot.verticalText
      ? Math.min(cap, Math.floor(height / line))
      : Math.floor(Math.min(slot.maxLines ?? Infinity, height / line))

    if (rows < 1 || width < px) continue

    const lines = ['']
    let usedWidth = 0
    let count = 0
    const closingPunct = /^[，。！？、；：》」』）,.!?;:)]$/
    const asciiWord = /^[A-Za-z0-9]$/
    const slice = characters.slice(0, cap)

    for (let ci = 0; ci < slice.length; ci++) {
      const character = slice[ci]
      const glyphWidth = estimateGlyphWidth(character, px)
      const isClosingPunct = closingPunct.test(character)
      const lineLimit = isClosingPunct ? width + px * 0.65 : width

      let breakLine =
        character === '\n' ||
        (usedWidth > 0 && (slot.verticalText || usedWidth + glyphWidth > lineLimit))

      // 遇到英文/数字词开头时，如果整词在当前行放不下但在新行放得下，则提前整词换行，避免把 PowerPoint 拆成 Pow/erPoint。
      if (
        !breakLine &&
        !slot.verticalText &&
        usedWidth > 0 &&
        asciiWord.test(character) &&
        (ci === 0 || !asciiWord.test(slice[ci - 1]))
      ) {
        let wordWidth = 0
        for (let k = ci; k < slice.length && asciiWord.test(slice[k]); k++) {
          wordWidth += estimateGlyphWidth(slice[k], px)
        }
        if (usedWidth + wordWidth > width && wordWidth <= width) {
          breakLine = true
        }
      }

      if (breakLine) {
        if (lines.length >= rows) break

        lines.push('')
        usedWidth = 0
      }

      if (character !== '\n') {
        lines[lines.length - 1] += character
        usedWidth += glyphWidth
      }

      count++
    }

    if (count < Math.min(cap, characters.length) && px > min) {
      continue
    }

    const cut = count < characters.length

    if (cut && protectedText) {
      throw new Error(
        `Semantic slot ${slot.id} cannot fit without changing its meaning`
      )
    }

    if (cut && count > 1 && !slot.verticalText) {
      const last = lines.pop() ?? ''
      const lastCharacters = [...last]

      if (lastCharacters.length >= 2) {
        lines.push(lastCharacters.slice(0, -2).join('') + '…')
      } else {
        lines.push('…')
      }
    }

    if (!lines.join('').trim()) continue

    return {
      px,
      line,
      cut,
      body: lines.map(escapeHtml).join('<br>'),
      count
    }
  }

  throw new Error(
    `Slot ${slot.id} cannot fit its content at the minimum font size of ${min}px`
  )
}

function textPriority(slot: ArchetypeSlotSpec): number {
  if (slot.role === 'chapter' || slot.role === 'presenter') return 0
  if (slot.role === 'title') return 1
  if (slot.role === 'badge') return 2

  return 3
}

function renderWatermark(
  family: UiFamilyPreset,
  value: string | undefined,
  floor: number,
  slots: ArchetypeSlotSpec[]
): string {
  const minimum = Math.ceil(Math.max(18, floor))

  const mark = [...cleanText(value ?? '')]
    .slice(0, Math.floor(1440 / minimum))
    .join('')

  if (!mark) return ''

  const watermarkSlot: ArchetypeSlotSpec = {
    id: 'skin-watermark',
    role: 'title',
    box: [80, 300, 1440, 300],
    z: 0,
    required: false,
    align: 'center'
  }

  if (slots.some((slot) => slot.id === watermarkSlot.id)) {
    throw new Error(`Reserved designer slot ID: ${watermarkSlot.id}`)
  }

  slots.push(watermarkSlot)

  const px = Math.max(
    minimum,
    Math.min(240, Math.floor(1440 / [...mark].length))
  )

  const style =
    place(watermarkSlot.box, LAYER.watermark) +
    `font-family:${fontFamily(family.fonts.title)};` +
    `font-size:${px}px;` +
    'line-height:1.1;' +
    'font-weight:700;' +
    `color:${readableInk(family.colors.background, family.colors.text)};` +
    'opacity:0.042;' +
    'text-align:center;' +
    'white-space:nowrap;'

  return (
    `<div ${slotAttributes(watermarkSlot)} aria-hidden="true" ` +
    `style="${style}">${escapeHtml(mark)}</div>`
  )
}

function renderText(
  slot: ArchetypeSlotSpec,
  fitted: TypesetText,
  family: UiFamilyPreset,
  needsProtection: boolean
): { backing?: string; html: string } {
  const { colors, fonts } = family

  const heading = slot.role === 'title' || slot.role === 'chapter'
  const badge = slot.role === 'badge'
  const numberBlock =
    slot.role === 'chapter' && family.id === 'urban-tech'

  const accentBlock = badge || numberBlock
  const pop = family.id === 'pop-cartoon'
  const isDarkTheme = relativeLuminance(colors.background) <= 0.45
  // 深色主题下的角色徽章采用“深底+强调色描边+高亮强调色字”的游戏 UI 标签风格：
  // 既还原二次元游戏界面精致度，又让文字色与深色背景保持 >200 色距，彻底杜绝 html2pptx 背景截屏误判残影。
  const outlinedDarkBadge = badge && isDarkTheme

  const contrastBackdrop = outlinedDarkBadge
    ? colors.background
    : accentBlock
      ? colors.accent
      : needsProtection
        ? colors.surface
        : colors.background

  const preferred = outlinedDarkBadge
    ? colors.accent
    : accentBlock
      ? (colors.accentText ?? colors.text)
      : colors.text

  const color = readableInk(contrastBackdrop, preferred)

  const align =
    slot.align ?? (accentBlock || slot.verticalText ? 'center' : 'left')

  const isSingleLine = !fitted.body.includes('<br>')
  const centerVertically =
    isSingleLine &&
    (accentBlock || slot.role === 'presenter') &&
    slot.box[3] > fitted.line + 2
  // 用几何垂直偏移替代大号 line-height，消除 PowerPoint 中单行徽章/章号文字偏下的基线漂移，实现双端像素一致居中。
  const textBox: Box = centerVertically
    ? [
        slot.box[0],
        slot.box[1] + Math.round((slot.box[3] - fitted.line) / 2),
        slot.box[2],
        fitted.line
      ]
    : slot.box

  const pillRadius = badge && pop ? 999 : family.id === 'urban-tech' ? 2 : 6
  // 将强调色徽章/章号色块作为独立矢量圆角矩形置于面板之上、文字之下（不设 aria-hidden，确保 html2pptx 按正确层级导出原生色块）。
  const backing = accentBlock
    ? outlinedDarkBadge
      ? `<div style="${place(slot.box, LAYER.panel + 40)}background:${colors.background};border:2px solid ${colors.accent};border-radius:${pillRadius}px;"></div>`
      : `<div style="${place(slot.box, LAYER.panel + 40)}background:${colors.accent};border-radius:${pillRadius}px;"></div>`
    : undefined

  const style =
    place(textBox, LAYER.text + slot.z) +
    `font-family:${fontFamily(heading ? fonts.title : fonts.body)};` +
    `font-size:${fitted.px}px;` +
    `font-weight:${heading || accentBlock ? 700 : 400};` +
    `line-height:${fitted.line}px;` +
    `text-align:${align};` +
    'white-space:nowrap;' +
    `color:${color};` +
    'background:transparent;'

  return {
    backing,
    html:
      `<div ${slotAttributes(slot)} style="${style}">` +
      fitted.body +
      '</div>'
  }
}

export function compileDesignerDeck(
  bundle: DesignerSkillBundle,
  input: ComposeDesignerDeckInput,
  assetLookup: Map<string, DesignAssetRecord>
): CompiledDesignerDeck {
  const { manifest, dna, policy } = bundle

  const normalized = validateComposeDesignerDeckInput(
    input,
    new Set(assetLookup.keys())
  )

  const { designerId, designerVersion, pages, skin } = normalized

  if (designerId !== manifest.id) {
    throw new Error(
      `Designer mismatch: requested ${designerId}, loaded ${manifest.id}`
    )
  }

  if (designerVersion && designerVersion !== manifest.version) {
    throw new Error(
      `Designer version mismatch: requested ${designerVersion}, loaded ${manifest.version}`
    )
  }

  const baseFamily = bundle.families[skin.familyId]

  if (
    !manifest.families.includes(skin.familyId) ||
    !baseFamily ||
    baseFamily.id !== skin.familyId
  ) {
    throw new Error(`Unsupported designer family: ${skin.familyId}`)
  }

  const family: UiFamilyPreset = {
    ...baseFamily,
    colors: {
      ...baseFamily.colors,
      ...skin.colors
    },
    fonts: {
      ...baseFamily.fonts,
      ...skin.fonts
    }
  }

  // 建立字体输入边界，阻止通过字体字段拼接 CSS 声明。
  fontFamily(family.fonts.title)
  fontFamily(family.fonts.body)

  const { colors } = family
  const usedAssets = new Map<string, DesignAssetRecord>()
  const warnings: string[] = []

  const slides = pages.map((page, pageIndex): CompiledDesignerSlide => {
    const label = `Page ${pageIndex + 1} ${page.archetypeId}`
    const archetype = bundle.archetypes[page.archetypeId]

    if (
      !manifest.archetypes.includes(page.archetypeId) ||
      !archetype ||
      archetype.id !== page.archetypeId
    ) {
      throw new Error(`${label}: unknown archetype`)
    }

    if (!archetype.roles.includes(page.role)) {
      throw new Error(
        `${label}: archetype does not support page role ${page.role}`
      )
    }

    const slots = structuredClone(archetype.slots)
    const bindings = new Map(Object.entries(page.slots))
    const knownSlotIds = new Set(slots.map((slot) => slot.id))

    for (const id of bindings.keys()) {
      if (!knownSlotIds.has(id)) {
        throw new Error(`${label}: unknown slot ${id}`)
      }
    }

    const backgrounds: string[] = []
    const panels: string[] = []
    const images: string[] = []
    const texts: string[] = []
    const textBindings: TextBinding[] = []
    const imageBoxes: Box[] = []
    const panelBoxes: Box[] = []

    for (const slot of slots) {
      const binding = bindings.get(slot.id)

      if (slot.role === 'panel') {
        if (binding) {
          throw new Error(`${label}: panel ${slot.id} cannot accept a binding`)
        }

        panels.push(renderPanel(slot, family))
        panelBoxes.push(slot.box)
        continue
      }

      if (!binding) {
        if (slot.required) {
          throw new Error(`${label}: missing required slot ${slot.id}`)
        }

        continue
      }

      if (isImageSlot(slot)) {
        if (binding.kind !== 'image') {
          throw new Error(`${label}: slot ${slot.id} requires an image binding`)
        }

        const registered = assetLookup.get(binding.assetId)

        if (!registered) {
          throw new Error(
            `${label}: unregistered asset ${binding.assetId} for slot ${slot.id}`
          )
        }

        // 始终使用上游受管登记表中的资产记录。
        // 客户端传入的 inline assets 不提供文件访问权限。
        const asset = validateDesignAssetRecord(registered)

        if (asset.id !== binding.assetId) {
          throw new Error(`${label}: asset registry identity mismatch`)
        }

        if (asset.role !== slot.role) {
          throw new Error(
            `${label}: slot ${slot.id} requires ${slot.role}, received ${asset.role}`
          )
        }

        if (asset.rightsStatus === 'restricted') {
          throw new Error(`${label}: restricted asset ${asset.id}`)
        }

        const html = renderImage(slot, asset)

        if (slot.role === 'background') {
          backgrounds.push(html)
        } else {
          images.push(html)
          imageBoxes.push(slot.box)
        }

        if (
          asset.rightsStatus === 'unverified' &&
          !usedAssets.has(asset.id)
        ) {
          warnings.push(`${label}: asset ${asset.id} has unverified usage rights`)
        }

        usedAssets.set(asset.id, asset)
        continue
      }

      if (binding.kind !== 'text') {
        throw new Error(`${label}: slot ${slot.id} requires a text binding`)
      }

      const value = cleanText(binding.value)

      if (value !== binding.value.trim()) {
        warnings.push(`${label}: normalized unsupported characters in ${slot.id}`)
      }

      if (!value) {
        if (slot.required) {
          throw new Error(`${label}: empty required text slot ${slot.id}`)
        }

        continue
      }

      textBindings.push({
        slot,
        value
      })
    }

    const totalCharacters = textBindings.reduce(
      (sum, item) => sum + [...item.value].length,
      0
    )

    const dnaMaxChars = Math.floor(dna.maxChars[page.role])

    if (totalCharacters > dnaMaxChars) {
      warnings.push(
        `${label}: ${totalCharacters} characters exceed ` +
          `dna.maxChars.${page.role}=${dnaMaxChars}`
      )
    }

    textBindings.sort(
      (a, b) => textPriority(a.slot) - textPriority(b.slot)
    )

    for (const item of textBindings) {
      const { slot, value } = item

      const fontRole =
        slot.fontRole ??
        (slot.role === 'title'
          ? page.role === 'cover'
            ? 'cover'
            : 'title'
          : slot.role === 'chapter'
            ? 'heading'
            : slot.role === 'body'
              ? 'body'
              : 'meta')

      // 按每个槽位自身校准的 maxChars 与几何尺寸排版，dna.maxChars 仅作为软性密度告警，不饿死标题/副标题。
      const fitted = typesetText(
        slot,
        value,
        dna.fontPx[fontRole],
        policy.minFontPx,
        slot.maxChars ?? Infinity
      )

      if (fitted.cut) {
        warnings.push(
          `${label}: gently truncated slot ${slot.id} ` +
            `from ${[...value].length} characters to fit its layout`
        )
      }

      if (fitted.px < Math.floor(dna.fontPx[fontRole])) {
        warnings.push(
          `${label}: adapted slot ${slot.id} to ${fitted.px}px`
        )
      }

      const needsProtection =
        panelBoxes.some((box) => overlap(slot.box, box)) ||
        imageBoxes.some((box) => overlap(slot.box, box))

      const rendered = renderText(slot, fitted, family, needsProtection)
      if (rendered.backing) {
        panels.push(rendered.backing)
      }
      texts.push(rendered.html)
    }

    const isLightFamily = relativeLuminance(colors.background) > 0.45
    const shade =
      backgrounds.length > 0
        ? `<div aria-hidden="true" style="${place(CANVAS, LAYER.shade)}` +
          (isLightFamily
            ? 'background:linear-gradient(90deg,#ffffff6b 0%,#ffffff2e 55%,#ffffff08 100%)"></div>'
            : 'background:linear-gradient(90deg,#05091480 0%,#05091438 55%,#05091410 100%)"></div>')
        : ''

    const vignette =
      family.id === 'retro-cinema'
        ? `<div aria-hidden="true" style="${place(CANVAS, LAYER.vignette)}` +
          'background:radial-gradient(ellipse,transparent 48%,#00000066)"></div>'
        : ''

    const watermark = renderWatermark(
      family,
      skin.watermarkText,
      policy.minFontPx,
      slots
    )

    const titleSlot = archetype.slots.find((slot) => slot.role === 'title')

    const ornaments = renderOrnaments(
      family,
      dna.maxDecorations,
      titleSlot
    )

    const ground =
      family.id === 'airy-romance' ||
      family.id === 'fantasy-dark-gold'
        ? `linear-gradient(125deg,${colors.background} 25%,${colors.surface})`
        : colors.background

    const rootStyle = [
      'position:relative',
      `width:${CANVAS_WIDTH}px`,
      `height:${CANVAS_HEIGHT}px`,
      'box-sizing:border-box',
      'overflow:hidden',
      `background:${ground}`
    ].join(';')

    const html =
      `<div data-designer-id="${escapeHtml(manifest.id)}" ` +
      `data-designer-family="${escapeHtml(family.id)}" ` +
      `data-designer-archetype="${escapeHtml(archetype.id)}" ` +
      `style="${rootStyle}">` +
      [
        ...backgrounds,
        shade,
        vignette,
        watermark,
        ornaments,
        ...panels,
        ...images,
        ...texts
      ].join('') +
      '</div>'

    const { violations } = validateDesignerSlots(load(html), {
      designerId: manifest.id,
      designerPolicy: policy,
      designerPageRole: page.role,
      designerSlots: slots
    })

    if (violations.length > 0) {
      throw new Error(
        `${label}: ${violations.map((violation) => violation.detail).join(' | ')}`
      )
    }

    return {
      title: page.title,
      html,
      bg: colors.background,
      layoutIntent: page.layoutIntent ?? archetype.name,
      pageRole: page.role,
      archetypeId: archetype.id,
      slots,
      ...(page.contentOutline !== undefined
        ? { contentOutline: page.contentOutline }
        : {}),
      ...(page.visualFormat !== undefined
        ? { visualFormat: page.visualFormat }
        : {}),
      ...(page.audienceMove !== undefined
        ? { audienceMove: page.audienceMove }
        : {}),
      ...(page.layoutId !== undefined
        ? { layoutId: page.layoutId }
        : {})
    }
  })

  return {
    slides,
    usedAssets: Array.from(usedAssets.values()),
    warnings
  }
}

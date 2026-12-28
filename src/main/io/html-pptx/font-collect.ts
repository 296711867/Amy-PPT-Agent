import crypto from 'crypto'
import { readFileSync, statSync } from 'fs'
import path from 'path'
import log from '@server/logger'
import { decompress } from 'woff2-encoder'
import fonteditorCore, { createFont } from 'fonteditor-core'
import type { HtmlToPptxEmbeddedFont, HtmlToPptxSlide } from '@arcsin1/html2pptx'

type EmbeddedFontStyle = HtmlToPptxEmbeddedFont['style']

type FontUsage = {
  fontFace: string
  style: EmbeddedFontStyle
  characters: Set<string>
}

type ProjectFontFace = {
  fontFace: string
  weight: number
  style: 'normal' | 'italic'
  fontPath: string
  unicodeRange?: string
}

const EOT_HEADER_SIZE = 82
const RESTRICTED_EMBEDDING = 0x0002
const NO_SUBSETTING_EMBEDDING = 0x0100
const BITMAP_ONLY_EMBEDDING = 0x0200

const normalizeFontFace = (value: string): string => value.replace(/\s+/g, ' ').trim()

const fontStyleFor = (bold?: boolean, italic?: boolean): EmbeddedFontStyle => {
  if (bold && italic) return 'boldItalic'
  if (bold) return 'bold'
  if (italic) return 'italic'
  return 'regular'
}

const usageKey = (fontFace: string, style: EmbeddedFontStyle): string =>
  `${normalizeFontFace(fontFace).toLocaleLowerCase()}::${style}`

const addUsage = (
  usages: Map<string, FontUsage>,
  fontFace: string | undefined,
  text: string,
  bold?: boolean,
  italic?: boolean
): void => {
  const normalizedFace = normalizeFontFace(fontFace || '')
  if (!normalizedFace) return
  const style = fontStyleFor(bold, italic)
  const key = usageKey(normalizedFace, style)
  const usage = usages.get(key) || {
    fontFace: normalizedFace,
    style,
    characters: new Set<string>()
  }
  for (const character of text) usage.characters.add(character)
  usages.set(key, usage)
}

export interface ExtraFontUsage {
  fontFace: string
  text: string
  bold?: boolean
  italic?: boolean
}

// Text extraction is the authority for what becomes editable in the PPTX.
// Scanning every font on disk would embed unused families and miss the actual
// style used by rich-text runs.
const collectUsedFontUsages = (
  slides: HtmlToPptxSlide[],
  extraFontUsages: readonly ExtraFontUsage[] = []
): FontUsage[] => {
  const usages = new Map<string, FontUsage>()
  for (const slide of slides) {
    for (const text of slide.texts) {
      if (text.runs?.length) {
        for (const run of text.runs) {
          addUsage(
            usages,
            run.fontFace || text.fontFace,
            run.text,
            run.bold ?? text.bold,
            run.italic ?? text.italic
          )
        }
      } else {
        addUsage(usages, text.fontFace, text.text, text.bold, text.italic)
      }
    }
    for (const table of slide.tables || []) {
      for (const row of table.rows) {
        for (const cell of row) {
          addUsage(usages, cell.fontFace, cell.text, cell.bold, cell.italic)
        }
      }
    }
  }
  for (const extra of extraFontUsages) {
    addUsage(usages, extra.fontFace, extra.text, extra.bold, extra.italic)
  }
  return [...usages.values()]
}

const parseCssValue = (css: string, property: string): string => {
  const escapedProperty = property.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return css.match(new RegExp(`(?:^|;)\\s*${escapedProperty}\\s*:\\s*([^;]+)`, 'i'))?.[1]?.trim() || ''
}

const parseCssFontFamily = (value: string): string =>
  normalizeFontFace(value.split(',')[0]?.trim().replace(/^['"]|['"]$/g, '') || '')

const parseCssFontWeight = (value: string): number => {
  const normalized = value.trim().toLowerCase()
  if (normalized === 'normal') return 400
  if (normalized === 'bold') return 700
  const match = normalized.match(/\d{1,4}/)
  return match ? Math.max(1, Math.min(1000, Number.parseInt(match[0], 10))) : 400
}

const parseCssFontStyle = (value: string): 'normal' | 'italic' =>
  /italic|oblique/i.test(value) ? 'italic' : 'normal'

const isProjectFontPath = (candidatePath: string, projectDir: string): boolean => {
  const fontRoot = path.resolve(projectDir, 'assets', 'fonts')
  const relative = path.relative(fontRoot, candidatePath)
  return relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative)
}

const resolveFontUrl = (url: string, htmlPath: string, projectDir: string): string | null => {
  const source = url.trim().replace(/^['"]|['"]$/g, '')
  if (!source || /^(?:data:|https?:|local-asset:)/i.test(source)) return null
  const pathname = source.split(/[?#]/, 1)[0]
  let decodedPathname = pathname
  try {
    decodedPathname = decodeURIComponent(pathname)
  } catch {
    return null
  }
  const candidatePath = path.resolve(path.dirname(htmlPath), decodedPathname)
  if (!isProjectFontPath(candidatePath, projectDir)) return null
  const ext = path.extname(candidatePath).toLowerCase()
  if (ext !== '.woff2' && ext !== '.ttf' && ext !== '.otf') return null
  try {
    return statSync(candidatePath).isFile() ? candidatePath : null
  } catch {
    return null
  }
}

// Read the actual @font-face declarations injected into exported HTML. This
// covers both bundled Google files and user uploads without relying on either
// storage directory's name or global user-font registry state.
const collectProjectFontFaces = (projectDir: string, htmlPaths: string[]): ProjectFontFace[] => {
  const faces = new Map<string, ProjectFontFace>()
  for (const htmlPath of new Set(htmlPaths)) {
    let html: string
    try {
      html = readFileSync(htmlPath, 'utf-8')
    } catch {
      continue
    }
    for (const match of html.matchAll(/@font-face\s*\{([\s\S]*?)\}/gi)) {
      const block = match[1] || ''
      const fontFace = parseCssFontFamily(parseCssValue(block, 'font-family'))
      const src = parseCssValue(block, 'src')
      if (!fontFace || !src) continue
      const weight = parseCssFontWeight(parseCssValue(block, 'font-weight'))
      const style = parseCssFontStyle(parseCssValue(block, 'font-style'))
      const unicodeRange = parseCssValue(block, 'unicode-range') || undefined
      for (const urlMatch of src.matchAll(/url\(\s*([^)]*?)\s*\)/gi)) {
        const fontPath = resolveFontUrl(urlMatch[1] || '', htmlPath, projectDir)
        if (!fontPath) continue
        const key = `${normalizeFontFace(fontFace).toLocaleLowerCase()}::${weight}::${style}::${fontPath}::${unicodeRange || ''}`
        faces.set(key, { fontFace, weight, style, fontPath, unicodeRange })
      }
    }
  }
  return [...faces.values()]
}

const unicodeRangeContains = (unicodeRange: string, codePoint: number): boolean => {
  for (const token of unicodeRange.split(',')) {
    const value = token.trim().replace(/^U\+/i, '')
    if (!value) continue
    const rangeMatch = value.match(/^([0-9a-f?]+)(?:-([0-9a-f]+))?$/i)
    if (!rangeMatch) continue
    const start = rangeMatch[1].replace(/\?/g, '0')
    const end = rangeMatch[2] || rangeMatch[1].replace(/\?/g, 'f')
    const lower = Number.parseInt(start, 16)
    const upper = Number.parseInt(end, 16)
    if (Number.isFinite(lower) && Number.isFinite(upper) && codePoint >= lower && codePoint <= upper) {
      return true
    }
  }
  return false
}

const faceContainsUsage = (face: ProjectFontFace, usage: FontUsage): boolean => {
  if (!face.unicodeRange || usage.characters.size === 0) return true
  for (const character of usage.characters) {
    if (unicodeRangeContains(face.unicodeRange, character.codePointAt(0) || 0)) return true
  }
  return false
}

const expectedWeightFor = (style: EmbeddedFontStyle): number =>
  style === 'bold' || style === 'boldItalic' ? 700 : 400

const sourceStyleFor = (style: EmbeddedFontStyle): 'normal' | 'italic' =>
  style === 'italic' || style === 'boldItalic' ? 'italic' : 'normal'

const resolveFontSources = (
  usage: FontUsage,
  faces: ProjectFontFace[]
): { weight: number; paths: string[]; isSubsetted: boolean } | null => {
  const normalizedFace = normalizeFontFace(usage.fontFace).toLocaleLowerCase()
  const style = sourceStyleFor(usage.style)
  const familyFaces = faces.filter(
    (face) => normalizeFontFace(face.fontFace).toLocaleLowerCase() === normalizedFace
  )
  if (familyFaces.length === 0) return null
  const exactStyle = familyFaces.filter((face) => face.style === style)
  const candidates = exactStyle.length > 0 ? exactStyle : familyFaces

  const expectedWeight = expectedWeightFor(usage.style)
  const closestWeight = candidates.reduce(
    (closest, face) =>
      Math.abs(face.weight - expectedWeight) < Math.abs(closest - expectedWeight)
        ? face.weight
        : closest,
    candidates[0].weight
  )
  const matchingFaces = candidates.filter((face) => face.weight === closestWeight)
  const isSubsetted = matchingFaces.some((face) => Boolean(face.unicodeRange))
  const paths = matchingFaces
    .filter((face) => faceContainsUsage(face, usage))
    .map((face) => face.fontPath)

  return paths.length > 0 ? { weight: closestWeight, paths: [...new Set(paths)].sort(), isSubsetted } : null
}

// ─── TTF merge ──────────────────────────────────────────────────────

const uint8ToArrayBuffer = (buffer: Uint8Array): ArrayBuffer => {
  const arrayBuffer = new ArrayBuffer(buffer.byteLength)
  new Uint8Array(arrayBuffer).set(buffer)
  return arrayBuffer
}

const detectSfntType = (buffer: Uint8Array): 'ttf' | 'otf' =>
  buffer[0] === 0x4f && buffer[1] === 0x54 && buffer[2] === 0x54 && buffer[3] === 0x4f
    ? 'otf'
    : 'ttf'

const readFontFileWithRawSfnt = async (
  fontPath: string
): Promise<{ ttf: any; rawSfnt: Uint8Array; sfntType: 'ttf' | 'otf' }> => {
  const rawData = new Uint8Array(readFileSync(fontPath))
  const isWoff2 =
    rawData.byteLength >= 4 &&
    rawData[0] === 0x77 &&
    rawData[1] === 0x4f &&
    rawData[2] === 0x46 &&
    rawData[3] === 0x32
  const sfntData = isWoff2 ? await decompress(rawData) : rawData
  const sfntType = detectSfntType(sfntData)
  const font = createFont(uint8ToArrayBuffer(sfntData), {
    type: sfntType,
    subset: [],
    hinting: false,
    compound2simple: true
  })
  return { ttf: font.get(), rawSfnt: sfntData, sfntType }
}

const glyphUnicodeCodes = (glyph: any): number[] =>
  Array.isArray(glyph?.unicode)
    ? Array.from(
        new Set<number>(
          glyph.unicode.filter((code: unknown): code is number =>
            typeof code === 'number' && Number.isFinite(code)
          )
        )
      )
    : []

const glyphSortKey = (glyph: any): number => {
  const codes = glyphUnicodeCodes(glyph)
  return codes.length > 0 ? Math.min(...codes) : Number.MAX_SAFE_INTEGER
}

const isEmbeddable = (ttf: any, isSubsetted = false): boolean => {
  const flags = Number(ttf?.['OS/2']?.fsType || 0)
  // Per OpenType OS/2 spec, low 4 bits are interpreted by most-permissive bit set
  if ((flags & 0x000f) === RESTRICTED_EMBEDDING || (flags & BITMAP_ONLY_EMBEDDING) !== 0) {
    return false
  }
  if (isSubsetted && (flags & NO_SUBSETTING_EMBEDDING) !== 0) return false
  return true
}

const toAsciiPostScriptToken = (value: string, fallbackPrefix: string): string => {
  const ascii = value
    .replace(/[^\x21-\x7e]+/g, '')
    .replace(/[[\](){}<>/%]/g, '')
    .slice(0, 42)
  if (ascii) return ascii
  const hash = crypto.createHash('sha256').update(value).digest('hex').slice(0, 8).toUpperCase()
  return `${fallbackPrefix}${hash}`
}

const normalizeMergedFontMetadata = (
  ttf: any,
  familyName: string,
  styleName: string,
  weight: number,
  italic: boolean
): void => {
  const postScriptStyle = toAsciiPostScriptToken(styleName.replace(/\s+/g, ''), 'Style')
  const postScriptFamily = toAsciiPostScriptToken(familyName.replace(/\s+/g, ''), 'AmyFont')
  ttf.name = {
    ...(ttf.name || {}),
    fontFamily: familyName,
    fontSubFamily: styleName,
    preferredFamily: familyName,
    preferredSubFamily: styleName,
    compatibleFull: `${familyName} ${styleName}`,
    uniqueSubFamily: `${postScriptFamily}-${postScriptStyle}`,
    fullName: `${familyName} ${styleName}`,
    postScriptName: `${postScriptFamily}-${postScriptStyle}`.slice(0, 63)
  }
  if (ttf['OS/2']) {
    ttf['OS/2'].usWeightClass = weight
    const currentSelection = Number(ttf['OS/2'].fsSelection || 0)
    const isRegular = !italic && weight < 700
    ttf['OS/2'].fsSelection =
      (currentSelection & ~(0x0001 | 0x0020 | 0x0040)) |
      (italic ? 0x0001 : 0) |
      (weight >= 700 ? 0x0020 : 0) |
      (isRegular ? 0x0040 : 0)
    let minCode = Number.POSITIVE_INFINITY
    let maxCode = -1
    if (Array.isArray(ttf.glyf)) {
      for (const glyph of ttf.glyf) {
        if (!Array.isArray(glyph?.unicode)) continue
        for (const code of glyph.unicode) {
          if (typeof code !== 'number' || !Number.isFinite(code) || code < 0 || code > 0xffff) {
            continue
          }
          const bmp = Math.floor(code)
          if (bmp < minCode) minCode = bmp
          if (bmp > maxCode) maxCode = bmp
        }
      }
    }
    if (maxCode >= 0 && Number.isFinite(minCode)) {
      ttf['OS/2'].usFirstCharIndex = minCode
      ttf['OS/2'].usLastCharIndex = maxCode
    }
  }
  if (ttf.head) {
    ttf.head.macStyle = (weight >= 700 ? 1 : 0) | (italic ? 2 : 0)
  }
}

const isCjkFontFace = (fontFace: string, glyphs?: any[]): boolean => {
  if (
    /(?:Noto Sans (?:SC|TC|HK|JP|KR)|Noto Serif (?:SC|TC|HK|JP|KR)|Ma Shan Zheng|ZCOOL|Source Han|HarmonyOS|LXGW|Smiley|PingFang|Microsoft YaHei|DengXian|SimHei|SimSun|STKaiti|STSong|STFangsong|KaiTi|[\u3400-\u9fff])/i.test(
      fontFace
    )
  ) {
    return true
  }
  if (Array.isArray(glyphs)) {
    for (const glyph of glyphs) {
      if (!Array.isArray(glyph?.unicode)) continue
      for (const code of glyph.unicode) {
        if (
          typeof code === 'number' &&
          ((code >= 0x3000 && code <= 0x33ff) ||
            (code >= 0x3400 && code <= 0x9fff) ||
            (code >= 0x20000 && code <= 0x2a6df))
        ) {
          return true
        }
      }
    }
  }
  return false
}

const swapUtf16ByteOrder = (buffer: Uint8Array, start: number, byteLength: number): void => {
  for (let index = start; index < start + byteLength; index += 2) {
    const first = buffer[index]
    buffer[index] = buffer[index + 1]
    buffer[index + 1] = first
  }
}

const readEotNames = (buffer: Uint8Array): string[] | null => {
  if (buffer.byteLength < EOT_HEADER_SIZE) return null
  const view = new DataView(buffer.buffer, buffer.byteOffset, buffer.byteLength)
  if (view.getUint32(0, true) !== buffer.byteLength || view.getUint16(34, true) !== 0x504c) return null
  let offset = EOT_HEADER_SIZE
  const names: string[] = []
  for (let index = 0; index < 4; index += 1) {
    if (offset + 4 > buffer.byteLength) return null
    const byteLength = view.getUint16(offset, true)
    const textStart = offset + 2
    const textEnd = textStart + byteLength
    if (byteLength % 2 !== 0 || textEnd + 2 > buffer.byteLength) return null
    names.push(new TextDecoder('utf-16le').decode(buffer.slice(textStart, textEnd)))
    offset = textEnd + 2
  }
  if (offset + 2 > buffer.byteLength) return null
  const rootStringSize = view.getUint16(offset, true)
  const fontOffset = offset + 2 + rootStringSize
  const fontDataSize = view.getUint32(4, true)
  if (fontOffset + fontDataSize !== buffer.byteLength) return null
  return names
}

const encodeUtf16Le = (value: string): Uint8Array => {
  const output = new Uint8Array(value.length * 2)
  for (let index = 0; index < value.length; index += 1) {
    const codeUnit = value.charCodeAt(index)
    output[index * 2] = codeUnit & 0xff
    output[index * 2 + 1] = codeUnit >>> 8
  }
  return output
}

const readEotNameRanges = (buffer: Uint8Array): Array<{ start: number; byteLength: number }> | null => {
  if (buffer.byteLength < EOT_HEADER_SIZE) return null
  const view = new DataView(buffer.buffer, buffer.byteOffset, buffer.byteLength)
  if (view.getUint32(0, true) !== buffer.byteLength || view.getUint16(34, true) !== 0x504c) return null
  let offset = EOT_HEADER_SIZE
  const ranges: Array<{ start: number; byteLength: number }> = []
  for (let index = 0; index < 4; index += 1) {
    if (offset + 4 > buffer.byteLength) return null
    const byteLength = view.getUint16(offset, true)
    const start = offset + 2
    const end = start + byteLength
    if (byteLength % 2 !== 0 || end + 2 > buffer.byteLength) return null
    ranges.push({ start, byteLength })
    offset = end + 2
  }
  return ranges
}

const replaceEotStyleName = (eotBuffer: Uint8Array, styleName: string): Uint8Array | null => {
  const nameRanges = readEotNameRanges(eotBuffer)
  if (!nameRanges) return null
  const styleRange = nameRanges[1]
  const styleBytes = encodeUtf16Le(styleName)
  if (styleRange.byteLength === styleBytes.byteLength) {
    const normalized = new Uint8Array(eotBuffer)
    normalized.set(styleBytes, styleRange.start)
    return normalized
  }

  // fonteditor-core serializes name ID 2 as fontSubFamily, but its EOT writer
  // reads the non-existent fontStyle alias. Rebuild only that EOT field so the
  // header's StyleName remains consistent with the embedded OpenType font.
  const styleSizeOffset = styleRange.start - 2
  const sourceAfterStyle = styleRange.start + styleRange.byteLength
  const resized = new Uint8Array(eotBuffer.byteLength - styleRange.byteLength + styleBytes.byteLength)
  resized.set(eotBuffer.slice(0, styleSizeOffset), 0)
  const view = new DataView(resized.buffer)
  view.setUint16(styleSizeOffset, styleBytes.byteLength, true)
  resized.set(styleBytes, styleSizeOffset + 2)
  resized.set(eotBuffer.slice(sourceAfterStyle), styleSizeOffset + 2 + styleBytes.byteLength)
  view.setUint32(0, resized.byteLength, true)
  return resized
}

const normalizeEotPayload = (
  eotBuffer: Uint8Array,
  familyName: string,
  styleName: string,
  italic: boolean,
  isCjk: boolean
): Uint8Array | null => {
  const normalized = new Uint8Array(eotBuffer)
  if (normalized.byteLength < EOT_HEADER_SIZE) return null
  const view = new DataView(normalized.buffer, normalized.byteOffset, normalized.byteLength)
  if (view.getUint16(34, true) !== 0x504c) return null

  const nameRanges = readEotNameRanges(normalized)
  if (!nameRanges) return null
  for (const { start: textStart, byteLength } of nameRanges) {
    // fonteditor-core writes EOT name strings as UTF-16BE. EOT requires
    // UTF-16LE, which Office uses when matching the font reference.
    swapUtf16ByteOrder(normalized, textStart, byteLength)
  }
  const withStyleName = replaceEotStyleName(normalized, styleName)
  if (!withStyleName) return null
  withStyleName[26] = isCjk ? 0x86 : 0x01
  withStyleName[27] = italic ? 1 : 0
  // fonteditor-core's ttf2eot copies OS/2 ulUnicodeRange1..4 (offsets 36..51) and
  // ulCodePageRange1..2 (offsets 52..59) verbatim in TrueType big-endian order,
  // whereas W3C EOT and Windows TTLoadEmbeddedFont require little-endian uint32 values.
  const outView = new DataView(withStyleName.buffer, withStyleName.byteOffset, withStyleName.byteLength)
  for (const offset of [36, 40, 44, 48, 52, 56]) {
    const bigEndianMask = outView.getUint32(offset, false)
    outView.setUint32(offset, bigEndianMask, true)
  }
  if (isCjk) {
    outView.setUint32(36, (outView.getUint32(36, true) | 0x00000001) >>> 0, true)
    outView.setUint32(40, (outView.getUint32(40, true) | 0x08010000) >>> 0, true)
    outView.setUint32(52, (outView.getUint32(52, true) | 0x00040001) >>> 0, true)
  }
  const names = readEotNames(withStyleName)
  return names && normalizeFontFace(names[0]) === normalizeFontFace(familyName) && names[1] === styleName
    ? withStyleName
    : null
}

const canWrapPristineSingleTtf = (
  ttf: any,
  rawSfnt: Uint8Array,
  sfntType: 'ttf' | 'otf',
  familyName: string,
  isBold: boolean,
  isItalic: boolean
): boolean => {
  if (sfntType !== 'ttf' || rawSfnt.byteLength < 12) return false
  const internalFamily = normalizeFontFace(String(ttf?.name?.fontFamily || ''))
  if (internalFamily.toLocaleLowerCase() !== normalizeFontFace(familyName).toLocaleLowerCase()) {
    return false
  }
  const weightClass = Number(ttf?.['OS/2']?.usWeightClass || 400)
  const fsSelection = Number(ttf?.['OS/2']?.fsSelection || 0)
  const fontIsBold = weightClass >= 600 || (fsSelection & 0x0020) !== 0
  const fontIsItalic = (fsSelection & 0x0001) !== 0
  return fontIsBold === isBold && fontIsItalic === isItalic
}

const wrapPristineTtfAsEot = (
  rawSfnt: Uint8Array,
  ttf: any,
  familyName: string,
  styleName: string,
  italic: boolean,
  requiredCharacters?: ReadonlySet<string>,
  onWarning?: (message: string) => void
): Uint8Array | null => {
  if (requiredCharacters && requiredCharacters.size > 0 && Array.isArray(ttf?.glyf)) {
    const seenCodes = new Set<number>()
    for (const glyph of ttf.glyf) {
      for (const code of glyphUnicodeCodes(glyph)) seenCodes.add(code)
    }
    let visibleCount = 0
    let missingCount = 0
    for (const ch of requiredCharacters) {
      const cp = ch.codePointAt(0)
      if (cp !== undefined && cp > 0x20) {
        visibleCount += 1
        if (!seenCodes.has(cp)) missingCount += 1
      }
    }
    if (missingCount > 0) {
      log.warn('[font-embed] embedded single-file font is missing some required characters', {
        familyName,
        missingCount,
        visibleCount
      })
      onWarning?.(
        `字体「${familyName}」嵌入缺少 ${missingCount}/${visibleCount} 个字符，部分文字在未安装该字体的设备上可能回退系统字体。`
      )
    }
  }
  const cjk = isCjkFontFace(familyName, ttf?.glyf)
  const eotBuffer = new Uint8Array(fonteditorCore.ttf2eot(uint8ToArrayBuffer(rawSfnt)))
  const normalizedEot = normalizeEotPayload(eotBuffer, familyName, styleName, italic, cjk)
  const eotNames = normalizedEot ? readEotNames(normalizedEot) : null
  if (!normalizedEot || !eotNames || normalizeFontFace(eotNames[0]) !== normalizeFontFace(familyName)) {
    return null
  }
  return normalizedEot
}

const mergeTtfObjects = (
  ttfObjects: any[],
  familyName: string,
  styleName: string,
  weight: number,
  italic: boolean,
  requiredCharacters?: ReadonlySet<string>,
  isSubsetted = false,
  onWarning?: (message: string) => void
): Uint8Array | null => {
  // Only TrueType (glyf) fonts can be merged via fonteditor-core TTFWriter; skip CFF-only objects safely.
  const glyfObjects = ttfObjects.filter((ttf) => Array.isArray(ttf?.glyf) && ttf.glyf.length > 0)
  if (glyfObjects.length === 0) return null
  const base = glyfObjects[0]
  const notdef = base.glyf[0] || { name: '.notdef', unicode: [] }
  const glyphs: any[] = [notdef]
  const seenCodes = new Set<number>()
  const seenNames = new Set<string>()

  for (const ttf of glyfObjects) {
    for (const glyph of ttf.glyf) {
      if (glyph.name === '.notdef' || glyph.name === '.null' || glyph.name === 'nonmarkingreturn') {
        continue
      }
      const codes = glyphUnicodeCodes(glyph)
      const name = String(glyph.name || '')
      if (codes.length > 0) {
        // Filter only duplicate codepoints instead of discarding the entire multi-mapped glyph
        const freshCodes = codes.filter((code) => !seenCodes.has(code))
        if (freshCodes.length === 0) continue
        glyph.unicode = freshCodes.sort((a, b) => a - b)
        freshCodes.forEach((code) => seenCodes.add(code))
      } else if (name) {
        if (seenNames.has(name)) continue
        seenNames.add(name)
      } else {
        continue
      }
      glyphs.push(glyph)
    }
  }

  // Verify coverage of actually used visible characters; warn on partial gaps for both
  // single-file and sliced fonts, and reject subsetted merges that cover 0% of required text.
  if (requiredCharacters && requiredCharacters.size > 0) {
    let visibleCount = 0
    let missingCount = 0
    for (const ch of requiredCharacters) {
      const cp = ch.codePointAt(0)
      if (cp !== undefined && cp > 0x20) {
        visibleCount += 1
        if (!seenCodes.has(cp)) missingCount += 1
      }
    }
    if (isSubsetted && visibleCount > 0 && missingCount === visibleCount) {
      log.warn('[font-embed] merged sliced font covers 0% of required characters; skipping', {
        familyName,
        visibleCount
      })
      onWarning?.(`字体「${familyName}」分片未覆盖页面用字，已跳过嵌入并改用系统字体。`)
      return null
    }
    if (missingCount > 0) {
      log.warn('[font-embed] embedded font is missing some required characters', {
        familyName,
        isSubsetted,
        missingCount,
        visibleCount
      })
      onWarning?.(
        `字体「${familyName}」嵌入缺少 ${missingCount}/${visibleCount} 个字符，部分文字在未安装该字体的设备上可能回退系统字体。`
      )
    }
  }

  base.glyf = [glyphs[0], ...glyphs.slice(1).sort((a, b) => glyphSortKey(a) - glyphSortKey(b))]
  normalizeMergedFontMetadata(base, familyName, styleName, weight, italic)
  const cjk = isCjkFontFace(familyName, base.glyf)

  const writer = new fonteditorCore.TTFWriter()
  try {
    const ttfBuffer = new Uint8Array(writer.write(base))
    const eotBuffer = new Uint8Array(fonteditorCore.ttf2eot(uint8ToArrayBuffer(ttfBuffer)))
    const normalizedEot = normalizeEotPayload(eotBuffer, familyName, styleName, italic, cjk)
    const eotNames = normalizedEot ? readEotNames(normalizedEot) : null
    if (!normalizedEot || !eotNames || normalizeFontFace(eotNames[0]) !== normalizeFontFace(familyName)) {
      return null
    }
    return normalizedEot
  } finally {
    writer.dispose()
  }
}

export const collectEmbeddedFonts = async (
  projectDir: string,
  slides: HtmlToPptxSlide[],
  options: {
    mode?: 'auto' | 'always' | 'never'
    maxTotalBytes?: number
    pageHtmlPaths?: string[]
    extraFontUsages?: readonly ExtraFontUsage[]
    onWarning?: (message: string) => void
  } = {}
): Promise<HtmlToPptxEmbeddedFont[]> => {
  const mode = options.mode || 'auto'
  if (mode === 'never') {
    log.info('[font-embed] disabled by export option')
    return []
  }
  if (slides.length === 0) return []

  const usages = collectUsedFontUsages(slides, options.extraFontUsages)
  log.info('[font-embed] actual text font usages', {
    usages: usages.map((usage) => ({
      fontFace: usage.fontFace,
      style: usage.style,
      characterCount: usage.characters.size
    }))
  })
  if (usages.length === 0) return []

  const faces = collectProjectFontFaces(projectDir, options.pageHtmlPaths || [])
  log.info('[font-embed] local @font-face declarations', {
    count: faces.length,
    families: [...new Set(faces.map((face) => face.fontFace))]
  })
  if (faces.length === 0) return []

  const embeddedFonts: HtmlToPptxEmbeddedFont[] = []
  for (const usage of usages) {
    const source = resolveFontSources(usage, faces)
    if (!source) {
      log.info('[font-embed] skip (no matching local font face)', {
        fontFace: usage.fontFace,
        style: usage.style
      })
      continue
    }

    const isSubsetted = source.isSubsetted
    const ttfObjects: any[] = []
    let singleRawSfnt: { rawSfnt: Uint8Array; sfntType: 'ttf' | 'otf' } | null = null
    let failedChunks = 0
    let restrictedChunks = 0
    for (const woff2Path of source.paths) {
      try {
        const loaded = await readFontFileWithRawSfnt(woff2Path)
        if (!isEmbeddable(loaded.ttf, isSubsetted)) {
          restrictedChunks += 1
          log.warn('[font-embed] skip font restricted by fsType', {
            fontFace: usage.fontFace,
            style: usage.style,
            path: woff2Path
          })
          continue
        }
        ttfObjects.push(loaded.ttf)
        if (source.paths.length === 1) {
          singleRawSfnt = { rawSfnt: loaded.rawSfnt, sfntType: loaded.sfntType }
        }
      } catch (error) {
        failedChunks += 1
        log.warn('[font-embed] failed to read woff2 source', {
          path: woff2Path,
          error: String(error)
        })
      }
    }
    if (restrictedChunks > 0) {
      options.onWarning?.(`字体「${usage.fontFace}」受授权标志（OS/2.fsType）限制禁止嵌入，已跳过受限文件。`)
    }
    if (failedChunks > 0) {
      options.onWarning?.(
        `字体「${usage.fontFace}」有 ${failedChunks} 个字体分片损坏或轮廓不受支持（如 CID-OTF），导出后部分字符可能回退系统字体。`
      )
    }
    if (ttfObjects.length === 0) continue

    try {
      const isBold = usage.style === 'bold' || usage.style === 'boldItalic'
      const isItalic = usage.style === 'italic' || usage.style === 'boldItalic'
      const styleName = isBold ? (isItalic ? 'Bold Italic' : 'Bold') : isItalic ? 'Italic' : 'Regular'
      // Preserve pristine single-file TrueType binaries verbatim instead of round-tripping through
      // fonteditor-core TTFWriter (which corrupts OS/2 ranges on large CJK TTFs and causes PowerPoint
      // TTLoadEmbeddedFont to reject the font and fall back to SimSun).
      const eotPayload =
        ttfObjects.length === 1 &&
        singleRawSfnt &&
        canWrapPristineSingleTtf(
          ttfObjects[0],
          singleRawSfnt.rawSfnt,
          singleRawSfnt.sfntType,
          usage.fontFace,
          isBold,
          isItalic
        )
          ? wrapPristineTtfAsEot(
              singleRawSfnt.rawSfnt,
              ttfObjects[0],
              usage.fontFace,
              styleName,
              isItalic,
              usage.characters,
              options.onWarning
            )
          : mergeTtfObjects(
              ttfObjects,
              usage.fontFace,
              styleName,
              source.weight,
              isItalic,
              usage.characters,
              isSubsetted,
              options.onWarning
            )
      if (!eotPayload) {
        log.warn('[font-embed] generated EOT failed structural validation', {
          fontFace: usage.fontFace,
          style: usage.style
        })
        continue
      }
      embeddedFonts.push({ fontFace: usage.fontFace, style: usage.style, ttfBuffer: eotPayload })
      log.info('[font-embed] embedded actual font usage', {
        fontFace: usage.fontFace,
        style: usage.style,
        files: source.paths.length,
        sizeKb: Math.round(eotPayload.byteLength / 1024)
      })
    } catch (error) {
      log.warn('[font-embed] failed to merge font', {
        fontFace: usage.fontFace,
        style: usage.style,
        error: String(error)
      })
    }
  }

  if (mode === 'auto') {
    const maxTotalBytes = options.maxTotalBytes ?? 20 * 1024 * 1024
    const totalBytes = embeddedFonts.reduce((sum, item) => sum + item.ttfBuffer.byteLength, 0)
    if (totalBytes > maxTotalBytes) {
      log.warn('[font-embed] skipped embedded fonts in auto mode because payload is too large', {
        totalBytes,
        maxTotalBytes,
        count: embeddedFonts.length
      })
      return []
    }
  }

  return embeddedFonts
}

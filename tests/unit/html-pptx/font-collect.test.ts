import { afterEach, describe, expect, it } from 'vitest'
import { copyFile, mkdtemp, mkdir, readFile, rm, writeFile } from 'fs/promises'
import os from 'os'
import path from 'path'
import fonteditorCore, { createFont } from 'fonteditor-core'
import { decompress } from 'woff2-encoder'
import type { HtmlToPptxSlide } from '@arcsin1/html2pptx'
import { collectEmbeddedFonts } from '../../../src/main/io/html-pptx/font-collect'

const tempDirectories: string[] = []

const readEotHeaderNames = (data: Uint8Array): { family: string; style: string } => {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength)
  let offset = 82
  const readName = (): string => {
    const byteLength = view.getUint16(offset, true)
    offset += 2
    const value = new TextDecoder('utf-16le').decode(data.slice(offset, offset + byteLength))
    offset += byteLength + 2
    return value
  }
  return { family: readName(), style: readName() }
}

const extractEotSfntPayload = (data: Uint8Array): Uint8Array => {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength)
  const eotSize = view.getUint32(0, true)
  const fontDataSize = view.getUint32(4, true)
  expect(eotSize).toBe(data.byteLength)
  expect(view.getUint16(34, true)).toBe(0x504c) // EOT MagicNumber 'LP'

  let offset = 82
  for (let i = 0; i < 4; i += 1) {
    const byteLength = view.getUint16(offset, true)
    offset += 2 + byteLength + 2
  }
  const rootStringSize = view.getUint16(offset, true)
  const fontOffset = offset + 2 + rootStringSize
  expect(fontOffset + fontDataSize).toBe(data.byteLength)
  return data.subarray(fontOffset, fontOffset + fontDataSize)
}

const readSfntCmapCodepoints = (sfntBytes: Uint8Array): Map<number, number> => {
  const ab = sfntBytes.buffer.slice(sfntBytes.byteOffset, sfntBytes.byteOffset + sfntBytes.byteLength)
  const font = createFont(ab, { type: 'ttf', hinting: false, compound2simple: false })
  const ttf = font.get()
  const cmap = new Map<number, number>()
  for (const [codeStr, glyphIndex] of Object.entries(ttf.cmap || {})) {
    const cp = Number(codeStr)
    const gid = Number(glyphIndex)
    if (Number.isFinite(cp) && Number.isFinite(gid) && gid > 0) {
      cmap.set(cp, gid)
    }
  }
  return cmap
}

const buildStaticTtfFromWoff2 = async (
  woff2Paths: string[],
  options: { familyName: string; bold: boolean; versionTag?: string }
): Promise<Uint8Array> => {
  const parsed: any[] = []
  for (const filePath of woff2Paths) {
    const compressed = await readFile(filePath)
    const rawSfnt = await decompress(compressed)
    const ab = rawSfnt.buffer.slice(rawSfnt.byteOffset, rawSfnt.byteOffset + rawSfnt.byteLength)
    parsed.push(createFont(ab, { type: 'ttf', hinting: false, compound2simple: false }).get())
  }

  const base = parsed[0]
  const notdef = base.glyf[0] || { name: '.notdef', unicode: [] }
  const glyphs: any[] = [notdef]
  const seenCodes = new Set<number>()
  for (const ttf of parsed) {
    for (const glyph of ttf.glyf) {
      if (glyph.name === '.notdef' || glyph.name === '.null' || glyph.name === 'nonmarkingreturn') {
        continue
      }
      const codes: number[] = Array.isArray(glyph.unicode)
        ? glyph.unicode.filter((c: unknown) => typeof c === 'number')
        : typeof glyph.unicode === 'number'
          ? [glyph.unicode]
          : []
      const fresh = codes.filter((c) => !seenCodes.has(c))
      if (fresh.length === 0) continue
      glyph.unicode = fresh
      fresh.forEach((c) => seenCodes.add(c))
      glyphs.push(glyph)
    }
  }
  base.glyf = glyphs

  const styleName = options.bold ? 'Bold' : 'Regular'
  const weight = options.bold ? 700 : 400
  base.name = {
    ...(base.name || {}),
    fontFamily: options.familyName,
    fontSubFamily: styleName,
    fullName: `${options.familyName} ${styleName}`,
    postScriptName: `${options.familyName.replace(/[^A-Za-z0-9-]/g, '')}-${styleName}`,
    version: options.versionTag || `Version 1.000 ${styleName}`
  }
  base['OS/2'] = {
    ...(base['OS/2'] || {}),
    usWeightClass: weight,
    fsType: 0,
    fsSelection: options.bold ? 0x0020 : 0x0040
  }
  base.head = {
    ...(base.head || {}),
    macStyle: options.bold ? 0x0001 : 0x0000
  }

  const writer = new fonteditorCore.TTFWriter()
  try {
    return new Uint8Array(writer.write(base))
  } finally {
    writer.dispose()
  }
}

const SLICE_GU = path.resolve('resources/google-fonts/Noto_Sans_SC/400-normal-89.woff2') // 谷 U+8C37
const SLICE_XING_BU = path.resolve('resources/google-fonts/Noto_Sans_SC/400-normal-94.woff2') // 星 U+661F, 布 U+5E03
const SLICE_DI = path.resolve('resources/google-fonts/Noto_Sans_SC/400-normal-95.woff2') // 地 U+5730
const SLICE_ZERO = path.resolve('resources/google-fonts/Noto_Sans_SC/400-normal-0.woff2') // does not cover 星布谷地

afterEach(async () => {
  await Promise.all(tempDirectories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })))
})

describe('PPTX font embedding', () => {
  it('T1: embeds only actually used user font faces and writes little-endian EOT header bitmasks', async () => {
    const projectDir = await mkdtemp(path.join(os.tmpdir(), 'oh-my-ppt-font-'))
    tempDirectories.push(projectDir)
    const userFontsDir = path.join(projectDir, 'assets', 'fonts', 'user-fonts')
    const titleDir = path.join(userFontsDir, 'title-font')
    const bodyDir = path.join(userFontsDir, 'body-font')
    await Promise.all([mkdir(titleDir, { recursive: true }), mkdir(bodyDir, { recursive: true })])

    const regularSource = path.resolve('resources/google-fonts/Poppins/400-normal-0.woff2')
    const boldSource = path.resolve('resources/google-fonts/Poppins/700-normal-0.woff2')
    await Promise.all([
      copyFile(boldSource, path.join(titleDir, 'title.woff2')),
      copyFile(regularSource, path.join(bodyDir, 'body.woff2'))
    ])

    const htmlPath = path.join(projectDir, 'page-1.html')
    await writeFile(
      htmlPath,
      `<style>
        @font-face { font-family: "User Title"; src: url("./assets/fonts/user-fonts/title-font/title.woff2") format("woff2"); font-weight: 700; font-style: normal; }
        @font-face { font-family: "User Body"; src: url("./assets/fonts/user-fonts/body-font/body.woff2") format("woff2"); font-weight: 400; font-style: normal; }
      </style>`,
      'utf-8'
    )

    const slides: HtmlToPptxSlide[] = [
      {
        texts: [
          { text: 'Title', x: 0, y: 0, w: 2, h: 0.4, fontSize: 20, fontFace: 'User Title', bold: true },
          { text: 'Body', x: 0, y: 1, w: 2, h: 0.3, fontSize: 12, fontFace: 'User Body' }
        ]
      }
    ]

    const embeddedFonts = await collectEmbeddedFonts(projectDir, slides, {
      mode: 'always',
      pageHtmlPaths: [htmlPath]
    })

    expect(embeddedFonts).toHaveLength(2)
    expect(embeddedFonts.map((font) => [font.fontFace, font.style]).sort()).toEqual([
      ['User Body', 'regular'],
      ['User Title', 'bold']
    ])
    expect(
      embeddedFonts
        .map((font) => readEotHeaderNames(font.ttfBuffer))
        .sort((a, b) => a.family.localeCompare(b.family))
    ).toEqual([
      { family: 'User Body', style: 'Regular' },
      { family: 'User Title', style: 'Bold' }
    ])

    // Verify EOT UnicodeRange1 (offset 36) is little-endian (Basic Latin bit 0 = 0x1, never byte-swapped 0x01000000)
    for (const font of embeddedFonts) {
      const view = new DataView(font.ttfBuffer.buffer, font.ttfBuffer.byteOffset, font.ttfBuffer.byteLength)
      const ur1 = view.getUint32(36, true)
      expect(ur1 & 0x00000001).toBe(1)
    }
  })

  it('T2: merges real bundled Noto Sans SC WOFF2 slices covering 星布谷地 with verified cmap and little-endian CJK masks', async () => {
    const projectDir = await mkdtemp(path.join(os.tmpdir(), 'oh-my-ppt-cjk-merge-'))
    tempDirectories.push(projectDir)
    const fontsDir = path.join(projectDir, 'assets', 'fonts')
    await mkdir(fontsDir, { recursive: true })

    await Promise.all([
      copyFile(SLICE_GU, path.join(fontsDir, 'slice-89.woff2')),
      copyFile(SLICE_XING_BU, path.join(fontsDir, 'slice-94.woff2')),
      copyFile(SLICE_DI, path.join(fontsDir, 'slice-95.woff2'))
    ])

    const htmlPath = path.join(projectDir, 'page-1.html')
    await writeFile(
      htmlPath,
      `<style>
        @font-face { font-family: "Noto Sans SC"; src: url("./assets/fonts/slice-89.woff2") format("woff2"); font-weight: 400; font-style: normal; unicode-range: U+8C37; }
        @font-face { font-family: "Noto Sans SC"; src: url("./assets/fonts/slice-94.woff2") format("woff2"); font-weight: 400; font-style: normal; unicode-range: U+5E03, U+661F; }
        @font-face { font-family: "Noto Sans SC"; src: url("./assets/fonts/slice-95.woff2") format("woff2"); font-weight: 400; font-style: normal; unicode-range: U+5730; }
      </style>`,
      'utf-8'
    )

    const slides: HtmlToPptxSlide[] = [
      {
        texts: [{ text: '星布谷地', x: 0, y: 0, w: 3, h: 0.6, fontSize: 28, fontFace: 'Noto Sans SC', bold: false }]
      }
    ]

    const warnings: string[] = []
    const embeddedFonts = await collectEmbeddedFonts(projectDir, slides, {
      mode: 'always',
      pageHtmlPaths: [htmlPath],
      onWarning: (msg) => warnings.push(msg)
    })

    expect(warnings).toEqual([])
    expect(embeddedFonts).toHaveLength(1)
    expect(embeddedFonts[0].style).toBe('regular')

    const buf = embeddedFonts[0].ttfBuffer
    const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength)
    expect(readEotHeaderNames(buf)).toEqual({ family: 'Noto Sans SC', style: 'Regular' })
    expect(buf[26]).toBe(0x86) // GB2312_CHARSET
    expect(view.getUint32(36, true) & 0x00000001).toBe(0x00000001) // Basic Latin
    expect(view.getUint32(40, true) & 0x08000000).toBe(0x08000000) // CJK Unified Ideographs (bit 59)
    expect(view.getUint32(52, true) & 0x00040000).toBe(0x00040000) // CP936 Simplified Chinese (bit 18)

    // Decode embedded sfnt payload from EOT and confirm all 4 CJK glyphs exist in cmap
    const sfntBytes = extractEotSfntPayload(buf)
    const cmap = readSfntCmapCodepoints(sfntBytes)
    for (const ch of '星布谷地') {
      const cp = ch.codePointAt(0)!
      expect(cmap.get(cp), `Missing cmap glyph for ${ch} (U+${cp.toString(16)})`).toBeGreaterThan(0)
    }
  })

  it('T3: wraps a pristine single-file static CJK TTF verbatim without round-tripping through TTFWriter', async () => {
    const projectDir = await mkdtemp(path.join(os.tmpdir(), 'oh-my-ppt-pristine-ttf-'))
    tempDirectories.push(projectDir)
    const fontsDir = path.join(projectDir, 'assets', 'fonts')
    await mkdir(fontsDir, { recursive: true })

    const originalStaticTtf = await buildStaticTtfFromWoff2([SLICE_GU, SLICE_XING_BU, SLICE_DI], {
      familyName: 'PristineDeckRound',
      bold: false
    })
    await writeFile(path.join(fontsDir, 'PristineDeckRound-Regular.ttf'), originalStaticTtf)

    const htmlPath = path.join(projectDir, 'page-1.html')
    await writeFile(
      htmlPath,
      `<style>
        @font-face { font-family: "PristineDeckRound"; src: url("./assets/fonts/PristineDeckRound-Regular.ttf") format("truetype"); font-weight: 400; font-style: normal; }
      </style>`,
      'utf-8'
    )

    const slides: HtmlToPptxSlide[] = [
      {
        texts: [{ text: '星布谷地', x: 0, y: 0, w: 3, h: 0.6, fontSize: 28, fontFace: 'PristineDeckRound', bold: false }]
      }
    ]

    const warnings: string[] = []
    const embeddedFonts = await collectEmbeddedFonts(projectDir, slides, {
      mode: 'always',
      pageHtmlPaths: [htmlPath],
      onWarning: (msg) => warnings.push(msg)
    })

    expect(warnings).toEqual([])
    expect(embeddedFonts).toHaveLength(1)
    const eot = embeddedFonts[0].ttfBuffer
    expect(readEotHeaderNames(eot)).toEqual({ family: 'PristineDeckRound', style: 'Regular' })
    expect(eot[26]).toBe(0x86)

    const embeddedSfnt = extractEotSfntPayload(eot)
    expect(Buffer.compare(Buffer.from(embeddedSfnt), Buffer.from(originalStaticTtf))).toBe(0)
  })

  it('T4: preserves distinct Regular 400 and Bold 700 static TTF payloads for the same family without slot bleed', async () => {
    const projectDir = await mkdtemp(path.join(os.tmpdir(), 'oh-my-ppt-dual-weight-'))
    tempDirectories.push(projectDir)
    const fontsDir = path.join(projectDir, 'assets', 'fonts')
    await mkdir(fontsDir, { recursive: true })

    const regularTtf = await buildStaticTtfFromWoff2([SLICE_GU, SLICE_XING_BU, SLICE_DI], {
      familyName: 'DualWeightRound',
      bold: false,
      versionTag: 'Version 1.000 RegularSlot'
    })
    const boldTtf = await buildStaticTtfFromWoff2([SLICE_GU, SLICE_XING_BU, SLICE_DI], {
      familyName: 'DualWeightRound',
      bold: true,
      versionTag: 'Version 1.000 BoldSlot'
    })
    expect(Buffer.compare(Buffer.from(regularTtf), Buffer.from(boldTtf))).not.toBe(0)

    await Promise.all([
      writeFile(path.join(fontsDir, 'DualWeightRound-Regular.ttf'), regularTtf),
      writeFile(path.join(fontsDir, 'DualWeightRound-Bold.ttf'), boldTtf)
    ])

    const htmlPath = path.join(projectDir, 'page-1.html')
    await writeFile(
      htmlPath,
      `<style>
        @font-face { font-family: "DualWeightRound"; src: url("./assets/fonts/DualWeightRound-Regular.ttf") format("truetype"); font-weight: 400; font-style: normal; }
        @font-face { font-family: "DualWeightRound"; src: url("./assets/fonts/DualWeightRound-Bold.ttf") format("truetype"); font-weight: 700; font-style: normal; }
      </style>`,
      'utf-8'
    )

    const slides: HtmlToPptxSlide[] = [
      {
        texts: [
          { text: '星布', x: 0, y: 0, w: 3, h: 0.6, fontSize: 32, fontFace: 'DualWeightRound', bold: true },
          { text: '谷地', x: 0, y: 1, w: 3, h: 0.6, fontSize: 22, fontFace: 'DualWeightRound', bold: false }
        ]
      }
    ]

    const warnings: string[] = []
    const embeddedFonts = await collectEmbeddedFonts(projectDir, slides, {
      mode: 'always',
      pageHtmlPaths: [htmlPath],
      onWarning: (msg) => warnings.push(msg)
    })

    expect(warnings).toEqual([])
    expect(embeddedFonts).toHaveLength(2)

    const regSlot = embeddedFonts.find((f) => f.style === 'regular')!
    const boldSlot = embeddedFonts.find((f) => f.style === 'bold')!
    expect(regSlot).toBeDefined()
    expect(boldSlot).toBeDefined()
    expect(readEotHeaderNames(regSlot.ttfBuffer)).toEqual({ family: 'DualWeightRound', style: 'Regular' })
    expect(readEotHeaderNames(boldSlot.ttfBuffer)).toEqual({ family: 'DualWeightRound', style: 'Bold' })

    const regSfnt = extractEotSfntPayload(regSlot.ttfBuffer)
    const boldSfnt = extractEotSfntPayload(boldSlot.ttfBuffer)
    expect(Buffer.compare(Buffer.from(regSfnt), Buffer.from(regularTtf))).toBe(0)
    expect(Buffer.compare(Buffer.from(boldSfnt), Buffer.from(boldTtf))).toBe(0)
    expect(Buffer.compare(Buffer.from(regSfnt), Buffer.from(boldSfnt))).not.toBe(0)
  })

  it('T5: catches zero-coverage slices, partial glyph gaps, and CSS-vs-internal family name mismatches', async () => {
    // 5a. Subsetted slice (400-normal-0.woff2) whose CSS unicode-range matches but real cmap covers 0% of 星布谷地 -> skip + warn
    const dirZero = await mkdtemp(path.join(os.tmpdir(), 'oh-my-ppt-cjk-zero-'))
    tempDirectories.push(dirZero)
    await mkdir(path.join(dirZero, 'assets', 'fonts'), { recursive: true })
    await copyFile(SLICE_ZERO, path.join(dirZero, 'assets', 'fonts', 'slice-0.woff2'))
    const htmlZero = path.join(dirZero, 'page-1.html')
    await writeFile(
      htmlZero,
      `<style>
        @font-face { font-family: "Noto Sans SC"; src: url("./assets/fonts/slice-0.woff2") format("woff2"); font-weight: 400; font-style: normal; unicode-range: U+4E00-9FFF; }
      </style>`,
      'utf-8'
    )
    const zeroWarnings: string[] = []
    const zeroEmbedded = await collectEmbeddedFonts(
      dirZero,
      [{ texts: [{ text: '星布谷地', x: 0, y: 0, w: 3, h: 0.6, fontSize: 28, fontFace: 'Noto Sans SC' }] }],
      { mode: 'always', pageHtmlPaths: [htmlZero], onWarning: (m) => zeroWarnings.push(m) }
    )
    expect(zeroEmbedded).toHaveLength(0)
    expect(zeroWarnings.some((w) => w.includes('未覆盖页面用字'))).toBe(true)

    // 5b. Partial coverage: only slice-94 (星, 布) provided for 星布谷地 -> embeds with 2/4 missing warning
    const dirPartial = await mkdtemp(path.join(os.tmpdir(), 'oh-my-ppt-cjk-partial-'))
    tempDirectories.push(dirPartial)
    await mkdir(path.join(dirPartial, 'assets', 'fonts'), { recursive: true })
    await copyFile(SLICE_XING_BU, path.join(dirPartial, 'assets', 'fonts', 'slice-94.woff2'))
    const htmlPartial = path.join(dirPartial, 'page-1.html')
    await writeFile(
      htmlPartial,
      `<style>
        @font-face { font-family: "Noto Sans SC"; src: url("./assets/fonts/slice-94.woff2") format("woff2"); font-weight: 400; font-style: normal; unicode-range: U+4E00-9FFF; }
      </style>`,
      'utf-8'
    )
    const partialWarnings: string[] = []
    const partialEmbedded = await collectEmbeddedFonts(
      dirPartial,
      [{ texts: [{ text: '星布谷地', x: 0, y: 0, w: 3, h: 0.6, fontSize: 28, fontFace: 'Noto Sans SC' }] }],
      { mode: 'always', pageHtmlPaths: [htmlPartial], onWarning: (m) => partialWarnings.push(m) }
    )
    expect(partialEmbedded).toHaveLength(1)
    expect(partialWarnings.some((w) => w.includes('缺少 2/4 个字符'))).toBe(true)

    // 5c. Single-file static TTF whose internal fontFamily differs from CSS alias -> must NOT bypass rewrite
    const dirAlias = await mkdtemp(path.join(os.tmpdir(), 'oh-my-ppt-cjk-alias-'))
    tempDirectories.push(dirAlias)
    await mkdir(path.join(dirAlias, 'assets', 'fonts'), { recursive: true })
    const mismatchedTtf = await buildStaticTtfFromWoff2([SLICE_GU, SLICE_XING_BU, SLICE_DI], {
      familyName: 'InternalOriginalName',
      bold: false
    })
    await writeFile(path.join(dirAlias, 'assets', 'fonts', 'alias.ttf'), mismatchedTtf)
    const htmlAlias = path.join(dirAlias, 'page-1.html')
    await writeFile(
      htmlAlias,
      `<style>
        @font-face { font-family: "CssAliasFamily"; src: url("./assets/fonts/alias.ttf") format("truetype"); font-weight: 400; font-style: normal; }
      </style>`,
      'utf-8'
    )
    const aliasEmbedded = await collectEmbeddedFonts(
      dirAlias,
      [{ texts: [{ text: '星布谷地', x: 0, y: 0, w: 3, h: 0.6, fontSize: 28, fontFace: 'CssAliasFamily' }] }],
      { mode: 'always', pageHtmlPaths: [htmlAlias] }
    )
    expect(aliasEmbedded).toHaveLength(1)
    expect(readEotHeaderNames(aliasEmbedded[0].ttfBuffer)).toEqual({
      family: 'CssAliasFamily',
      style: 'Regular'
    })
    const rewrittenSfnt = extractEotSfntPayload(aliasEmbedded[0].ttfBuffer)
    expect(Buffer.compare(Buffer.from(rewrittenSfnt), Buffer.from(mismatchedTtf))).not.toBe(0)
  })
})

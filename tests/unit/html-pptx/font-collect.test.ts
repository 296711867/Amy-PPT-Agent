import { afterEach, describe, expect, it } from 'vitest'
import { copyFile, mkdtemp, mkdir, rm, writeFile } from 'fs/promises'
import os from 'os'
import path from 'path'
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

afterEach(async () => {
  await Promise.all(tempDirectories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })))
})

describe('PPTX font embedding', () => {
  it('embeds only the user font faces actually used by exported text', async () => {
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
    expect(embeddedFonts.map((font) => readEotHeaderNames(font.ttfBuffer)).sort((a, b) => a.family.localeCompare(b.family))).toEqual([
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

  it('writes little-endian CJK UnicodeRange & CodePageRange bitmasks in EOT header for Chinese fonts', async () => {
    const projectDir = await mkdtemp(path.join(os.tmpdir(), 'oh-my-ppt-cjk-font-'))
    tempDirectories.push(projectDir)
    const fontsDir = path.join(projectDir, 'assets', 'fonts')
    await mkdir(fontsDir, { recursive: true })

    // Use a real bundled Noto Sans SC slice containing common CJK characters
    const cjkSource = path.resolve('resources/google-fonts/Noto_Sans_SC/400-normal-0.woff2')
    await copyFile(cjkSource, path.join(fontsDir, 'noto-cjk.woff2'))

    const htmlPath = path.join(projectDir, 'page-1.html')
    await writeFile(
      htmlPath,
      `<style>
        @font-face { font-family: "Noto Sans SC"; src: url("./assets/fonts/noto-cjk.woff2") format("woff2"); font-weight: 400; font-style: normal; }
      </style>`,
      'utf-8'
    )

    const slides: HtmlToPptxSlide[] = [
      {
        texts: [{ text: '星布谷地', x: 0, y: 0, w: 3, h: 0.6, fontSize: 28, fontFace: 'Noto Sans SC', bold: false }]
      }
    ]

    const embeddedFonts = await collectEmbeddedFonts(projectDir, slides, {
      mode: 'always',
      pageHtmlPaths: [htmlPath]
    })

    expect(embeddedFonts).toHaveLength(1)
    const buf = embeddedFonts[0].ttfBuffer
    const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength)
    expect(buf[26]).toBe(0x86) // GB2312_CHARSET
    expect(view.getUint32(36, true) & 0x00000001).toBe(0x00000001) // Basic Latin
    expect(view.getUint32(40, true) & 0x08000000).toBe(0x08000000) // CJK Unified Ideographs (bit 59)
    expect(view.getUint32(52, true) & 0x00040000).toBe(0x00040000) // CP936 Simplified Chinese (bit 18)
  })
})

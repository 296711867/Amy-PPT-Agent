import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { decompress } from 'woff2-encoder'
import type { HtmlToPptxSlide } from '@arcsin1/html2pptx'
import {
  convertAndOptimizeFontFile,
  detectFontConverterCapabilities,
  detectFontMagicFormat,
  resolveVerifiedSystemFontPath,
  scanLocalSystemFonts
} from '../../../src/main/presentation/fonts/font-converter'
import {
  assertValidFontFamilyName,
  buildFontHeadTags,
  cssEscapeString,
  getUserFontFilesRoot,
  mutateUserFontRegistry,
  readUserFontRegistry,
  writeUserFontRegistry
} from '../../../src/main/presentation/fonts/font-registry'
import { collectEmbeddedFonts } from '../../../src/main/io/html-pptx/font-collect'

const tempDirs: string[] = []
const originalDataDir = process.env.AMY_PPT_DATA_DIR

afterEach(async () => {
  if (originalDataDir === undefined) delete process.env.AMY_PPT_DATA_DIR
  else process.env.AMY_PPT_DATA_DIR = originalDataDir
  await Promise.all(
    tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true }).catch(() => undefined))
  )
})

describe('lightweight font converter, local scanner, and PPTX round-trip', () => {
  it('validates font magic bytes and rejects bogus or TTC files', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'amy-font-magic-'))
    tempDirs.push(dir)

    const bogusPath = path.join(dir, 'fake.ttf')
    await fs.writeFile(bogusPath, Buffer.from('not-a-real-font-file'))
    expect(await detectFontMagicFormat(bogusPath)).toBe('unknown')
    await expect(
      convertAndOptimizeFontFile({
        inputPath: bogusPath,
        outputDir: path.join(dir, 'out'),
        baseFileName: 'fake.ttf',
        weight: 400,
        style: 'normal',
        mode: 'woff2'
      })
    ).rejects.toThrow(/文件头校验失败/)

    const ttcPath = path.join(dir, 'collection.ttc')
    await fs.writeFile(ttcPath, Buffer.from([0x74, 0x74, 0x63, 0x66, 0, 1, 0, 0, 0, 0, 0, 0]))
    expect(await detectFontMagicFormat(ttcPath)).toBe('ttc')
    await expect(
      convertAndOptimizeFontFile({
        inputPath: ttcPath,
        outputDir: path.join(dir, 'out2'),
        baseFileName: 'collection.ttc',
        weight: 400,
        style: 'normal',
        mode: 'woff2'
      })
    ).rejects.toThrow(/TTC/)
  })

  it('compresses raw TTF to lightweight WOFF2 and embeds cleanly into PPTX EOT', async () => {
    const tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'amy-font-e2e-'))
    tempDirs.push(tmpRoot)
    process.env.AMY_PPT_DATA_DIR = path.join(tmpRoot, 'userdata')

    // Decompress a bundled SIL OFL Poppins WOFF2 back to raw TTF so test is 100% self-contained & cross-platform
    const sourceWoff2 = path.resolve('resources/google-fonts/Poppins/400-normal-0.woff2')
    const rawTtfBytes = await decompress(new Uint8Array(await fs.readFile(sourceWoff2)))
    const ttfPath = path.join(tmpRoot, 'PoppinsSample.ttf')
    await fs.writeFile(ttfPath, Buffer.from(rawTtfBytes))

    const fontId = 'font_test_roundtrip'
    const outDir = path.join(getUserFontFilesRoot(), fontId)
    const converted = await convertAndOptimizeFontFile({
      inputPath: ttfPath,
      outputDir: outDir,
      baseFileName: 'PoppinsSample.ttf',
      weight: 400,
      style: 'normal',
      mode: 'woff2'
    })

    expect(converted.strategy).toBe('woff2')
    expect(converted.files).toHaveLength(1)
    expect(converted.files[0].format).toBe('woff2')
    expect(converted.optimizedSize).toBeLessThan(converted.originalSize)
    expect(converted.savingsPercent).toBeGreaterThan(20)

    await writeUserFontRegistry({
      version: 1,
      fonts: [
        {
          id: fontId,
          family: '测试品牌体 RoundTrip',
          source: 'uploaded',
          category: 'sans',
          role: ['title', 'subtitle', 'body'],
          scripts: ['latin', 'cjk'],
          createdAt: 1,
          updatedAt: 1,
          files: converted.files,
          strategy: converted.strategy,
          originalTotalSize: converted.originalSize,
          optimizedTotalSize: converted.optimizedSize
        }
      ]
    })

    const projectDir = path.join(tmpRoot, 'project')
    await fs.mkdir(projectDir, { recursive: true })
    const headTags = await buildFontHeadTags({
      titleFont: '测试品牌体 RoundTrip',
      bodyFont: '测试品牌体 RoundTrip',
      projectDir
    })
    expect(headTags).toContain('测试品牌体 RoundTrip')
    expect(headTags).toContain('format("woff2")')

    const htmlPath = path.join(projectDir, 'page-1.html')
    await fs.writeFile(htmlPath, `<!doctype html><html><head>${headTags}</head><body>Hello 2026</body></html>`)

    const slides: HtmlToPptxSlide[] = [
      {
        texts: [
          {
            text: 'Hello 2026',
            x: 0,
            y: 0,
            w: 4,
            h: 0.5,
            fontSize: 24,
            fontFace: '测试品牌体 RoundTrip'
          }
        ]
      }
    ]
    const embedded = await collectEmbeddedFonts(projectDir, slides, {
      mode: 'always',
      pageHtmlPaths: [htmlPath]
    })
    expect(embedded).toHaveLength(1)
    expect(embedded[0].fontFace).toBe('测试品牌体 RoundTrip')
    expect(embedded[0].ttfBuffer.byteLength).toBeGreaterThan(100)
  })

  it('rejects raw paths and traversal tokens in resolveVerifiedSystemFontPath', async () => {
    expect(await resolveVerifiedSystemFontPath('C:\\Windows\\Fonts\\arial.ttf')).toBeNull()
    expect(await resolveVerifiedSystemFontPath('../../../etc/passwd')).toBeNull()
    expect(await resolveVerifiedSystemFontPath('sys_notvalidhex!')).toBeNull()
    expect(await resolveVerifiedSystemFontPath('sys_0123456789abcdef')).toBeNull()

    const items = await scanLocalSystemFonts({ existingUserFamilies: new Set() })
    for (const item of items.slice(0, 10)) {
      expect(item.id).toMatch(/^sys_[a-f0-9]{16}$/)
      expect('realPath' in (item as unknown as Record<string, unknown>)).toBe(false)
    }
  })

  it('preserves unicodeRange across registry, buildFontHeadTags, and sliced PPTX font embedding', async () => {
    const tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'amy-font-slice-'))
    tempDirs.push(tmpRoot)
    process.env.AMY_PPT_DATA_DIR = path.join(tmpRoot, 'userdata')

    const fontId = 'font_sliced_cjk'
    const outDir = path.join(getUserFontFilesRoot(), fontId)
    await fs.mkdir(outDir, { recursive: true })

    // Dynamically pick two real bundled Noto Sans SC woff2 slices: Latin + a CJK slice containing '中' (U+4E2D)
    const notoDir = path.resolve('resources/google-fonts/Noto_Sans_SC')
    const facesCss = await fs.readFile(path.join(notoDir, 'faces.css'), 'utf8')
    const blocks = facesCss.split(/@font-face\s*\{/).slice(1)
    const parsedFaces = blocks
      .map((block) => {
        const file = block.match(/url\(\s*"\.\/([^"]+\.woff2)"\s*\)/)?.[1] || ''
        const weight = block.match(/font-weight:\s*(\d+)/)?.[1] || ''
        const unicodeRange = block.match(/unicode-range:\s*([^;\}]+)/)?.[1]?.trim() || ''
        return { file, weight, unicodeRange }
      })
      .filter((f) => f.file && f.weight === '400' && f.unicodeRange)

    const latinFace = parsedFaces.find((f) => /U\+0000-00FF|U\+20-7E|U\+0020/i.test(f.unicodeRange)) || parsedFaces[0]
    const cjkFace = parsedFaces.find((f) => f.file !== latinFace.file && /U\+4E/i.test(f.unicodeRange)) || parsedFaces[1]
    expect(latinFace).toBeTruthy()
    expect(cjkFace).toBeTruthy()

    await fs.copyFile(path.join(notoDir, latinFace.file), path.join(outDir, 'chunk-0.woff2'))
    await fs.copyFile(path.join(notoDir, cjkFace.file), path.join(outDir, 'chunk-1.woff2'))
    const r0 = latinFace.unicodeRange
    const r1 = cjkFace.unicodeRange

    await writeUserFontRegistry({
      version: 1,
      fonts: [
        {
          id: fontId,
          family: 'Sliced CJK Demo',
          source: 'uploaded',
          category: 'sans',
          role: ['title', 'subtitle', 'body'],
          scripts: ['cjk', 'latin'],
          createdAt: 1,
          updatedAt: 1,
          strategy: 'unicode-split',
          chunkCount: 2,
          files: [
            { file: 'chunk-0.woff2', weight: 400, style: 'normal', format: 'woff2', unicodeRange: r0 },
            { file: 'chunk-1.woff2', weight: 400, style: 'normal', format: 'woff2', unicodeRange: r1 }
          ]
        }
      ]
    })

    const projectDir = path.join(tmpRoot, 'project')
    await fs.mkdir(projectDir, { recursive: true })
    const headTags = await buildFontHeadTags({
      titleFont: 'Sliced CJK Demo',
      bodyFont: 'Sliced CJK Demo',
      projectDir
    })
    expect(headTags).toContain(`unicode-range:${r0}`)
    expect(headTags).toContain(`unicode-range:${r1}`)

    const cjkCodeMatch = r1.match(/U\+([0-9A-F]{4})/i)
    const sampleCjkChar = cjkCodeMatch ? String.fromCodePoint(Number.parseInt(cjkCodeMatch[1], 16)) : '中'
    const htmlPath = path.join(projectDir, 'page-1.html')
    await fs.writeFile(
      htmlPath,
      `<!doctype html><html><head>${headTags}</head><body>Hello ${sampleCjkChar}</body></html>`
    )
    const embedded = await collectEmbeddedFonts(
      projectDir,
      [
        {
          texts: [
            {
              text: `Hello ${sampleCjkChar}`,
              x: 0,
              y: 0,
              w: 2,
              h: 0.4,
              fontSize: 18,
              fontFace: 'Sliced CJK Demo'
            }
          ]
        }
      ],
      { mode: 'always', pageHtmlPaths: [htmlPath] }
    )
    expect(embedded).toHaveLength(1)
    expect(embedded[0].ttfBuffer[26]).toBe(0x86) // CJK charset detected from merged CJK+Latin slices
  })

  it('reports converter capabilities cleanly', async () => {
    const caps = await detectFontConverterCapabilities()
    expect(caps.woff2Available).toBe(true)
    expect(typeof caps.unicodeSplitAvailable).toBe('boolean')
  })

  it('serializes concurrent registry mutations without lost updates', async () => {
    const tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'amy-font-mutex-'))
    tempDirs.push(tmpRoot)
    process.env.AMY_PPT_DATA_DIR = path.join(tmpRoot, 'userdata')

    await Promise.all([
      mutateUserFontRegistry(async (registry) => {
        await new Promise((r) => setTimeout(r, 25))
        return {
          next: {
            version: 1,
            fonts: [
              ...registry.fonts,
              {
                id: 'font_a',
                family: 'Concurrent Alpha',
                source: 'uploaded',
                category: 'sans',
                role: ['title', 'subtitle', 'body'],
                scripts: ['latin'],
                createdAt: 1,
                updatedAt: 1,
                files: [{ file: 'a.woff2', weight: 400, style: 'normal', format: 'woff2' }]
              }
            ]
          },
          result: 'a'
        }
      }),
      mutateUserFontRegistry(async (registry) => {
        await new Promise((r) => setTimeout(r, 5))
        return {
          next: {
            version: 1,
            fonts: [
              ...registry.fonts,
              {
                id: 'font_b',
                family: 'Concurrent Beta',
                source: 'uploaded',
                category: 'sans',
                role: ['title', 'subtitle', 'body'],
                scripts: ['latin'],
                createdAt: 1,
                updatedAt: 1,
                files: [{ file: 'b.woff2', weight: 700, style: 'normal', format: 'woff2' }]
              }
            ]
          },
          result: 'b'
        }
      })
    ])

    const finalReg = await readUserFontRegistry()
    expect(finalReg.fonts.map((f) => f.id).sort()).toEqual(['font_a', 'font_b'])
  })

  it('handles Chinese file paths and serves repeated conversions from disk cache', async () => {
    const tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'amy-font-zhpath-'))
    tempDirs.push(tmpRoot)
    process.env.AMY_PPT_DATA_DIR = path.join(tmpRoot, 'userdata')

    const zhDir = path.join(tmpRoot, '中文字体 目录')
    await fs.mkdir(zhDir, { recursive: true })
    const sourceWoff2 = path.resolve('resources/google-fonts/Poppins/400-normal-0.woff2')
    const rawTtfBytes = await decompress(new Uint8Array(await fs.readFile(sourceWoff2)))
    const zhTtfPath = path.join(zhDir, '思源样例字体.ttf')
    await fs.writeFile(zhTtfPath, Buffer.from(rawTtfBytes))

    const out1 = path.join(tmpRoot, 'out1')
    const res1 = await convertAndOptimizeFontFile({
      inputPath: zhTtfPath,
      outputDir: out1,
      baseFileName: '思源样例字体.ttf',
      weight: 400,
      style: 'normal',
      mode: 'woff2'
    })
    expect(res1.strategy).toBe('woff2')
    expect(res1.files).toHaveLength(1)

    const out2 = path.join(tmpRoot, 'out2')
    const t0 = Date.now()
    const res2 = await convertAndOptimizeFontFile({
      inputPath: zhTtfPath,
      outputDir: out2,
      baseFileName: 'second-copy.ttf',
      weight: 400,
      style: 'normal',
      mode: 'woff2'
    })
    const elapsedMs = Date.now() - t0
    expect(res2.sourceSha256).toBe(res1.sourceSha256)
    expect(res2.optimizedSize).toBe(res1.optimizedSize)
    expect(elapsedMs).toBeLessThan(1500)
  })

  it('blocks XSS style-breakout payloads in font family names and CSS escaping', () => {
    expect(() => assertValidFontFamilyName('Evil</style><script>alert(1)</script>')).toThrow(/非法字符/)
    expect(() => assertValidFontFamilyName('Bad"Quote')).toThrow(/非法字符/)
    expect(() => assertValidFontFamilyName('Bad;Injection')).toThrow(/非法字符/)
    expect(assertValidFontFamilyName('HarmonyOS Sans SC')).toBe('HarmonyOS Sans SC')
    const escaped = cssEscapeString('A</style>"B')
    expect(escaped).not.toContain('</style>')
    expect(escaped).toContain('\\3c ')
  })

  it('surfaces user-visible warnings when a sliced font has corrupted chunks or missing glyphs', async () => {
    const tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'amy-font-corrupt-'))
    tempDirs.push(tmpRoot)
    const projectDir = path.join(tmpRoot, 'project')
    const userDir = path.join(projectDir, 'assets', 'fonts', 'user-fonts', 'broken-font')
    await fs.mkdir(userDir, { recursive: true })

    // 1 valid Latin slice + 1 corrupted CJK slice
    const validSlice = path.resolve('resources/google-fonts/Poppins/400-normal-0.woff2')
    await fs.copyFile(validSlice, path.join(userDir, 'chunk-0.woff2'))
    await fs.writeFile(path.join(userDir, 'chunk-1.woff2'), Buffer.from('corrupted-woff2-bytes'))

    const htmlPath = path.join(projectDir, 'page-1.html')
    await fs.writeFile(
      htmlPath,
      `<style>
        @font-face { font-family: "Broken Slice Font"; src: url("./assets/fonts/user-fonts/broken-font/chunk-0.woff2") format("woff2"); font-weight: 400; font-style: normal; unicode-range: U+0000-00FF; }
        @font-face { font-family: "Broken Slice Font"; src: url("./assets/fonts/user-fonts/broken-font/chunk-1.woff2") format("woff2"); font-weight: 400; font-style: normal; unicode-range: U+4E00-9FFF; }
      </style>`,
      'utf-8'
    )

    const collectedWarnings: string[] = []
    await collectEmbeddedFonts(
      projectDir,
      [
        {
          texts: [
            {
              text: 'Hello 中文',
              x: 0,
              y: 0,
              w: 4,
              h: 0.5,
              fontSize: 20,
              fontFace: 'Broken Slice Font'
            }
          ]
        }
      ],
      {
        mode: 'always',
        pageHtmlPaths: [htmlPath],
        onWarning: (msg) => collectedWarnings.push(msg)
      }
    )

    expect(collectedWarnings.some((w) => w.includes('损坏'))).toBe(true)
  })
})

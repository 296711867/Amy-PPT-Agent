import fs from 'node:fs'
import path from 'node:path'
import * as cheerio from 'cheerio'
import { unzipSync, zipSync } from 'fflate'
import type { LayoutRulesProfile } from '@shared/layout-rules'
import type { DesignerValidationContext } from '@shared/designer/types'
import { resolveSlideSize, type SlideSizePreset } from '@shared/slide-size'
import {
  validatePageQuality,
  type QualityViolation
} from '@main/presentation/html/page-quality-validator'
import { escapeHtml } from '@main/presentation/html/escape'
import { withRenderPage } from '../renderer/chromium'
import { detectImageBufferFormat } from './image-tools'

export interface CustomSlideInput {
  title: string
  html: string
  bg?: string
  layoutIntent?: string
}

export interface SlideQualityCheckResult {
  pageNumber: number
  title: string
  passed: boolean
  errors: QualityViolation[]
  warnings: QualityViolation[]
}

export interface RenderedSlideAudit {
  scrollOverflowX: number
  scrollOverflowY: number
  minFontPx: number
  maxFontPx: number
  tinyTexts: Array<{ text: string; fs: number }>
  bottomClutter: Array<{ text: string; fs: number; bottom: number }>
  outOfBounds: Array<{ text: string; rect: { l: number; t: number; r: number; b: number } }>
  canvasCount: number
  svgCount: number
  brokenImages: string[]
  distortedImages: Array<{ src: string; naturalRatio: number; renderedRatio: number; distortionPct: number }>
  clippedImages: Array<{
    src: string
    objectFit: string
    naturalRatio: number
    renderedRatio: number
    ratioMismatch: number
    cropRatio?: number
  }>
  underfilledImageSlots?: Array<{
    src: string
    slotCoveragePct: number
    imgSize: string
    slotSize: string
  }>
  orphanLines: Array<{ text: string; tailChars: number }>
  hasEmoji: boolean
  navigationError: string | null
  consoleErrors: string[]
  pageErrors: string[]
}

export interface PptxEmbeddedFontReport {
  typeface: string
  hasRegular: boolean
  hasBold: boolean
  hasItalic: boolean
  hasBoldItalic: boolean
}

export interface PptxArchiveInspection {
  slideCount: number
  mediaFileCount: number
  nativeChartCount: number
  embeddedWorkbookCount: number
  slideSizeXml: string
  totalEditableTextRuns: number
  embeddedFontCount: number
  embeddedFontFiles: string[]
  embeddedFonts: PptxEmbeddedFontReport[]
  usedTypefaces: string[]
  slides: Array<{
    slide: string
    editableTextRuns: number
    sampleTexts: string[]
  }>
}

const SAFE_HEX_COLOR_RE = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/
const SAFE_RGB_COLOR_RE = /^rgba?\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}(?:\s*,\s*(?:0|1|0?\.\d+))?\s*\)$/
const SAFE_NAMED_COLORS = new Set(['white', 'black', 'transparent'])

/** Strictly sanitize CSS background color to block </style> / CSS injection. */
export function sanitizeSlideBackgroundColor(raw?: string): string {
  const trimmed = (raw || '').trim()
  if (!trimmed) return '#ffffff'
  if (
    SAFE_HEX_COLOR_RE.test(trimmed) ||
    SAFE_RGB_COLOR_RE.test(trimmed) ||
    SAFE_NAMED_COLORS.has(trimmed.toLowerCase())
  ) {
    return trimmed
  }
  return '#ffffff'
}

/** Escape JSON embedded inside <script type="application/json"> so </script> can never break out. */
export function safeJsonForScriptTag(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029')
}

/** Sanitize external remote scripts, stylesheets, base/meta-refresh redirects, iframes, and inline event handlers. */
function stripUnsafeRemoteResources(html: string, isFullDoc: boolean): string {
  const $ = cheerio.load(html, { scriptingEnabled: false }, isFullDoc)
  const unsafeUrlRe = /^(?:https?:|\/\/|data:|javascript:|file:|blob:|\\\\)/i
  $('base').remove()
  $('meta[http-equiv]').each((_i, el) => {
    const equiv = ($(el).attr('http-equiv') || '').trim().toLowerCase()
    if (equiv === 'refresh') $(el).remove()
  })
  $('script[src]').each((_i, el) => {
    const src = ($(el).attr('src') || '').trim()
    if (unsafeUrlRe.test(src)) {
      $(el).remove()
    }
  })
  $('link[href]').each((_i, el) => {
    const href = ($(el).attr('href') || '').trim()
    if (unsafeUrlRe.test(href)) {
      $(el).remove()
    }
  })
  $('style').each((_i, el) => {
    const css = $(el).html() || ''
    const cleaned = css
      .replace(/@import\s+(?:url\(\s*)?['"]?(?:https?:|\/\/|file:|data:)[^;)]*\)?['"]?[^;]*;?/gi, '')
      .replace(/url\(\s*['"]?(?:https?:|\/\/|file:|javascript:)[^)]*\)/gi, 'none')
    if (cleaned !== css) $(el).html(cleaned)
  })
  $('iframe, object, embed').remove()
  $('*').each((_i, el) => {
    const attribs = (el as { attribs?: Record<string, string> }).attribs
    if (!attribs) return
    for (const attr of Object.keys(attribs)) {
      if (/^on[a-z]/i.test(attr)) {
        $(el).removeAttr(attr)
      }
    }
  })
  return isFullDoc ? $.html() : $.root().html() || html
}

/** Detect whether input HTML is already a full standalone HTML document. */
function isFullHtmlDocument(rawHtml: string): boolean {
  const trimmed = rawHtml.trim()
  return /^<!doctype\s+html/i.test(trimmed) || /^<html[\s>]/i.test(trimmed)
}

/**
 * Wrap a custom slide HTML fragment (or normalize an existing full slide doc)
 * into Amy-PPT's official offline-capable page shell with exact canvas dimensions.
 */
export function wrapCustomSlideHtml(args: {
  pageNumber: number
  pageId: string
  title: string
  html: string
  bg?: string
  slideSize: SlideSizePreset
  layoutIntent?: string
}): string {
  const { pageNumber, pageId, title, slideSize } = args
  const layoutIntent = (args.layoutIntent || (pageNumber === 1 ? 'cover' : 'concept')).trim()
  const bg = sanitizeSlideBackgroundColor(args.bg)
  const safeTitle = escapeHtml(title || `第 ${pageNumber} 页`)
  const rawInput = args.html || ''
  const isFullDoc = isFullHtmlDocument(rawInput)
  const cleanedHtml = stripUnsafeRemoteResources(rawInput, isFullDoc)

  if (isFullDoc) {
    const $ = cheerio.load(cleanedHtml, { scriptingEnabled: false })
    if (!$('link[rel="icon"]').length) {
      $('head').prepend('<link rel="icon" href="data:," />')
    }
    const $body = $('body')
    if (!$body.attr('data-page-id')) $body.attr('data-page-id', pageId)
    if (!$body.attr('data-ppt-page-number')) $body.attr('data-ppt-page-number', String(pageNumber))
    const $root = $('.ppt-page-root').first()
    if ($root.length > 0) {
      $root.attr('data-ppt-guard-root', '1')
      $root.attr('data-ppt-slide-size-id', slideSize.id)
      $root.attr('data-ppt-width', String(slideSize.width))
      $root.attr('data-ppt-height', String(slideSize.height))
      $root.attr('data-ppt-layout-intent', layoutIntent)
    }
    return $.html()
  }

  // Extract inline <script> and <style> blocks from fragment so they mount cleanly
  const $frag = cheerio.load(`<div id="__amy_frag_root__">${cleanedHtml}</div>`, {
    scriptingEnabled: false
  })
  const extractedStyles: string[] = []
  const extractedScripts: string[] = []
  $frag('#__amy_frag_root__ style').each((_i, el) => {
    extractedStyles.push($frag.html(el) || '')
    $frag(el).remove()
  })
  $frag('#__amy_frag_root__ script').each((_i, el) => {
    extractedScripts.push($frag.html(el) || '')
    $frag(el).remove()
  })
  const innerBody = $frag('#__amy_frag_root__').html() || ''

  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <link rel="icon" href="data:," />
  <title>${safeTitle}</title>
  <script src="./assets/anime.v4.js"></script>
  <script src="./assets/tailwindcss.v3.js"></script>
  <script src="./assets/chart.v4.js"></script>
  <script src="./assets/ppt-runtime.js"></script>
  <style id="ppt-page-guard-style">
    :root {
      --ppt-page-bg: ${bg};
      --ppt-slide-width: ${slideSize.width}px;
      --ppt-slide-height: ${slideSize.height}px;
      --ppt-system-sans: "Microsoft YaHei", "PingFang SC", "Noto Sans SC", "Segoe UI", Arial, sans-serif;
    }
    *, *::before, *::after { box-sizing: border-box; }
    html, body {
      margin: 0;
      padding: 0;
      width: ${slideSize.width}px;
      height: ${slideSize.height}px;
      overflow: hidden;
      background: ${bg};
      font-family: var(--ppt-system-sans);
      -webkit-font-smoothing: antialiased;
    }
    .ppt-page-root[data-ppt-guard-root="1"] {
      position: relative;
      width: ${slideSize.width}px;
      height: ${slideSize.height}px;
      overflow: hidden;
      isolation: isolate;
      background: ${bg};
    }
    .ppt-page-fit-scope, .ppt-page-content {
      position: relative;
      width: 100%;
      height: 100%;
      overflow: hidden;
    }
    .ppt-page-content > [data-page-scaffold="1"] {
      width: 100%;
      height: 100%;
      position: relative;
      overflow: hidden;
      background: ${bg};
    }
    .ppt-page-content [data-page-scaffold="1"] > main[data-role="content"] {
      width: 100%;
      height: 100%;
      position: relative;
    }
  </style>
  ${extractedStyles.join('\n  ')}
</head>
<body data-page-id="${pageId}" data-ppt-page-number="${pageNumber}">
  <main class="ppt-page-root" data-ppt-guard-root="1" data-ppt-slide-size-id="${slideSize.id}" data-ppt-width="${slideSize.width}" data-ppt-height="${slideSize.height}" data-ppt-page-number="${pageNumber}" data-ppt-layout-intent="${escapeHtml(layoutIntent)}">
    <div class="ppt-page-fit-scope">
      <div class="ppt-page-content">
        <section data-page-scaffold="1">
          <main data-block-id="content" data-role="content">
            ${innerBody}
          </main>
        </section>
      </div>
    </div>
  </main>
  ${extractedScripts.join('\n  ')}
</body>
</html>`
}

/** Validate slide HTML against Amy-PPT's real Unified Anti-Habit & Quality Harness. */
export function checkCustomSlideQuality(args: {
  pageNumber: number
  title: string
  html: string
  slideSize: SlideSizePreset
  layoutRules?: LayoutRulesProfile
  layoutIntent?: string
  designerContext?: DesignerValidationContext
}): SlideQualityCheckResult {
  const violations = validatePageQuality(args.html, args.slideSize, {
    layoutRules: args.layoutRules,
    layoutIntent: args.layoutIntent,
    designerContext: args.designerContext
  })
  const errors = violations.filter((v) => v.severity === 'error')
  const warnings = violations.filter((v) => v.severity === 'warn')
  return {
    pageNumber: args.pageNumber,
    title: args.title,
    passed: errors.length === 0,
    errors,
    warnings
  }
}

export interface CustomDeckImageAsset {
  fileName: string
  sourcePath: string
}

export interface CustomDeckFontAsset {
  fileName: string
  sourcePath: string
}

/** Detect valid TTF / OTF / WOFF / WOFF2 font magic header bytes. */
export function detectFontBufferFormat(buf: Buffer): 'ttf' | 'otf' | 'woff' | 'woff2' | null {
  if (buf.byteLength < 4) return null
  const b0 = buf[0]
  const b1 = buf[1]
  const b2 = buf[2]
  const b3 = buf[3]
  if (b0 === 0x77 && b1 === 0x4f && b2 === 0x46 && b3 === 0x32) return 'woff2'
  if (b0 === 0x77 && b1 === 0x4f && b2 === 0x46 && b3 === 0x46) return 'woff'
  if (b0 === 0x4f && b1 === 0x54 && b2 === 0x54 && b3 === 0x4f) return 'otf'
  if (
    (b0 === 0x00 && b1 === 0x01 && b2 === 0x00 && b3 === 0x00) ||
    (b0 === 0x74 && b1 === 0x72 && b2 === 0x75 && b3 === 0x65)
  ) {
    return 'ttf'
  }
  return null
}

/** Build an Amy-PPT importable zip archive from wrapped slides, optional local images/fonts, and offline runtime assets. */
export function buildCustomDeckZipBuffer(args: {
  title: string
  slides: Array<{ pageNumber: number; pageId: string; title: string; html: string }>
  slideSize: SlideSizePreset
  resourcesRoot: string
  assets?: CustomDeckImageAsset[]
  fonts?: CustomDeckFontAsset[]
}): Buffer {
  const { title, slides, slideSize, resourcesRoot } = args
  const safeDeckTitle = escapeHtml(title || 'Amy-PPT Deck')
  const pagesDataJson = safeJsonForScriptTag(
    slides.map((p) => ({
      pageNumber: p.pageNumber,
      pageId: p.pageId,
      title: p.title,
      htmlPath: `${p.pageId}.html`
    }))
  )
  const framesHtml = slides
    .map(
      (p, i) =>
        `<iframe class="ppt-preview-frame${i === 0 ? ' active' : ''}" data-page-id="${p.pageId}" data-src="./${p.pageId}.html" src="${i === 0 ? `./${p.pageId}.html` : ''}" title="${escapeHtml(p.title)}"></iframe>`
    )
    .join('\n')
  const thumbsHtml = slides
    .map(
      (p, i) =>
        `<button class="ppt-thumb-item${i === 0 ? ' active' : ''}" data-index="${i}"><div class="ppt-thumb-index">P${p.pageNumber}</div><div class="ppt-thumb-title">${escapeHtml(p.title)}</div></button>`
    )
    .join('\n')

  const indexHtml = `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <link rel="icon" href="data:," />
  <title>${safeDeckTitle}</title>
  <style>
    :root { --ppt-slide-width: ${slideSize.width}px; --ppt-slide-height: ${slideSize.height}px; }
    * { box-sizing: border-box; }
    html, body { margin: 0; width: 100%; height: 100%; background: #0f172a; overflow: hidden; font-family: "Microsoft YaHei", sans-serif; }
    .ppt-layout, .ppt-stage, .ppt-preview-viewport { width: 100%; height: 100%; position: relative; overflow: hidden; }
    .ppt-preview-frame { position: absolute; left: 0; top: 0; width: ${slideSize.width}px; height: ${slideSize.height}px; transform-origin: top left; border: none; display: none; }
    .ppt-preview-frame.active { display: block; }
    .ppt-deck-switcher { position: fixed; right: 20px; bottom: 80px; width: 320px; max-height: 60vh; overflow: auto; display: none; padding: 12px; background: #1e293b; border-radius: 12px; }
    .ppt-deck-switcher.open { display: block; }
    .ppt-thumb-item { width: 100%; text-align: left; border: 1px solid #334155; background: #0f172a; color: #f8fafc; padding: 10px 12px; border-radius: 8px; cursor: pointer; margin-bottom: 8px; }
    .ppt-thumb-item.active { border-color: #38bdf8; }
    .ppt-controls { position: fixed; left: 50%; bottom: 18px; transform: translateX(-50%); display: flex; align-items: center; gap: 8px; padding: 8px 12px; border-radius: 12px; background: rgba(15,23,42,0.9); }
    .ppt-control-btn { border: 1px solid #334155; background: #1e293b; color: #f8fafc; padding: 6px 12px; border-radius: 8px; font-size: 13px; cursor: pointer; }
    .ppt-indicator { min-width: 64px; text-align: center; color: #e2e8f0; font-size: 13px; font-weight: 600; }
    body.present .ppt-controls, body.present .ppt-deck-switcher { display: none !important; }
  </style>
</head>
<body>
  <div class="ppt-layout">
    <section class="ppt-stage">
      <div id="frameViewport" class="ppt-preview-viewport">
        ${framesHtml}
      </div>
    </section>
  </div>
  <aside class="ppt-deck-switcher" id="deckSwitcher">
    <div id="thumbs">${thumbsHtml}</div>
  </aside>
  <div class="ppt-controls">
    <button class="ppt-control-btn" id="prevBtn">上一页</button>
    <div class="ppt-indicator" id="indicator">1 / ${slides.length}</div>
    <button class="ppt-control-btn" id="nextBtn">下一页</button>
    <button class="ppt-control-btn" id="tabsBtn">目录</button>
    <button class="ppt-control-btn" id="presentBtn">纯净演示</button>
    <button class="ppt-control-btn" id="fullscreenBtn">全屏</button>
  </div>
  <script type="application/json" id="pages-data">${pagesDataJson}</script>
  <script type="application/json" id="deck-metadata">${safeJsonForScriptTag({
    slideSizeId: slideSize.id,
    width: slideSize.width,
    height: slideSize.height
  })}</script>
  <script src="./assets/anime.v4.js"></script>
  <script src="./assets/index-runtime.js"></script>
</body>
</html>`

  const entries: Record<string, Uint8Array> = {
    'index.html': Buffer.from(indexHtml, 'utf8')
  }
  for (const slide of slides) {
    entries[`${slide.pageId}.html`] = Buffer.from(slide.html, 'utf8')
  }
  const bundledAssets = ['ppt-runtime.js', 'chart.v4.js', 'anime.v4.js', 'tailwindcss.v3.js', 'index-runtime.js']
  for (const assetName of bundledAssets) {
    const assetPath = path.join(resourcesRoot, assetName)
    if (fs.existsSync(assetPath)) {
      entries[`assets/${assetName}`] = new Uint8Array(fs.readFileSync(assetPath))
    }
  }
  const MAX_DECK_ASSET_BYTES = 15 * 1024 * 1024
  const SAFE_ASSET_NAME_RE = /^[a-zA-Z0-9._-]{1,80}$/
  if (Array.isArray(args.assets)) {
    for (const asset of args.assets) {
      const rawName = String(asset.fileName || '').trim()
      if (
        !rawName ||
        !SAFE_ASSET_NAME_RE.test(rawName) ||
        rawName === '.' ||
        rawName === '..' ||
        rawName.includes('..')
      ) {
        throw new Error(`Invalid deck image asset fileName: "${rawName}"`)
      }
      if (!asset.sourcePath || asset.sourcePath.includes('\0')) {
        throw new Error(`Invalid sourcePath for deck image asset: "${rawName}"`)
      }
      const resolvedSrc = path.resolve(asset.sourcePath)
      let st: fs.Stats
      try {
        st = fs.lstatSync(resolvedSrc)
      } catch {
        throw new Error(`Deck image asset not found: ${resolvedSrc}`)
      }
      if (st.isSymbolicLink() || !st.isFile()) {
        throw new Error(`Deck image asset must be a regular non-symlink file: ${rawName}`)
      }
      if (st.size <= 0 || st.size > MAX_DECK_ASSET_BYTES) {
        throw new Error(`Deck image asset "${rawName}" exceeds 15MB limit or is empty.`)
      }
      const buf = fs.readFileSync(resolvedSrc)
      const isSvg =
        rawName.toLowerCase().endsWith('.svg') &&
        /<svg[\s>]/i.test(buf.subarray(0, 512).toString('utf8'))
      if (!isSvg && !detectImageBufferFormat(buf)) {
        throw new Error(
          `Deck image asset "${rawName}" is not a valid PNG, JPEG, WebP, GIF, or SVG image.`
        )
      }
      entries[`assets/images/${rawName}`] = new Uint8Array(buf)
    }
  }
  const MAX_DECK_FONT_BYTES = 20 * 1024 * 1024
  if (Array.isArray(args.fonts)) {
    for (const fontAsset of args.fonts) {
      const rawName = String(fontAsset.fileName || '').trim()
      if (
        !rawName ||
        !SAFE_ASSET_NAME_RE.test(rawName) ||
        rawName === '.' ||
        rawName === '..' ||
        rawName.includes('..')
      ) {
        throw new Error(`Invalid deck font asset fileName: "${rawName}"`)
      }
      const ext = path.extname(rawName).toLowerCase()
      if (ext !== '.ttf' && ext !== '.otf' && ext !== '.woff' && ext !== '.woff2') {
        throw new Error(`Unsupported deck font asset extension: "${rawName}". Allowed: .ttf, .otf, .woff, .woff2.`)
      }
      if (!fontAsset.sourcePath || fontAsset.sourcePath.includes('\0')) {
        throw new Error(`Invalid sourcePath for deck font asset: "${rawName}"`)
      }
      const resolvedSrc = path.resolve(fontAsset.sourcePath)
      let st: fs.Stats
      try {
        st = fs.lstatSync(resolvedSrc)
      } catch {
        throw new Error(`Deck font asset not found: ${resolvedSrc}`)
      }
      if (st.isSymbolicLink() || !st.isFile()) {
        throw new Error(`Deck font asset must be a regular non-symlink file: ${rawName}`)
      }
      if (st.size <= 0 || st.size > MAX_DECK_FONT_BYTES) {
        throw new Error(`Deck font asset "${rawName}" exceeds 20MB limit or is empty.`)
      }
      const buf = fs.readFileSync(resolvedSrc)
      const detected = detectFontBufferFormat(buf)
      if (!detected || `.${detected}` !== ext) {
        throw new Error(
          `Deck font asset "${rawName}" failed magic-byte validation (detected: ${detected || 'unknown'}).`
        )
      }
      entries[`assets/fonts/${rawName}`] = new Uint8Array(buf)
    }
  }
  return Buffer.from(zipSync(entries))
}

/** Render a live preview URL in headless Chromium at exact slide size and audit DOM + Anti-Habits. */
export async function renderAndAuditSlide(args: {
  url: string
  slideSize: SlideSizePreset
  screenshotPath: string
}): Promise<{ audit: RenderedSlideAudit; screenshotPath: string; pngBuffer: Buffer }> {
  const { url, slideSize, screenshotPath } = args
  fs.mkdirSync(path.dirname(screenshotPath), { recursive: true })

  return withRenderPage(
    {
      width: slideSize.width,
      height: slideSize.height,
      deviceScaleFactor: 1
    },
    async (page) => {
      const consoleErrors: string[] = []
      const pageErrors: string[] = []
      const onConsole = (msg: { type: () => string; text: () => string }): void => {
        if (msg.type() === 'error') consoleErrors.push(msg.text())
      }
      const onPageError = (err: Error): void => {
        pageErrors.push(err.message)
      }
      page.on('console', onConsole)
      page.on('pageerror', onPageError)

      try {
        let navigationError: string | null = null
        try {
          const navResp = await page.goto(url, { waitUntil: 'networkidle', timeout: 25_000 })
          if (navResp && navResp.status() >= 400) {
            navigationError = `HTTP ${navResp.status()} loading slide preview`
          }
        } catch (err) {
          navigationError = err instanceof Error ? err.message : String(err)
        }
        await page.evaluate(async () => {
          if (document.fonts) {
            await document.fonts.ready
          }
        })
        await page.waitForTimeout(450)

        const rawAudit = await page.evaluate(() => {
          const vw = window.innerWidth
          const vh = window.innerHeight
          const scrollOverflowX = Math.max(
            0,
            document.documentElement.scrollWidth - vw,
            document.body.scrollWidth - vw
          )
          const scrollOverflowY = Math.max(
            0,
            document.documentElement.scrollHeight - vh,
            document.body.scrollHeight - vh
          )

          const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
          const seen = new Set<Element>()
          const fonts: number[] = []
          const tinyTexts: Array<{ text: string; fs: number }> = []
          const bottomClutter: Array<{ text: string; fs: number; bottom: number }> = []
          const outOfBounds: Array<{
            text: string
            rect: { l: number; t: number; r: number; b: number }
          }> = []

          let node: Node | null
          while ((node = walker.nextNode())) {
            const text = (node.nodeValue || '').trim()
            if (!text) continue
            const el = node.parentElement
            if (!el || seen.has(el) || el.tagName === 'SCRIPT' || el.tagName === 'STYLE') continue
            seen.add(el)
            const st = getComputedStyle(el)
            if (st.display === 'none' || st.visibility === 'hidden' || Number(st.opacity) === 0) {
              continue
            }
            const r = el.getBoundingClientRect()
            if (r.width === 0 || r.height === 0) continue
            const fsPx = Math.round((parseFloat(st.fontSize) || 0) * 10) / 10
            fonts.push(fsPx)
            if (fsPx > 0 && fsPx < 17.5) tinyTexts.push({ text: text.slice(0, 48), fs: fsPx })
            if (r.bottom > vh * 0.93 && fsPx <= 16) {
              bottomClutter.push({
                text: text.slice(0, 48),
                fs: fsPx,
                bottom: Math.round(r.bottom)
              })
            }
            if (r.right > vw + 2 || r.bottom > vh + 2 || r.left < -2 || r.top < -2) {
              outOfBounds.push({
                text: text.slice(0, 40),
                rect: {
                  l: Math.round(r.left),
                  t: Math.round(r.top),
                  r: Math.round(r.right),
                  b: Math.round(r.bottom)
                }
              })
            }
          }

          const brokenImages: string[] = []
          const distortedImages: Array<{
            src: string
            naturalRatio: number
            renderedRatio: number
            distortionPct: number
          }> = []
          const clippedImages: Array<{
            src: string
            objectFit: string
            naturalRatio: number
            renderedRatio: number
            ratioMismatch: number
            cropRatio?: number
          }> = []
          const underfilledImageSlots: Array<{
            src: string
            slotCoveragePct: number
            imgSize: string
            slotSize: string
          }> = []
          for (const img of Array.from(document.querySelectorAll('img'))) {
            const src = img.getAttribute('src') || '(empty)'
            if (!img.complete || img.naturalWidth === 0 || img.naturalHeight === 0) {
              brokenImages.push(src)
              continue
            }
            const st = getComputedStyle(img)
            const r = img.getBoundingClientRect()
            if (r.width > 10 && r.height > 10) {
              const natRatio = img.naturalWidth / img.naturalHeight
              const renRatio = r.width / r.height
              const ratioFactor = Math.max(natRatio / renRatio, renRatio / natRatio)
              const distortion = ratioFactor - 1
              // Only object-fit: fill stretches aspect ratio; none/scale-down preserve native aspect ratio
              if (st.objectFit === 'fill' && distortion > 0.12) {
                distortedImages.push({
                  src: src.slice(0, 80),
                  naturalRatio: Math.round(natRatio * 100) / 100,
                  renderedRatio: Math.round(renRatio * 100) / 100,
                  distortionPct: Math.round(distortion * 100)
                })
              } else if (st.objectFit === 'cover' && ratioFactor > 1.55) {
                clippedImages.push({
                  src: src.slice(0, 80),
                  objectFit: st.objectFit,
                  naturalRatio: Math.round(natRatio * 100) / 100,
                  renderedRatio: Math.round(renRatio * 100) / 100,
                  ratioMismatch: Math.round(ratioFactor * 100) / 100,
                  cropRatio: Math.round((1 - 1 / ratioFactor) * 100) / 100
                })
              }

              // Detect photo slots with overflow:hidden where a single non-logo photo fails to fill its frame
              const parent = img.parentElement
              const isLogoLike = /logo|icon|badge/i.test(src) || st.objectFit === 'contain'
              if (
                parent &&
                !isLogoLike &&
                parent.childElementCount === 1 &&
                (parent.textContent || '').trim().length === 0
              ) {
                const pst = getComputedStyle(parent)
                if (
                  (pst.overflowX === 'hidden' || pst.overflowX === 'clip') &&
                  (pst.overflowY === 'hidden' || pst.overflowY === 'clip')
                ) {
                  const pr = parent.getBoundingClientRect()
                  const pL = (parseFloat(pst.borderLeftWidth) || 0) + (parseFloat(pst.paddingLeft) || 0)
                  const pR = (parseFloat(pst.borderRightWidth) || 0) + (parseFloat(pst.paddingRight) || 0)
                  const pT = (parseFloat(pst.borderTopWidth) || 0) + (parseFloat(pst.paddingTop) || 0)
                  const pB = (parseFloat(pst.borderBottomWidth) || 0) + (parseFloat(pst.paddingBottom) || 0)
                  const slotL = pr.left + pL
                  const slotR = pr.right - pR
                  const slotT = pr.top + pT
                  const slotB = pr.bottom - pB
                  const innerW = Math.max(1, slotR - slotL)
                  const innerH = Math.max(1, slotB - slotT)
                  const interW = Math.max(0, Math.min(r.right, slotR) - Math.max(r.left, slotL))
                  const interH = Math.max(0, Math.min(r.bottom, slotB) - Math.max(r.top, slotT))
                  const coverage = (interW * interH) / (innerW * innerH)
                  if (coverage < 0.88 && innerW >= 120 && innerH >= 80) {
                    underfilledImageSlots.push({
                      src: src.slice(0, 80),
                      slotCoveragePct: Math.round(coverage * 100),
                      imgSize: `${Math.round(r.width)}x${Math.round(r.height)}`,
                      slotSize: `${Math.round(innerW)}x${Math.round(innerH)}`
                    })
                  }
                }
              }
            }
          }

          // Advisory Chinese widow/orphan last-line detection via Range.getClientRects()
          const orphanLines: Array<{ text: string; tailChars: number }> = []
          for (const el of Array.from(document.querySelectorAll('p, li, div, span'))) {
            if (el.children.length > 0) continue
            const rawText = (el.textContent || '').trim()
            if (rawText.length < 10 || !/[\u4e00-\u9fff]/.test(rawText)) continue
            const st = getComputedStyle(el)
            if (st.display === 'none' || st.visibility === 'hidden') continue
            const textNode = Array.from(el.childNodes).find((n) => n.nodeType === Node.TEXT_NODE)
            if (!textNode) continue
            const fullRange = document.createRange()
            fullRange.selectNodeContents(textNode)
            const rects = Array.from(fullRange.getClientRects()).filter((rr) => rr.width > 1 && rr.height > 1)
            const uniqueLines = new Set(rects.map((rr) => Math.round(rr.top / 4)))
            if (uniqueLines.size < 2) continue
            // Measure how many non-punctuation characters sit on the final visual line
            const str = textNode.nodeValue || ''
            let lastLineChars = 0
            const lastTop = Math.max(...rects.map((rr) => rr.top))
            for (let idx = str.length - 1; idx >= 0; idx -= 1) {
              const ch = str[idx]
              if (/\s/.test(ch)) continue
              const r1 = document.createRange()
              r1.setStart(textNode, idx)
              r1.setEnd(textNode, idx + 1)
              const cr = r1.getBoundingClientRect()
              if (Math.abs(cr.top - lastTop) <= 6) {
                if (!/[，。！？、；：“”‘’（）().,!?;:]/.test(ch)) lastLineChars += 1
              } else {
                break
              }
            }
            if (lastLineChars > 0 && lastLineChars <= 2) {
              orphanLines.push({ text: rawText.slice(0, 48), tailChars: lastLineChars })
            }
          }

          const canvasCount = document.querySelectorAll('canvas').length
          const svgCount = document.querySelectorAll('svg').length
          const hasEmoji = /[\u{1F1E6}-\u{1F1FF}\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}]/u.test(
            document.body.innerText || ''
          )

          return {
            scrollOverflowX,
            scrollOverflowY,
            minFontPx: fonts.length ? Math.min(...fonts) : 0,
            maxFontPx: fonts.length ? Math.max(...fonts) : 0,
            tinyTexts: tinyTexts.slice(0, 12),
            bottomClutter: bottomClutter.slice(0, 8),
            outOfBounds: outOfBounds.slice(0, 12),
            canvasCount,
            svgCount,
            brokenImages,
            distortedImages,
            clippedImages,
            underfilledImageSlots,
            orphanLines: orphanLines.slice(0, 10),
            hasEmoji
          }
        })

        const pngBuffer = await page.screenshot({ type: 'png' })
        fs.writeFileSync(screenshotPath, pngBuffer)

        return {
          audit: {
            ...rawAudit,
            navigationError,
            consoleErrors,
            pageErrors
          },
          screenshotPath,
          pngBuffer
        }
      } finally {
        page.off('console', onConsole)
        page.off('pageerror', onPageError)
      }
    }
  )
}

/** Verify exported PPTX OOXML structure, editable text runs, and embedded fonts. */
export function inspectPptxArchive(pptxPath: string): PptxArchiveInspection {
  const entries = unzipSync(new Uint8Array(fs.readFileSync(pptxPath)))
  const slideKeys = Object.keys(entries)
    .filter((k) => /^ppt\/slides\/slide\d+\.xml$/.test(k))
    .sort((a, b) => Number(a.match(/\d+/)?.[0] || 0) - Number(b.match(/\d+/)?.[0] || 0))
  const mediaKeys = Object.keys(entries).filter((k) => k.startsWith('ppt/media/'))
  const chartKeys = Object.keys(entries).filter((k) => /^ppt\/charts\/chart\d+\.xml$/i.test(k))
  const workbookKeys = Object.keys(entries).filter((k) => /^ppt\/embeddings\/.*\.xlsx$/i.test(k))
  const embeddedFontFiles = Object.keys(entries)
    .filter((k) => k.startsWith('ppt/fonts/'))
    .sort()
  const presXml = entries['ppt/presentation.xml']
    ? Buffer.from(entries['ppt/presentation.xml']).toString('utf8')
    : ''
  const sldSzMatch = presXml.match(/<p:sldSz\s+[^>]+>/)

  const embeddedFonts: PptxEmbeddedFontReport[] = []
  for (const m of presXml.matchAll(/<p:embeddedFont\b[^>]*>([\s\S]*?)<\/p:embeddedFont>/g)) {
    const inner = m[1] || ''
    const tfMatch = inner.match(/<p:font\b[^>]*\btypeface="([^"]+)"/)
    if (!tfMatch) continue
    embeddedFonts.push({
      typeface: tfMatch[1],
      hasRegular: /<p:regular\b/.test(inner),
      hasBold: /<p:bold\b/.test(inner),
      hasItalic: /<p:italic\b/.test(inner),
      hasBoldItalic: /<p:boldItalic\b/.test(inner)
    })
  }

  let totalEditableTextRuns = 0
  const usedTypefaceSet = new Set<string>()
  const slides = slideKeys.map((k) => {
    const xml = Buffer.from(entries[k]).toString('utf8')
    const texts = [...xml.matchAll(/<a:t(?:\s+[^>]*)?>([^<]*)<\/a:t>/g)]
      .map((m) => m[1])
      .filter((t) => t.trim().length > 0)
    for (const tf of xml.matchAll(/<a:(?:latin|ea|cs)\b[^>]*\btypeface="([^"]+)"/g)) {
      const name = tf[1].trim()
      if (name && !name.startsWith('+')) usedTypefaceSet.add(name)
    }
    totalEditableTextRuns += texts.length
    return {
      slide: k,
      editableTextRuns: texts.length,
      sampleTexts: texts.slice(0, 6)
    }
  })

  return {
    slideCount: slideKeys.length,
    mediaFileCount: mediaKeys.length,
    nativeChartCount: chartKeys.length,
    embeddedWorkbookCount: workbookKeys.length,
    slideSizeXml: sldSzMatch ? sldSzMatch[0] : 'unknown',
    totalEditableTextRuns,
    embeddedFontCount: embeddedFontFiles.length,
    embeddedFontFiles,
    embeddedFonts,
    usedTypefaces: [...usedTypefaceSet].sort(),
    slides
  }
}

export function resolveMcpSlideSize(slideSizeId?: string): SlideSizePreset {
  return resolveSlideSize({ id: slideSizeId || 'wide-16-9' })
}

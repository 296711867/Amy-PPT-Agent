import fs from 'fs'
import path from 'path'
import type { Page } from 'playwright-core'
import log from '@server/logger'
import {
  navigatePageToSlideFile,
  settleFrozenSlideForCapture,
  withRenderPage
} from '@server/renderer/chromium'
import { decodePngToRgba } from '@server/renderer/png-utils'
import {
  buildHtmlToPptxExtractScript,
  normalizeExtractedHtmlToPptxSlide,
  type HtmlToPptxSlide,
  type HtmlToPptxTextBox
} from '@arcsin1/html2pptx'
import type { SlideSizePreset } from '@shared/slide-size'
import {
  FREEZE_PAGE_FOR_PPTX_SCRIPT,
  HIDE_FOR_PPTX_BACKGROUND_SCRIPT,
  RESTORE_PPTX_PAGE_AFTER_BACKGROUND_CAPTURE_SCRIPT,
  RESET_SCALE_FOR_PPTX_CAPTURE_SCRIPT,
  WAIT_FOR_PPTX_CAPTURE_FRAME_SCRIPT,
  MARK_KATEX_BLOCKS_SCRIPT,
  COLLECT_KATEX_BLOCK_RECTS_SCRIPT,
  HAS_DECLARED_PPTX_ANIMATION_SCRIPT,
  buildMarkPptxExtractedTextForBackgroundScript
} from './browser-scripts'
import {
  isPptxStaticBackgroundShape,
  resolvePptxCaptureRect,
  resolvePptxExportLayout,
  type PptxExportLayout
} from './static-background'
import { buildExtractionReportWarning } from './extraction-report'
import {
  applyLeadingWhitespaceOffsets,
  buildCollectLeadingWhitespaceOffsetsScript,
  normalizePptxTextBoxes,
  type LeadingWhitespaceOffset
} from './text-box-normalizer'
import {
  buildExtractPptxChartsScript,
  normalizeExtractedChartSnapshots
} from './chart-extractor'
import type { ChartSnapshot } from './chart-types'
import type { GeometrySpec } from './geometry-types'
import {
  buildCollectGeometryScript,
  buildGeometrySpecsFromCollection,
  type RawGeometryCollection
} from './geometry-extractor'
import {
  buildExtractMicroDecorationsScript,
  buildMarkMicroDecorationsScript,
  normalizeMicroDecorations,
  type RawMicroDecoration
} from './micro-decorations-extractor'

export interface HtmlPageForPptx {
  htmlPath: string
  pageId: string
  title?: string
}

export interface HtmlPageToPptxSlideOptions {
  page: HtmlPageForPptx
  slideSize: SlideSizePreset
  timeoutMs: number
  settleMs: number
  animationMode?: 'static' | 'slide-transition'
  extractNativeCharts?: boolean
  waitForPrintReadySignal: (args: {
    page: Page
    pageId: string
    timeoutMs: number
  }) => Promise<{ timedOut: boolean }>
}

export interface HtmlPageToPptxSlideResult {
  slide: HtmlToPptxSlide
  charts?: ChartSnapshot[]
  geometries?: GeometrySpec[]
  warning?: string
}

export type TextResidueImageInput =
  | Buffer
  | {
      getSize: () => { width: number; height: number }
      toBitmap: () => Buffer
    }

const PPTX_BACKGROUND_CAPTURE_ATTEMPTS = 3
const TEXT_RESIDUE_MAX_BOXES = 24
const TEXT_RESIDUE_GRID_COLUMNS = 18
const TEXT_RESIDUE_GRID_ROWS = 10
const TEXT_RESIDUE_COLOR_DISTANCE = 62
const TEXT_RESIDUE_RATIO_THRESHOLD = 0.075
const TEXT_RESIDUE_UNIFORM_FILL_RATIO = 0.7

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

const parseHexColor = (value?: string): { r: number; g: number; b: number } | null => {
  const normalized = String(value || '')
    .trim()
    .replace(/^#/, '')
  if (/^[0-9a-f]{3}$/i.test(normalized)) {
    const [r, g, b] = normalized.split('').map((char) => Number.parseInt(`${char}${char}`, 16))
    return { r, g, b }
  }
  if (!/^[0-9a-f]{6}$/i.test(normalized)) return null
  return {
    r: Number.parseInt(normalized.slice(0, 2), 16),
    g: Number.parseInt(normalized.slice(2, 4), 16),
    b: Number.parseInt(normalized.slice(4, 6), 16)
  }
}

const colorDistance = (
  left: { r: number; g: number; b: number },
  right: { r: number; g: number; b: number }
): number => {
  const dr = left.r - right.r
  const dg = left.g - right.g
  const db = left.b - right.b
  return Math.sqrt(dr * dr + dg * dg + db * db)
}

const pixelMatchesTextColor = (
  bitmap: Buffer,
  index: number,
  target: { r: number; g: number; b: number },
  channelOrder: 'rgba' | 'bgra'
): boolean => {
  const r = channelOrder === 'rgba' ? (bitmap[index] ?? 0) : (bitmap[index + 2] ?? 0)
  const g = bitmap[index + 1] ?? 0
  const b = channelOrder === 'rgba' ? (bitmap[index + 2] ?? 0) : (bitmap[index] ?? 0)
  return colorDistance({ r, g, b }, target) <= TEXT_RESIDUE_COLOR_DISTANCE
}

/**
 * Inspect a captured background PNG (RGBA via pngjs) or legacy BGRA bitmap for text glyph residue.
 */
export const hasTextResidueInCapture = (
  image: TextResidueImageInput,
  texts: HtmlToPptxTextBox[],
  layout: PptxExportLayout
): { suspicious: boolean; checkedBoxes: number; maxRatio: number } => {
  if (texts.length === 0) return { suspicious: false, checkedBoxes: 0, maxRatio: 0 }

  let width = 0
  let height = 0
  let bitmap: Buffer
  let channelOrder: 'rgba' | 'bgra' = 'rgba'

  if (Buffer.isBuffer(image)) {
    const decoded = decodePngToRgba(image)
    width = decoded.width
    height = decoded.height
    bitmap = decoded.data
    channelOrder = 'rgba'
  } else {
    const size = image.getSize()
    width = size.width
    height = size.height
    bitmap = image.toBitmap()
    channelOrder = 'bgra'
  }

  if (!width || !height || bitmap.length < width * height * 4) {
    return { suspicious: false, checkedBoxes: 0, maxRatio: 0 }
  }
  const pxPerInX = width / layout.slideWidthIn
  const pxPerInY = height / layout.slideHeightIn
  const candidates = texts
    .filter((text) => {
      const color = parseHexColor(text.color)
      return Boolean(
        color &&
          text.text.trim().length >= 2 &&
          text.w > 0.05 &&
          text.h > 0.03 &&
          (text.opacity ?? 1) > 0.05
      )
    })
    .sort((a, b) => b.fontSize * b.w * b.h - a.fontSize * a.w * a.h)
    .slice(0, TEXT_RESIDUE_MAX_BOXES)

  let checkedBoxes = 0
  let maxRatio = 0
  for (const text of candidates) {
    const target = parseHexColor(text.color)
    if (!target) continue
    const left = Math.max(0, Math.floor(text.x * pxPerInX))
    const top = Math.max(0, Math.floor(text.y * pxPerInY))
    const right = Math.min(width - 1, Math.ceil((text.x + text.w) * pxPerInX))
    const bottom = Math.min(height - 1, Math.ceil((text.y + text.h) * pxPerInY))
    const boxWidth = right - left
    const boxHeight = bottom - top
    if (boxWidth < 4 || boxHeight < 4) continue

    checkedBoxes += 1
    let samples = 0
    let textLikePixels = 0
    const columns = Math.min(TEXT_RESIDUE_GRID_COLUMNS, Math.max(3, Math.floor(boxWidth / 3)))
    const rows = Math.min(TEXT_RESIDUE_GRID_ROWS, Math.max(3, Math.floor(boxHeight / 3)))
    for (let row = 0; row < rows; row += 1) {
      const y = Math.min(bottom, top + Math.floor(((row + 0.5) * boxHeight) / rows))
      for (let column = 0; column < columns; column += 1) {
        const x = Math.min(right, left + Math.floor(((column + 0.5) * boxWidth) / columns))
        const index = (y * width + x) * 4
        samples += 1
        if (pixelMatchesTextColor(bitmap, index, target, channelOrder)) {
          textLikePixels += 1
        }
      }
    }
    if (samples === 0) continue
    const ratio = textLikePixels / samples
    maxRatio = Math.max(maxRatio, ratio)
    // A near-solid match is the element/background fill, not glyph residue.
    if (
      textLikePixels >= 8 &&
      ratio >= TEXT_RESIDUE_RATIO_THRESHOLD &&
      ratio <= TEXT_RESIDUE_UNIFORM_FILL_RATIO
    ) {
      return { suspicious: true, checkedBoxes, maxRatio }
    }
  }

  return { suspicious: false, checkedBoxes, maxRatio }
}

const capturePptxBackgroundWithRetry = async (
  browserPage: Page,
  pageId: string,
  texts: HtmlToPptxTextBox[],
  layout: PptxExportLayout,
  hideScript?: string,
  textMaskScript?: string
): Promise<{ png: Buffer; warning?: string; hasTextResidue: boolean }> => {
  let lastPng: Buffer | null = null
  let lastCheck: ReturnType<typeof hasTextResidueInCapture> | null = null
  const script = hideScript || HIDE_FOR_PPTX_BACKGROUND_SCRIPT

  for (let attempt = 1; attempt <= PPTX_BACKGROUND_CAPTURE_ATTEMPTS; attempt += 1) {
    if (textMaskScript) {
      await browserPage.evaluate(textMaskScript)
    }
    await browserPage.evaluate(script)
    await browserPage.evaluate(WAIT_FOR_PPTX_CAPTURE_FRAME_SCRIPT)
    await sleep(process.platform === 'win32' ? 140 : 80)
    await browserPage.evaluate(WAIT_FOR_PPTX_CAPTURE_FRAME_SCRIPT)

    const png = await browserPage.screenshot({
      type: 'png',
      clip: {
        x: 0,
        y: 0,
        width: layout.captureWidthPx,
        height: layout.captureHeightPx
      }
    })
    const check = hasTextResidueInCapture(png, texts, layout)
    lastPng = png
    lastCheck = check
    if (!check.suspicious) {
      if (attempt > 1) {
        log.info('[export:pptx] background capture recovered after retry', {
          pageId,
          attempt,
          checkedBoxes: check.checkedBoxes,
          maxRatio: Number(check.maxRatio.toFixed(3))
        })
      }
      return { png, hasTextResidue: false }
    }

    log.warn('[export:pptx] background capture text residue detected', {
      pageId,
      attempt,
      checkedBoxes: check.checkedBoxes,
      maxRatio: Number(check.maxRatio.toFixed(3))
    })
  }

  if (!lastPng) {
    throw new Error(`PPTX background capture failed for ${pageId}`)
  }
  return {
    png: lastPng,
    hasTextResidue: true,
    warning: `页面 ${pageId} 背景截图可能仍有文字残影，已使用最后一次截图。${
      lastCheck ? `检测比率 ${Number(lastCheck.maxRatio.toFixed(3))}` : ''
    }`
  }
}

const loadAndFreezePptxPage = async (
  browserPage: Page,
  slidePage: HtmlPageForPptx,
  timeoutMs: number,
  settleMs: number,
  waitForPrintReadySignal: HtmlPageToPptxSlideOptions['waitForPrintReadySignal']
): Promise<{ timedOut: boolean }> => {
  const readyWaitPromise = waitForPrintReadySignal({
    page: browserPage,
    pageId: slidePage.pageId,
    timeoutMs
  })

  await navigatePageToSlideFile(browserPage, slidePage.htmlPath, {
    timeoutMs: Math.max(15_000, timeoutMs),
    queryParams: {
      fit: 'off',
      print: '1',
      export: '1',
      pageId: slidePage.pageId,
      printTimeoutMs: String(timeoutMs),
      _pptMasterExpected: fs.existsSync(
        path.join(path.dirname(slidePage.htmlPath), 'master', 'master.css')
      )
        ? '1'
        : '0',
      _pptMasterElementsExpected: fs.existsSync(
        path.join(path.dirname(slidePage.htmlPath), 'master', 'master.html')
      )
        ? '1'
        : '0',
      _ts: String(Date.now())
    }
  })

  await browserPage.evaluate(FREEZE_PAGE_FOR_PPTX_SCRIPT)
  const readyResult = await readyWaitPromise
  if (readyResult.timedOut) {
    log.warn('[export:pptx] print ready timeout', {
      pageId: slidePage.pageId,
      htmlPath: slidePage.htmlPath,
      timeoutMs
    })
  }

  await settleFrozenSlideForCapture({
    page: browserPage,
    freezeScript: FREEZE_PAGE_FOR_PPTX_SCRIPT,
    initialSettleMs: settleMs,
    animationDrainMs: 350,
    finalSettleMs: 80
  })

  return readyResult
}

const captureFullPagePng = async (
  browserPage: Page,
  layout: PptxExportLayout
): Promise<Buffer> => {
  await browserPage.evaluate(WAIT_FOR_PPTX_CAPTURE_FRAME_SCRIPT)
  await sleep(process.platform === 'win32' ? 140 : 80)
  await browserPage.evaluate(WAIT_FOR_PPTX_CAPTURE_FRAME_SCRIPT)
  return browserPage.screenshot({
    type: 'png',
    clip: {
      x: 0,
      y: 0,
      width: layout.captureWidthPx,
      height: layout.captureHeightPx
    }
  })
}

const buildRasterPptxSlide = (
  title: string | undefined,
  png: Buffer,
  layout: PptxExportLayout
): HtmlToPptxSlide => ({
  title,
  texts: [],
  shapes: [],
  images: [],
  tables: [],
  backgroundImage: {
    dataUri: `data:image/png;base64,${png.toString('base64')}`,
    mimeType: 'image/png',
    x: 0,
    y: 0,
    w: layout.slideWidthIn,
    h: layout.slideHeightIn,
    alt: title
  }
})

export const captureHtmlPageToPptxImageSlide = async ({
  page,
  slideSize,
  timeoutMs,
  settleMs,
  waitForPrintReadySignal
}: HtmlPageToPptxSlideOptions): Promise<HtmlPageToPptxSlideResult> => {
  const layout = resolvePptxExportLayout(slideSize)
  return withRenderPage(
    {
      width: layout.captureWidthPx,
      height: layout.captureHeightPx,
      timeoutMs: Math.max(25_000, timeoutMs + 5000),
      contextKey: path.dirname(page.htmlPath)
    },
    async (browserPage) => {
      const readyResult = await loadAndFreezePptxPage(
        browserPage,
        page,
        timeoutMs,
        settleMs,
        waitForPrintReadySignal
      )
      await browserPage.evaluate(RESET_SCALE_FOR_PPTX_CAPTURE_SCRIPT)
      const slide = buildRasterPptxSlide(
        page.title,
        await captureFullPagePng(browserPage, layout),
        layout
      )
      return {
        slide,
        warning: readyResult.timedOut
          ? `页面 ${page.pageId} 未收到打印就绪信号，已按当前状态导出`
          : undefined
      }
    }
  )
}

export const extractHtmlPageToPptxSlide = async ({
  page,
  slideSize,
  timeoutMs,
  settleMs,
  animationMode = 'slide-transition',
  extractNativeCharts = false,
  waitForPrintReadySignal
}: HtmlPageToPptxSlideOptions): Promise<HtmlPageToPptxSlideResult> => {
  const layout = resolvePptxExportLayout(slideSize)
  return withRenderPage(
    {
      width: layout.captureWidthPx,
      height: layout.captureHeightPx,
      timeoutMs: Math.max(30_000, timeoutMs + 10_000),
      contextKey: path.dirname(page.htmlPath)
    },
    async (browserPage) => {
      const readyResult = await loadAndFreezePptxPage(
        browserPage,
        page,
        timeoutMs,
        settleMs,
        waitForPrintReadySignal
      )

      await browserPage.evaluate(MARK_KATEX_BLOCKS_SCRIPT)

      const extracted = await browserPage.evaluate(
        buildHtmlToPptxExtractScript({
          pageWidthPx: layout.captureWidthPx,
          pageHeightPx: layout.captureHeightPx,
          slideWidthIn: layout.slideWidthIn,
          slideHeightIn: layout.slideHeightIn,
          maxTextBoxes: 360,
          maxShapes: 400,
          maxImages: 80,
          unsupportedTransformStrategy: 'raster-fallback'
        })
      )

      const slide = normalizeExtractedHtmlToPptxSlide(extracted, page.title, {
        widthIn: layout.slideWidthIn,
        heightIn: layout.slideHeightIn
      })

      // Keep raw pre-shift text boxes for background text masking so DOM nodes with
      // leading whitespace stay fully masked while exported boxes advance to the first glyph.
      const textsForBackgroundMask = slide.texts

      const lineSpacingNormalized = normalizePptxTextBoxes(slide.texts)
      slide.texts = lineSpacingNormalized.texts
      if (lineSpacingNormalized.normalizedCount > 0) {
        log.info('[export:pptx] normalized single-line text box lineSpacing', {
          pageId: page.pageId,
          normalizedCount: lineSpacingNormalized.normalizedCount
        })
      }

      try {
        const rawLeadingOffsets = (await browserPage.evaluate(
          buildCollectLeadingWhitespaceOffsetsScript(layout)
        )) as LeadingWhitespaceOffset[]
        if (Array.isArray(rawLeadingOffsets) && rawLeadingOffsets.length > 0) {
          const wsNormalized = applyLeadingWhitespaceOffsets(slide.texts, rawLeadingOffsets, layout)
          slide.texts = wsNormalized.texts
          if (wsNormalized.normalizedCount > 0) {
            log.info('[export:pptx] restored leading whitespace horizontal offsets', {
              pageId: page.pageId,
              normalizedCount: wsNormalized.normalizedCount
            })
          }
        }
      } catch (error) {
        log.warn('[export:pptx] leading whitespace offset measurement failed, keeping original box coordinates', {
          pageId: page.pageId,
          error: error instanceof Error ? error.message : String(error)
        })
      }

      if (slide.shapes?.length) {
        slide.shapes = slide.shapes.filter((shape) => !isPptxStaticBackgroundShape(shape, layout))
      }
      if (slide.images?.length) {
        slide.images = slide.images.filter((image) => !isPptxStaticBackgroundShape(image, layout))
      }

      let extractedCharts: ChartSnapshot[] = []
      if (extractNativeCharts) {
        try {
          const rawCharts = await browserPage.evaluate(buildExtractPptxChartsScript(layout))
          extractedCharts = normalizeExtractedChartSnapshots(rawCharts).map((chart) => ({
            ...chart,
            canReplaceExtractedImage:
              chart.canReplaceExtractedImage && !isPptxStaticBackgroundShape(chart.bounds, layout)
          }))
        } catch (error) {
          log.warn('[export:pptx] native chart extraction failed, preserving chart images', {
            pageId: page.pageId,
            error: error instanceof Error ? error.message : String(error)
          })
          extractedCharts = []
        }
      }

      if (animationMode === 'slide-transition') {
        const hasDeclaredAnimation = await browserPage.evaluate(HAS_DECLARED_PPTX_ANIMATION_SCRIPT)
        if (hasDeclaredAnimation) {
          slide.transitionType = 'fade'
          slide.transitionDurationMs = 350
        }
      }

      await browserPage.evaluate(RESET_SCALE_FOR_PPTX_CAPTURE_SCRIPT)

      const collectedGeometries: GeometrySpec[] = []
      try {
        const rawMicro = (await browserPage.evaluate(
          buildExtractMicroDecorationsScript(layout)
        )) as RawMicroDecoration[]
        if (Array.isArray(rawMicro) && rawMicro.length > 0) {
          const microResult = normalizeMicroDecorations(rawMicro, slide.shapes ?? [], layout)
          await browserPage.evaluate(buildMarkMicroDecorationsScript(microResult.acceptedSourceIds))
          if (microResult.shapes.length > 0) {
            slide.shapes = [...(slide.shapes ?? []), ...microResult.shapes]
            collectedGeometries.push(...microResult.geometries)
            log.info('[export:pptx] rescued micro-decoration native shapes', {
              pageId: page.pageId,
              rescuedCount: microResult.shapes.length,
              customGeomCount: microResult.geometries.length
            })
          }
        }
      } catch (error) {
        log.warn('[export:pptx] micro-decoration extraction failed, keeping background fallback', {
          pageId: page.pageId,
          error: error instanceof Error ? error.message : String(error)
        })
      }

      try {
        const rawGeoms = (await browserPage.evaluate(
          buildCollectGeometryScript(layout)
        )) as RawGeometryCollection
        if (rawGeoms && (rawGeoms.images?.length || rawGeoms.shapes?.length)) {
          const geomSpecs = buildGeometrySpecsFromCollection(
            rawGeoms,
            slide.images ?? [],
            slide.shapes ?? [],
            layout
          )
          if (geomSpecs.length > 0) {
            collectedGeometries.push(...geomSpecs)
          }
        }
      } catch (error) {
        log.warn('[export:pptx] rounded geometry collection failed, keeping default rectangles', {
          pageId: page.pageId,
          error: error instanceof Error ? error.message : String(error)
        })
      }

      const blockRects = (await browserPage.evaluate(
        COLLECT_KATEX_BLOCK_RECTS_SCRIPT
      )) as Array<{ x: number; y: number; w: number; h: number }>
      for (const rect of blockRects) {
        const captureRect = resolvePptxCaptureRect(rect, layout, 2)
        if (!captureRect) continue
        const png = await browserPage.screenshot({
          type: 'png',
          clip: captureRect
        })
        const dataUri = `data:image/png;base64,${png.toString('base64')}`
        if (!slide.overlayImages) slide.overlayImages = []
        slide.overlayImages.push({
          dataUri,
          mimeType: 'image/png',
          x: (captureRect.x / layout.captureWidthPx) * layout.slideWidthIn,
          y: (captureRect.y / layout.captureHeightPx) * layout.slideHeightIn,
          w: (captureRect.width / layout.captureWidthPx) * layout.slideWidthIn,
          h: (captureRect.height / layout.captureHeightPx) * layout.slideHeightIn,
          alt: 'formula'
        })
      }

      const backgroundCapture = await capturePptxBackgroundWithRetry(
        browserPage,
        page.pageId,
        slide.texts,
        layout,
        HIDE_FOR_PPTX_BACKGROUND_SCRIPT,
        buildMarkPptxExtractedTextForBackgroundScript(textsForBackgroundMask, {
          widthIn: layout.slideWidthIn,
          heightIn: layout.slideHeightIn
        })
      )
      if (backgroundCapture.hasTextResidue) {
        await browserPage.evaluate(RESTORE_PPTX_PAGE_AFTER_BACKGROUND_CAPTURE_SCRIPT)
        const rasterSlide = buildRasterPptxSlide(
          page.title,
          await captureFullPagePng(browserPage, layout),
          layout
        )
        return {
          slide: rasterSlide,
          charts: [],
          geometries: [],
          warning: `页面 ${page.pageId} 的背景截图仍有文字残影，已降级为整页图片以避免文字重影`
        }
      }

      slide.backgroundImage = {
        dataUri: `data:image/png;base64,${backgroundCapture.png.toString('base64')}`,
        mimeType: 'image/png',
        x: 0,
        y: 0,
        w: layout.slideWidthIn,
        h: layout.slideHeightIn,
        alt: page.title
      }

      return {
        slide,
        charts: extractedCharts,
        geometries: collectedGeometries,
        warning: [
          readyResult.timedOut
            ? `页面 ${page.pageId} 未收到打印就绪信号，已按当前状态导出`
            : '',
          backgroundCapture.warning || '',
          buildExtractionReportWarning(page.pageId, slide.extractionReport) || ''
        ]
          .filter(Boolean)
          .join('；')
      }
    }
  )
}

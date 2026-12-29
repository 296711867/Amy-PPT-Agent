import { getResourcesRoot, getWebExportsRoot } from '@server/env'
import { registerDownloadToken } from '@server/files/mounts'
import log from '@server/logger'
import { rpcBus as ipcMain, type RpcInvokeEvent } from '@server/rpc-bus'
import fs from 'fs'
import os from 'os'
import path from 'path'
import { execFileSync } from 'child_process'
import { nanoid } from 'nanoid'
import pLimit from 'p-limit'
import { zipSync } from 'fflate'
import { PDFDocument } from 'pdf-lib'
import type { IpcContext } from '../ipc/context'
import { resolveOutlinesForPages } from '../session/page-outline-utils'
import { type HtmlToPptxEmbeddedFont, type HtmlToPptxSlide } from '@arcsin1/html2pptx'
import { writeHtmlToPptx } from '@arcsin1/html2pptx/node'
import { collectEmbeddedFonts, type ExtraFontUsage } from './html-pptx/font-collect'
import { captureHtmlPageToPptxImageSlide, extractHtmlPageToPptxSlide } from './html-pptx/renderer'
import { assertPptxPagesHaveResolvedIcons } from './html-pptx/icon-preflight'
import { resolvePptxExportLayout } from './html-pptx/static-background'
import { normalizePptxTableCells } from './html-pptx/table-ooxml-normalizer'
import { decideChartFidelity } from './html-pptx/chart-fidelity'
import { injectNativeChartsIntoPptx } from './html-pptx/chart-ooxml-injector'
import { normalizePptxGeometries } from './html-pptx/shape-image-ooxml-normalizer'
import type { SlideGeometrySidecar } from './html-pptx/geometry-types'
import type {
  ChartUpgradeSummary,
  NativeChartMode,
  SlideChartSidecar
} from './html-pptx/chart-types'
import {
  exportHtmlPagesToVideo,
  normalizeVideoExportFps,
  normalizeVideoExportSecondsPerPage,
  resolveBundledFfmpegPath
} from './html-video/exporter'
import type { ExportCapabilities } from '@shared/export-capabilities'
import type {
  ExportKind,
  ExportProgressPayload,
  ExportProgressStage
} from '@shared/export-progress'
import { assertPptxExportSupported, requireSessionSlideSize } from '@shared/slide-size'
import { stitchPngBuffersVertical } from './thumbnails/png-stitch'
import { ensureSessionRuntimeCompatible } from '../session/runtime-assets'
import {
  createExportOutputTransaction,
  type ExportOutputTransaction
} from './export-output-transaction'

type PptxExportPayload = {
  sessionId?: unknown
  imageOnly?: unknown
  embedFonts?: unknown
  nativeCharts?: unknown
  pageId?: unknown
  fps?: unknown
  captureFps?: unknown
  secondsPerPage?: unknown
}

const EXPORT_PAGE_RENDER_CONCURRENCY = Math.max(
  2,
  Math.min(4, Math.floor((os.cpus().length || 4) / 2))
)

const clampExportProgress = (progress: number): number =>
  Math.max(0, Math.min(100, Math.round(progress)))

const scaleExportProgress = (
  current: number,
  total: number,
  startProgress: number,
  endProgress: number
): number => {
  if (total <= 0) return clampExportProgress(startProgress)
  const ratio = Math.max(0, Math.min(1, current / total))
  return clampExportProgress(startProgress + (endProgress - startProgress) * ratio)
}

const createExportProgressSender =
  (event: RpcInvokeEvent, sessionId: string, kind: ExportKind) =>
  (payload: {
    stage: ExportProgressStage
    progress: number
    current?: number
    total?: number
  }): void => {
    const progressPayload: ExportProgressPayload = {
      sessionId,
      kind,
      stage: payload.stage,
      progress: clampExportProgress(payload.progress),
      current: payload.current,
      total: payload.total
    }
    event.sender.send('export:progress', progressPayload)
  }

const mapPageBatch = async <T, R>(
  items: T[],
  worker: (item: T, index: number) => Promise<R>
): Promise<R[]> => {
  const limit = pLimit(EXPORT_PAGE_RENDER_CONCURRENCY)
  return Promise.all(items.map((item, index) => limit(() => worker(item, index))))
}

const isString = (value: unknown): value is string => typeof value === 'string'

const parseSessionId = (payload: unknown): string => {
  if (
    payload &&
    typeof payload === 'object' &&
    typeof (payload as PptxExportPayload).sessionId === 'string'
  ) {
    return String((payload as { sessionId?: string }).sessionId).trim()
  }
  return typeof payload === 'string' ? payload.trim() : ''
}

const parseImageOnly = (payload: unknown): boolean =>
  Boolean(
    payload && typeof payload === 'object' && (payload as PptxExportPayload).imageOnly === true
  )

const parseFontEmbedMode = (payload: unknown): 'auto' | 'always' | 'never' => {
  if (!payload || typeof payload !== 'object') return 'always'
  const value = (payload as PptxExportPayload).embedFonts
  if (value === true || value === 'always') return 'always'
  if (value === false || value === 'never') return 'never'
  if (value === 'auto') return 'auto'
  return 'always'
}

const parseExportPageId = (payload: unknown): string => {
  if (!payload || typeof payload !== 'object') return ''
  const value = (payload as PptxExportPayload).pageId
  return typeof value === 'string' ? value.trim() : ''
}

const parseNativeChartMode = (payload: unknown): NativeChartMode => {
  if (!payload || typeof payload !== 'object') return 'preserve'
  const value = (payload as PptxExportPayload).nativeCharts
  return value === 'editable' ? 'editable' : 'preserve'
}

const collectNativeChartFontUsages = (
  sidecars: readonly SlideChartSidecar[],
  mode: NativeChartMode
): ExtraFontUsage[] => {
  if (mode !== 'editable') return []
  const usages: ExtraFontUsage[] = []
  for (const sidecar of sidecars) {
    for (const chart of sidecar.charts) {
      if (decideChartFidelity(chart, mode).action !== 'native') continue
      for (const axis of chart.axes) {
        const text = [
          ...axis.tickLabels,
          ...(axis.type === 'category' ? chart.labels : ['0123456789.,-%'])
        ].join('')
        if (axis.tickFont.family && text) {
          usages.push({
            fontFace: axis.tickFont.family,
            text,
            bold: axis.tickFont.bold,
            italic: axis.tickFont.italic
          })
        }
      }
      if (chart.legend.display && chart.legend.font.family) {
        const legendText =
          chart.type === 'pie' || chart.type === 'doughnut'
            ? chart.labels.join('')
            : chart.series.map((s) => s.name).join('')
        if (legendText) {
          usages.push({
            fontFace: chart.legend.font.family,
            text: legendText,
            bold: chart.legend.font.bold,
            italic: chart.legend.font.italic
          })
        }
      }
    }
  }
  return usages
}

const sanitizeExportBaseName = (value: string, fallback: string): string =>
  value.replace(/[\\/:*?"<>|]/g, '_').slice(0, 120) || fallback

const buildOutlinesMarkdown = (args: {
  title: string
  pages: Array<{ id: string; page_number: number; title: string }>
  outlines: Map<string, string | null>
}): string => {
  const sections = args.pages.map((page) => {
    const pageTitle = String(page.title || `P${page.page_number}`).trim()
    const outline = String(args.outlines.get(page.id) || '').trim()
    return [`## P${page.page_number}. ${pageTitle}`, outline].filter(Boolean).join('\n\n')
  })
  return [`# ${args.title}`, ...sections].filter(Boolean).join('\n\n').trim() + '\n'
}

const resolveRealPathThroughExistingAncestor = async (value: string): Promise<string> => {
  const unresolvedTail: string[] = []
  let currentPath = path.resolve(value)
  while (true) {
    try {
      const resolvedAncestor = await fs.promises.realpath(currentPath)
      return path.resolve(resolvedAncestor, ...unresolvedTail)
    } catch {
      const parentPath = path.dirname(currentPath)
      if (parentPath === currentPath) return path.resolve(value)
      unresolvedTail.unshift(path.basename(currentPath))
      currentPath = parentPath
    }
  }
}

const isSameOrChildPath = async (candidatePath: string, parentPath: string): Promise<boolean> => {
  const candidate = await resolveRealPathThroughExistingAncestor(candidatePath)
  const parent = await resolveRealPathThroughExistingAncestor(parentPath)
  const relative = path.relative(parent, candidate)

  return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative))
}

const buildPngFileName = (pageNumber: number, title: string | undefined): string => {
  const paddedNumber = String(pageNumber).padStart(2, '0')
  const sanitizedTitle = sanitizeExportBaseName(String(title || '').trim(), `page-${paddedNumber}`)
  return `${paddedNumber}-${sanitizedTitle}.png`
}

const collectDirectoryZipFiles = (
  dir: string,
  prefix: string,
  zipFiles: Record<string, Uint8Array>
): void => {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name)
    const zipPath = prefix ? `${prefix}/${entry.name}` : entry.name
    if (entry.isDirectory()) {
      collectDirectoryZipFiles(fullPath, zipPath, zipFiles)
    } else if (entry.isFile()) {
      zipFiles[zipPath] = fs.readFileSync(fullPath)
    }
  }
}

const sanitizeMacBundleExecutableName = (value: string): string => {
  const sanitized = value.replace(/[/:]/g, '').trim()
  return sanitized || 'slides'
}

const sanitizeMacBundleIdentifierPart = (value: string): string => {
  const sanitized = value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
  return sanitized || 'slides'
}

const escapeXmlText = (value: string): string =>
  value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')

const buildMacInfoPlist = (
  appName: string,
  executableName: string
): string => `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleExecutable</key>
  <string>${escapeXmlText(executableName)}</string>
  <key>CFBundleIdentifier</key>
  <string>com.amyppt.slidepack.${sanitizeMacBundleIdentifierPart(appName)}</string>
  <key>CFBundleName</key>
  <string>${escapeXmlText(appName)}</string>
  <key>CFBundlePackageType</key>
  <string>APPL</string>
  <key>CFBundleVersion</key>
  <string>1</string>
  <key>CFBundleShortVersionString</key>
  <string>1.0</string>
</dict>
</plist>
`

const collectMacAppZipFiles = (
  appRoot: string,
  appName: string,
  zipFiles: Record<string, Uint8Array | [Uint8Array, unknown]>,
  currentDir = appRoot
): void => {
  for (const entry of fs.readdirSync(currentDir, { withFileTypes: true })) {
    const fullPath = path.join(currentDir, entry.name)
    const relativePath = path.relative(appRoot, fullPath).split(path.sep).join('/')
    const zipPath = `${appName}.app/${relativePath}`
    if (entry.isDirectory()) {
      collectMacAppZipFiles(appRoot, appName, zipFiles, fullPath)
    } else if (entry.isFile()) {
      const mode = fs.statSync(fullPath).mode & 0o777
      zipFiles[zipPath] = [fs.readFileSync(fullPath), { os: 3, attrs: (mode || 0o644) << 16 }]
    }
  }
}

const writeMacAppZip = (
  outputPath: string,
  appName: string,
  viewerPath: string,
  slidesZipData: Uint8Array
): void => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'amy-ppt-slide-pack-app-'))
  try {
    const appRoot = path.join(tempDir, `${appName}.app`)
    const macosDir = path.join(appRoot, 'Contents', 'MacOS')
    const resourcesDir = path.join(appRoot, 'Contents', 'Resources')
    fs.mkdirSync(macosDir, { recursive: true })
    fs.mkdirSync(resourcesDir, { recursive: true })

    const executableName = sanitizeMacBundleExecutableName(appName)
    const executablePath = path.join(macosDir, executableName)
    fs.copyFileSync(viewerPath, executablePath)
    fs.chmodSync(executablePath, 0o755)
    fs.writeFileSync(path.join(resourcesDir, 'slides.zip'), Buffer.from(slidesZipData))
    fs.writeFileSync(
      path.join(appRoot, 'Contents', 'Info.plist'),
      buildMacInfoPlist(appName, executableName),
      'utf-8'
    )

    if (process.platform === 'darwin') {
      try {
        execFileSync(
          'codesign',
          ['--force', '--deep', '--sign', '-', '--timestamp=none', appRoot],
          {
            stdio: 'pipe'
          }
        )
      } catch (error) {
        log.warn('[export:slidePack] codesign failed, continuing with unsigned app bundle', {
          appName,
          message: error instanceof Error ? error.message : String(error)
        })
      }
    }

    if (process.platform === 'darwin') {
      execFileSync('ditto', ['-c', '-k', '--keepParent', `${appName}.app`, outputPath], {
        cwd: tempDir,
        stdio: 'pipe'
      })
      return
    }

    const zipFiles: Record<string, Uint8Array | [Uint8Array, unknown]> = {}
    collectMacAppZipFiles(appRoot, appName, zipFiles)
    fs.writeFileSync(outputPath, Buffer.from(zipSync(zipFiles as Record<string, Uint8Array>)))
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true })
  }
}

export function registerExportHandlers(ctx: IpcContext): void {
  const {
    db,
    resolveSessionPageFiles,
    renderPageToPdfBuffer,
    waitForPrintReadySignal,
    EXPORT_PAGE_READY_TIMEOUT_MS,
    EXPORT_CAPTURE_SETTLE_MS
  } = ctx

  const resolveExportSessionPageFiles = async (sessionId: string) => {
    const projectDir = await ctx.resolveSessionProjectDir(sessionId)
    await ensureSessionRuntimeCompatible(ctx, projectDir)
    return resolveSessionPageFiles(sessionId)
  }

  type ExportPageFile = Awaited<ReturnType<typeof resolveExportSessionPageFiles>>['pages'][number]

  const resolveExportBaseName = (session: Record<string, unknown>, sessionId: string): string => {
    const sessionTitle =
      typeof session.title === 'string' && session.title.trim().length > 0
        ? session.title.trim()
        : `amy-ppt-${sessionId}`
    return sanitizeExportBaseName(sessionTitle, `amy-ppt-${sessionId}`)
  }

  const renderPagesToPngBatched = async (args: {
    sessionId: string
    kind: 'pdf' | 'longImage' | 'png'
    pages: ExportPageFile[]
    slideSize: ReturnType<typeof requireSessionSlideSize>
    sendProgress: ReturnType<typeof createExportProgressSender>
    progressStart: number
    progressEnd: number
    onRendered: (
      page: ExportPageFile,
      rendered: { pngBuffer: Buffer; warning?: string }
    ) => Promise<void> | void
  }): Promise<string[]> => {
    const warnings: string[] = []
    let renderedCount = 0
    for (let start = 0; start < args.pages.length; start += EXPORT_PAGE_RENDER_CONCURRENCY) {
      const pageBatch = args.pages.slice(start, start + EXPORT_PAGE_RENDER_CONCURRENCY)
      const renderedBatch = await mapPageBatch(pageBatch, async (page) => {
        log.info(`[export:${args.kind}] render page`, {
          sessionId: args.sessionId,
          pageId: page.pageId,
          htmlPath: page.htmlPath
        })
        const rendered = await renderPageToPdfBuffer({
          page,
          timeoutMs: EXPORT_PAGE_READY_TIMEOUT_MS,
          slideSize: args.slideSize
        })
        return { page, rendered }
      })
      for (const { page, rendered } of renderedBatch) {
        if (rendered.warning) warnings.push(rendered.warning)
        await args.onRendered(page, rendered)
        renderedCount += 1
        args.sendProgress({
          stage: 'rendering',
          progress: scaleExportProgress(
            renderedCount,
            args.pages.length,
            args.progressStart,
            args.progressEnd
          ),
          current: renderedCount,
          total: args.pages.length
        })
      }
    }
    return warnings
  }

  const runRenderedWebExport = async (args: {
    event: RpcInvokeEvent
    payload: unknown
    kind: 'pdf' | 'longImage' | 'png'
    fileNameForBase: (sanitizedBaseName: string) => string
    progressEnd: number
    buildOutput: (params: {
      sessionId: string
      pages: Awaited<ReturnType<typeof resolveExportSessionPageFiles>>['pages']
      slideSize: ReturnType<typeof requireSessionSlideSize>
      sendProgress: ReturnType<typeof createExportProgressSender>
      renderBatched: (
        onRendered: (
          page: Awaited<ReturnType<typeof resolveExportSessionPageFiles>>['pages'][number],
          rendered: { pngBuffer: Buffer; warning?: string }
        ) => Promise<void> | void
      ) => Promise<string[]>
    }) => Promise<{ bytes: Uint8Array | Buffer; warnings: string[] }>
  }) => {
    const sessionId = parseSessionId(args.payload)
    if (!sessionId) {
      throw new Error('sessionId 不能为空')
    }

    const { session, pages } = await resolveExportSessionPageFiles(sessionId)
    const slideSize = requireSessionSlideSize(session)
    const downloadFileName = args.fileNameForBase(resolveExportBaseName(session, sessionId))
    const outputFilePath = path.join(getWebExportsRoot(), `${Date.now()}-${downloadFileName}`)
    const sendProgress = createExportProgressSender(args.event, sessionId, args.kind)
    let outputTransaction: ExportOutputTransaction | null = null

    try {
      outputTransaction = await createExportOutputTransaction(outputFilePath)
      sendProgress({
        stage: 'preparing',
        progress: 3,
        current: 0,
        total: pages.length
      })

      const { bytes, warnings } = await args.buildOutput({
        sessionId,
        pages,
        slideSize,
        sendProgress,
        renderBatched: (onRendered) =>
          renderPagesToPngBatched({
            sessionId,
            kind: args.kind,
            pages,
            slideSize,
            sendProgress,
            progressStart: 8,
            progressEnd: args.progressEnd,
            onRendered
          })
      })

      sendProgress({
        stage: 'writing',
        progress: 94,
        current: pages.length,
        total: pages.length
      })
      await fs.promises.writeFile(outputTransaction.tempPath, bytes)
      await outputTransaction.commit()
      const project = await db.getProject(sessionId)
      if (project?.id) {
        await db.updateProjectStatus(project.id, 'exported')
      }

      log.info(`[export:${args.kind}] completed`, {
        sessionId,
        pageCount: pages.length,
        filePath: outputFilePath,
        warningCount: warnings.length
      })
      const dl = registerDownloadToken(outputFilePath, downloadFileName)
      return {
        success: true,
        cancelled: false,
        path: outputFilePath,
        downloadUrl: dl.downloadUrl,
        fileName: dl.fileName,
        pageCount: pages.length,
        warnings
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      log.error(`[export:${args.kind}] failed`, {
        sessionId,
        message
      })
      throw error
    } finally {
      await outputTransaction?.cleanup()
    }
  }

  ipcMain.handle('export:capabilities', async (): Promise<ExportCapabilities> => {
    try {
      const ffmpegPath = await resolveBundledFfmpegPath()
      return {
        video: {
          available: Boolean(ffmpegPath),
          reason: ffmpegPath ? null : 'ffmpeg-missing'
        }
      }
    } catch (error) {
      log.warn('[export:capabilities] failed to resolve bundled ffmpeg', {
        message: error instanceof Error ? error.message : String(error)
      })
      return {
        video: {
          available: false,
          reason: 'ffmpeg-check-failed'
        }
      }
    }
  })

  ipcMain.handle('export:pdf', async (event, payload: unknown) =>
    runRenderedWebExport({
      event,
      payload,
      kind: 'pdf',
      fileNameForBase: (base) => `${base}.pdf`,
      progressEnd: 88,
      buildOutput: async ({ slideSize, renderBatched }) => {
        const mergedPdf = await PDFDocument.create()
        const longEdgePoints = 16 * 72
        const pdfPageWidth =
          slideSize.width >= slideSize.height
            ? longEdgePoints
            : longEdgePoints * (slideSize.width / slideSize.height)
        const pdfPageHeight =
          slideSize.height >= slideSize.width
            ? longEdgePoints
            : longEdgePoints * (slideSize.height / slideSize.width)

        const warnings = await renderBatched(async (_page, rendered) => {
          const embeddedImage = await mergedPdf.embedPng(rendered.pngBuffer)
          const pageDoc = mergedPdf.addPage([pdfPageWidth, pdfPageHeight])
          pageDoc.drawImage(embeddedImage, {
            x: 0,
            y: 0,
            width: pdfPageWidth,
            height: pdfPageHeight
          })
        })
        return { bytes: await mergedPdf.save(), warnings }
      }
    })
  )

  ipcMain.handle('export:longImage', async (event, payload: unknown) =>
    runRenderedWebExport({
      event,
      payload,
      kind: 'longImage',
      fileNameForBase: (base) => `${base}-long.png`,
      progressEnd: 80,
      buildOutput: async ({ pages, sendProgress, renderBatched }) => {
        const pagePngBuffers: Buffer[] = []
        const warnings = await renderBatched((_page, rendered) => {
          pagePngBuffers.push(rendered.pngBuffer)
        })
        sendProgress({
          stage: 'packaging',
          progress: 88,
          current: pages.length,
          total: pages.length
        })
        return { bytes: stitchPngBuffersVertical(pagePngBuffers), warnings }
      }
    })
  )

  ipcMain.handle('export:png', async (event, payload: unknown) =>
    runRenderedWebExport({
      event,
      payload,
      kind: 'png',
      fileNameForBase: (base) => `${base}-images.zip`,
      progressEnd: 86,
      buildOutput: async ({ pages, sendProgress, renderBatched }) => {
        const pngZipFiles: Record<string, Uint8Array> = {}
        const warnings = await renderBatched((page, rendered) => {
          pngZipFiles[buildPngFileName(page.pageNumber, page.title)] = new Uint8Array(
            rendered.pngBuffer
          )
        })
        sendProgress({
          stage: 'packaging',
          progress: 92,
          current: pages.length,
          total: pages.length
        })
        return { bytes: Buffer.from(zipSync(pngZipFiles)), warnings }
      }
    })
  )

  ipcMain.handle('export:pptx', async (event, payload: unknown) => {
    const sessionId = parseSessionId(payload)
    if (!sessionId) {
      throw new Error('sessionId 不能为空')
    }
    const imageOnly = parseImageOnly(payload)
    const fontEmbedMode = imageOnly ? 'never' : parseFontEmbedMode(payload)
    const nativeChartMode: NativeChartMode = imageOnly ? 'preserve' : parseNativeChartMode(payload)
    const requestedPageId = parseExportPageId(payload)

    const { session, pages: allPages, projectDir } = await resolveExportSessionPageFiles(sessionId)
    const slideSize = requireSessionSlideSize(session)
    assertPptxExportSupported(slideSize)
    const pptxLayout = resolvePptxExportLayout(slideSize)
    const pages = requestedPageId
      ? allPages.filter((page) => page.id === requestedPageId)
      : allPages
    await assertPptxPagesHaveResolvedIcons(pages)
    if (requestedPageId && pages.length === 0) {
      throw new Error(`页面不存在：${requestedPageId}`)
    }
    const sessionTitle =
      typeof session.title === 'string' && session.title.trim().length > 0
        ? session.title.trim()
        : `amy-ppt-${sessionId}`
    const prefix = imageOnly ? '【Image】' : '【Edit】'
    const singlePage = requestedPageId && pages.length === 1 ? pages[0] : null
    const singlePageTitle = singlePage
      ? singlePage.title.trim() || `P${String(singlePage.pageNumber).padStart(2, '0')}`
      : ''
    const sanitizedBaseName = sanitizeExportBaseName(
      singlePage ? `${prefix}${singlePageTitle}` : `${prefix}${sessionTitle}`,
      `amy-ppt-${sessionId}`
    )

    const downloadFileName = `${sanitizedBaseName}.pptx`
    const outputFilePath = path.join(getWebExportsRoot(), `${Date.now()}-${downloadFileName}`)

    const sendProgress = createExportProgressSender(event, sessionId, 'pptx')
    const warnings: string[] = []
    let outputTransaction: ExportOutputTransaction | null = null

    try {
      outputTransaction = await createExportOutputTransaction(outputFilePath)
      let extractedCount = 0
      sendProgress({
        stage: 'preparing',
        progress: 3,
        current: 0,
        total: pages.length
      })
      const slides: HtmlToPptxSlide[] = []
      const chartSidecars: SlideChartSidecar[] = []
      const geometrySidecars: SlideGeometrySidecar[] = []
      for (let start = 0; start < pages.length; start += EXPORT_PAGE_RENDER_CONCURRENCY) {
        const pageBatch = pages.slice(start, start + EXPORT_PAGE_RENDER_CONCURRENCY)
        const extractedPages = await mapPageBatch(pageBatch, async (page) => {
          const mode = imageOnly ? 'image' : 'editable'
          log.info('[export:pptx] extract page', {
            sessionId,
            sessionPageId: page.id,
            pageId: page.pageId,
            htmlPath: page.htmlPath,
            mode,
            nativeChartMode,
            singlePage: Boolean(requestedPageId)
          })
          const result = imageOnly
            ? await captureHtmlPageToPptxImageSlide({
                page,
                slideSize,
                timeoutMs: EXPORT_PAGE_READY_TIMEOUT_MS,
                settleMs: EXPORT_CAPTURE_SETTLE_MS,
                waitForPrintReadySignal
              })
            : await extractHtmlPageToPptxSlide({
                page,
                slideSize,
                timeoutMs: EXPORT_PAGE_READY_TIMEOUT_MS,
                settleMs: EXPORT_CAPTURE_SETTLE_MS,
                animationMode: 'slide-transition',
                extractNativeCharts: nativeChartMode === 'editable',
                waitForPrintReadySignal
              })
          return { page, result }
        })
        for (const { page, result: extracted } of extractedPages) {
          slides.push(extracted.slide)
          chartSidecars.push({
            pageId: page.pageId,
            charts: extracted.charts ?? []
          })
          geometrySidecars.push({
            pageId: page.pageId,
            geometries: extracted.geometries ?? []
          })
          if (extracted.warning) warnings.push(extracted.warning)
          extractedCount += 1
          sendProgress({
            stage: 'rendering',
            progress: scaleExportProgress(extractedCount, pages.length, 8, 82),
            current: extractedCount,
            total: pages.length
          })
        }
      }

      if (!imageOnly) {
        const pagesWithoutText = slides.filter((s) => s.texts.length === 0).length
        if (pagesWithoutText > 0) {
          warnings.push(`${pages.length} 页中有 ${pagesWithoutText} 页未提取到可编辑文本。`)
        }
      }

      // Collect embedded fonts (editable mode only). The user-facing behavior is
      // always "try to include fonts"; fallback is internal compatibility handling.
      let embeddedFonts: HtmlToPptxEmbeddedFont[] = []
      if (!imageOnly) {
        try {
          sendProgress({
            stage: 'packaging',
            progress: 88,
            current: pages.length,
            total: pages.length
          })
          embeddedFonts = await collectEmbeddedFonts(projectDir, slides, {
            mode: fontEmbedMode,
            maxTotalBytes: 20 * 1024 * 1024,
            pageHtmlPaths: pages.map((page) => page.htmlPath),
            extraFontUsages: collectNativeChartFontUsages(chartSidecars, nativeChartMode),
            onWarning: (message) => {
              if (!warnings.includes(message)) warnings.push(message)
            }
          })
        } catch (error) {
          log.warn('[export:pptx] font embedding collection failed, fallback to system fonts', {
            sessionId,
            message: error instanceof Error ? error.message : String(error)
          })
          warnings.push('字体嵌入失败，已自动改用 PowerPoint 本机字体导出。')
        }
      }

      sendProgress({
        stage: 'writing',
        progress: 94,
        current: pages.length,
        total: pages.length
      })
      try {
        await writeHtmlToPptx(outputTransaction.tempPath, {
          title: sessionTitle,
          author: 'Amy-PPT',
          slides,
          slideSize: {
            widthIn: pptxLayout.slideWidthIn,
            heightIn: pptxLayout.slideHeightIn
          },
          embeddedFonts: embeddedFonts.length > 0 ? embeddedFonts : undefined
        })
      } catch (error) {
        if (embeddedFonts.length === 0) throw error
        log.warn('[export:pptx] write with embedded fonts failed, retry without fonts', {
          sessionId,
          message: error instanceof Error ? error.message : String(error)
        })
        warnings.push('字体嵌入写入失败，已自动降级为 PowerPoint 本机字体导出。')
        embeddedFonts = []
        await writeHtmlToPptx(outputTransaction.tempPath, {
          title: sessionTitle,
          author: 'Amy-PPT',
          slides,
          slideSize: {
            widthIn: pptxLayout.slideWidthIn,
            heightIn: pptxLayout.slideHeightIn
          }
        })
      }
      let nativeChartsSummary: ChartUpgradeSummary | undefined
      if (!imageOnly) {
        const tableFix = normalizePptxTableCells(outputTransaction.tempPath)
        if (tableFix.normalizedCells > 0) {
          log.info('[export:pptx] normalized table cell OOXML element order', {
            sessionId,
            slidesUpdated: tableFix.slidesUpdated,
            normalizedCells: tableFix.normalizedCells
          })
        }
        if (nativeChartMode === 'editable') {
          nativeChartsSummary = injectNativeChartsIntoPptx(
            outputTransaction.tempPath,
            chartSidecars,
            { mode: nativeChartMode }
          )
          log.info('[export:pptx] native Excel chart upgrade summary', {
            sessionId,
            upgraded: nativeChartsSummary.upgraded,
            preserved: nativeChartsSummary.preserved,
            reasons: nativeChartsSummary.reasons
          })
        }
        const geometrySummary = normalizePptxGeometries(
          outputTransaction.tempPath,
          geometrySidecars
        )
        if (
          geometrySummary.picturesUpdated > 0 ||
          geometrySummary.shapesUpdated > 0 ||
          geometrySummary.skipped > 0
        ) {
          log.info('[export:pptx] applied native rounded geometries', {
            sessionId,
            slidesUpdated: geometrySummary.slidesUpdated,
            picturesUpdated: geometrySummary.picturesUpdated,
            shapesUpdated: geometrySummary.shapesUpdated,
            skipped: geometrySummary.skipped,
            reasons: geometrySummary.reasons
          })
        }
      }
      await outputTransaction.commit()
      const project = await db.getProject(sessionId)
      if (project?.id) {
        await db.updateProjectStatus(project.id, 'exported')
      }

      log.info('[export:pptx] completed', {
        sessionId,
        pageCount: slides.length,
        filePath: outputFilePath,
        warningCount: warnings.length,
        imageOnly,
        nativeChartMode,
        nativeChartsUpgraded: nativeChartsSummary?.upgraded ?? 0,
        sessionPageId: requestedPageId || undefined,
        fontEmbedMode,
        embeddedFontCount: embeddedFonts.length
      })
      const dl = registerDownloadToken(outputFilePath, downloadFileName)
      return {
        success: true,
        cancelled: false,
        path: outputFilePath,
        downloadUrl: dl.downloadUrl,
        fileName: dl.fileName,
        pageCount: slides.length,
        warnings,
        ...(nativeChartsSummary ? { nativeChartsSummary } : {})
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      log.error('[export:pptx] failed', {
        sessionId,
        message
      })
      throw error
    } finally {
      await outputTransaction?.cleanup()
    }
  })

  ipcMain.handle('export:video', async (event, payload: unknown) => {
    const sessionId = parseSessionId(payload)
    if (!sessionId) {
      throw new Error('sessionId 不能为空')
    }
    if (!(await resolveBundledFfmpegPath())) {
      throw new Error(
        '视频编码器缺失，无法导出视频。请确认 resources/ffmpeg 中包含当前平台的 ffmpeg。'
      )
    }
    const requestedPageId = parseExportPageId(payload)
    const fps = normalizeVideoExportFps(
      payload && typeof payload === 'object' ? (payload as PptxExportPayload).fps : undefined
    )
    const secondsPerPage = normalizeVideoExportSecondsPerPage(
      payload && typeof payload === 'object'
        ? (payload as PptxExportPayload).secondsPerPage
        : undefined
    )

    const { session, pages: allPages, projectDir } = await resolveExportSessionPageFiles(sessionId)
    const slideSize = requireSessionSlideSize(session)
    const pages = requestedPageId
      ? allPages.filter((page) => page.id === requestedPageId)
      : allPages
    if (requestedPageId && pages.length === 0) {
      throw new Error(`页面不存在：${requestedPageId}`)
    }
    const sessionTitle =
      typeof session.title === 'string' && session.title.trim().length > 0
        ? session.title.trim()
        : `amy-ppt-${sessionId}`
    const singlePage = requestedPageId && pages.length === 1 ? pages[0] : null
    const singlePageTitle = singlePage
      ? singlePage.title.trim() || `P${String(singlePage.pageNumber).padStart(2, '0')}`
      : ''
    const sanitizedBaseName = sanitizeExportBaseName(
      singlePage ? `【Video】${singlePageTitle}` : `【Video】${sessionTitle}`,
      `amy-ppt-${sessionId}`
    )

    const downloadFileName = `${sanitizedBaseName}.mp4`
    const outputFilePath = path.join(getWebExportsRoot(), `${Date.now()}-${downloadFileName}`)

    const sendProgress = createExportProgressSender(event, sessionId, 'video')
    let outputTransaction: ExportOutputTransaction | null = null
    try {
      outputTransaction = await createExportOutputTransaction(outputFilePath)
      sendProgress({
        stage: 'preparing',
        progress: 3,
        current: 0,
        total: pages.length
      })
      log.info('[export:video] starting', {
        sessionId,
        pageCount: pages.length,
        filePath: outputFilePath,
        fps,
        secondsPerPage,
        slideWidth: slideSize.width,
        slideHeight: slideSize.height,
        sessionPageId: requestedPageId || undefined
      })
      const exported = await exportHtmlPagesToVideo({
        pages,
        outputPath: outputTransaction.tempPath,
        tempRootDir: path.dirname(projectDir),
        slideSize,
        fps,
        captureFps:
          payload && typeof payload === 'object'
            ? normalizeVideoExportFps((payload as PptxExportPayload).captureFps)
            : undefined,
        secondsPerPage,
        timeoutMs: EXPORT_PAGE_READY_TIMEOUT_MS,
        settleMs: EXPORT_CAPTURE_SETTLE_MS,
        waitForPrintReadySignal,
        onProgress: (progress) => {
          sendProgress({
            stage: progress.stage,
            progress:
              progress.stage === 'writing'
                ? 94
                : scaleExportProgress(progress.current || 0, progress.total || pages.length, 8, 86),
            current: progress.current,
            total: progress.total
          })
        }
      })
      await outputTransaction.commit()
      const project = await db.getProject(sessionId)
      if (project?.id) {
        await db.updateProjectStatus(project.id, 'exported')
      }

      log.info('[export:video] completed', {
        sessionId,
        pageCount: exported.pageCount,
        frameCount: exported.frameCount,
        durationMs: exported.durationMs,
        filePath: outputFilePath,
        warningCount: exported.warnings.length
      })
      const dl = registerDownloadToken(outputFilePath, downloadFileName)
      return {
        success: true,
        cancelled: false,
        path: outputFilePath,
        downloadUrl: dl.downloadUrl,
        fileName: dl.fileName,
        pageCount: exported.pageCount,
        durationMs: exported.durationMs,
        frameCount: exported.frameCount,
        warnings: exported.warnings
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      log.error('[export:video] failed', {
        sessionId,
        message
      })
      throw error
    } finally {
      await outputTransaction?.cleanup()
    }
  })

  ipcMain.handle('export:outlinesMarkdown', async (event, payload: unknown) => {
    const sessionId = parseSessionId(payload)
    if (!sessionId) {
      throw new Error('sessionId 不能为空')
    }

    const { session, projectDir } = await resolveExportSessionPageFiles(sessionId)
    const pages = await db.listSessionPages(sessionId)
    if (pages.length === 0) {
      throw new Error('没有可导出的大纲页面')
    }
    const outlines = await resolveOutlinesForPages(db, sessionId, pages)
    const rawTitle =
      typeof session.title === 'string' && session.title.trim().length > 0
        ? session.title.trim()
        : `amy-ppt-${sessionId}`
    const baseName = sanitizeExportBaseName(`${rawTitle}-大纲`, `amy-ppt-${sessionId}-outline`)
    const content = buildOutlinesMarkdown({
      title: rawTitle,
      pages,
      outlines
    })

    const downloadFileName = `${baseName}.md`
    const outputFilePath = path.join(getWebExportsRoot(), `${Date.now()}-${downloadFileName}`)

    let outputTransaction: ExportOutputTransaction | null = null
    try {
      outputTransaction = await createExportOutputTransaction(outputFilePath)
      await fs.promises.writeFile(outputTransaction.tempPath, content, 'utf-8')
      await outputTransaction.commit()
      log.info('[export:outlinesMarkdown] completed', {
        sessionId,
        filePath: outputFilePath,
        byteLength: Buffer.byteLength(content, 'utf-8')
      })
      const dl = registerDownloadToken(outputFilePath, downloadFileName)
      return {
        success: true,
        cancelled: false,
        path: outputFilePath,
        downloadUrl: dl.downloadUrl,
        fileName: dl.fileName,
        warnings: []
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      log.error('[export:outlinesMarkdown] failed', {
        sessionId,
        message
      })
      throw error
    } finally {
      await outputTransaction?.cleanup()
    }
  })

  // Export: slide-pack (standalone executable with embedded slides)
  ipcMain.handle('export:slidePack', async (event, payload: unknown) => {
    const sessionId = parseSessionId(payload)
    if (!sessionId) throw new Error('Missing sessionId')

    let outputTransaction: ExportOutputTransaction | null = null
    try {
      const { session, projectDir } = await resolveExportSessionPageFiles(sessionId)

      // Find pre-compiled viewer binary in resources
      const resourcesDir = getResourcesRoot()

      const targets = [
        {
          platform: 'macos-arm64',
          bin: 'slide-pack-darwin-arm64',
          ext: '',
          os: 'darwin',
          arch: 'arm64'
        },
        {
          platform: 'macos-amd64',
          bin: 'slide-pack-darwin-amd64',
          ext: '',
          os: 'darwin',
          arch: 'x64'
        },
        {
          platform: 'windows-amd64',
          bin: 'slide-pack-windows-amd64.exe',
          ext: '.exe',
          os: 'win32',
          arch: 'x64'
        }
      ]

      const rawTitle =
        typeof session.title === 'string' && session.title.trim() ? session.title.trim() : 'slides'
      const sessionName = sanitizeExportBaseName(rawTitle, 'slides')

      const outputParentDir = getWebExportsRoot()
      const sendProgress = createExportProgressSender(event, sessionId, 'slidePack')
      // Create output folder
      const outputFolder = path.join(outputParentDir, `amy-ppt-${nanoid(8)}`)
      outputTransaction = await createExportOutputTransaction(outputFolder)
      fs.mkdirSync(outputTransaction.tempPath, { recursive: true })

      log.info('[export:slidePack] starting', { sessionId, projectDir, outputFolder })
      sendProgress({
        stage: 'preparing',
        progress: 5
      })

      // ZIP all slides
      const zipFiles: Record<string, Uint8Array> = {}
      const collectFiles = (dir: string, prefix: string) => {
        for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
          if (entry.name.startsWith('.')) continue
          const fullPath = path.join(dir, entry.name)
          const zipPath = prefix ? `${prefix}/${entry.name}` : entry.name
          if (entry.isDirectory()) {
            collectFiles(fullPath, zipPath)
          } else {
            zipFiles[zipPath] = fs.readFileSync(fullPath)
          }
        }
      }
      collectFiles(projectDir, '')
      sendProgress({
        stage: 'packaging',
        progress: 45
      })
      const zipData = zipSync(zipFiles)

      log.info('[export:slidePack] zip created', {
        fileCount: Object.keys(zipFiles).length,
        zipSize: zipData.byteLength
      })

      const generatedFiles: string[] = []

      // macOS uses an app bundle with slides.zip in Resources; Windows keeps the trailer format.
      let generatedTargetCount = 0
      for (const t of targets) {
        const viewerPath = path.join(resourcesDir, t.bin)
        if (!fs.existsSync(viewerPath)) {
          log.warn('[export:slidePack] skip platform, viewer not found', { bin: t.bin })
          continue
        }

        if (t.os === 'darwin') {
          const appName = `${sessionName}-${t.platform}`
          const zipOutputName = `${appName}.app.zip`
          writeMacAppZip(
            path.join(outputTransaction.tempPath, zipOutputName),
            appName,
            viewerPath,
            zipData
          )
          generatedFiles.push(zipOutputName)
        } else {
          const viewerData = fs.readFileSync(viewerPath)
          const outputName = `${sessionName}-${t.platform}${t.ext}`

          // Trailer: uint64 LE = ZIP data length
          const trailer = Buffer.alloc(8)
          trailer.writeBigUInt64LE(BigInt(zipData.byteLength))

          const output = Buffer.concat([viewerData, Buffer.from(zipData), trailer])
          const outputPath = path.join(outputTransaction.tempPath, outputName)
          fs.writeFileSync(outputPath, output)
          fs.chmodSync(outputPath, 0o755)
          generatedFiles.push(outputName)
        }
        generatedTargetCount += 1
        sendProgress({
          stage: 'packaging',
          progress: scaleExportProgress(generatedTargetCount, targets.length, 55, 90),
          current: generatedTargetCount,
          total: targets.length
        })
      }

      sendProgress({
        stage: 'writing',
        progress: 95
      })
      // Write README.txt
      const readmeContent = `演示文稿预览包
================

双击对应平台的文件即可在浏览器中打开演示。

文件说明：
  *-macos-arm64.app.zip     → Apple Silicon Mac (M1/M2/M3/M4)
  *-macos-amd64.app.zip     → Intel Mac
  *-windows-amd64.exe       → Windows 电脑

使用方法：
  macOS：先解压 .app.zip，再双击 .app 打开
  Windows：双击 .exe 文件打开
  如果提示"无法打开"，请右键 → 打开 → 确认打开

打开后会自动启动浏览器显示演示。
关闭终端窗口或按 Ctrl+C 即可停止。
`
      fs.writeFileSync(path.join(outputTransaction.tempPath, 'README.txt'), readmeContent, 'utf-8')

      if (generatedFiles.length === 0) {
        throw new Error('No viewer binaries found in resources/')
      }

      await outputTransaction.commit()

      const packZipFiles: Record<string, Uint8Array> = {}
      collectDirectoryZipFiles(outputFolder, `${sessionName}-slide-pack`, packZipFiles)
      const packDownloadName = `${sessionName}-slide-pack.zip`
      const packZipPath = path.join(getWebExportsRoot(), `${Date.now()}-${packDownloadName}`)
      await fs.promises.writeFile(packZipPath, Buffer.from(zipSync(packZipFiles)))
      const dl = registerDownloadToken(packZipPath, packDownloadName)

      log.info('[export:slidePack] completed', { sessionId, outputFolder, files: generatedFiles })

      return {
        success: true,
        path: packZipPath,
        downloadUrl: dl.downloadUrl,
        fileName: dl.fileName,
        cancelled: false,
        pageCount: generatedFiles.length,
        warnings: []
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      log.error('[export:slidePack] failed', { sessionId, message })
      throw error
    } finally {
      await outputTransaction?.cleanup()
    }
  })

  ipcMain.handle('export:sessionZip', async (event, payload: unknown) => {
    const sessionId = parseSessionId(payload)
    if (!sessionId) throw new Error('Missing sessionId')

    let outputTransaction: ExportOutputTransaction | null = null
    try {
      const { session, projectDir } = await resolveExportSessionPageFiles(sessionId)
      const rawTitle =
        typeof session.title === 'string' && session.title.trim()
          ? session.title.trim()
          : `amy-ppt-${sessionId}`
      const sessionName = sanitizeExportBaseName(rawTitle, `amy-ppt-${sessionId}`)

      const downloadFileName = `${sessionName}-session.zip`
      const outputFilePath = path.join(getWebExportsRoot(), `${Date.now()}-${downloadFileName}`)

      const sendProgress = createExportProgressSender(event, sessionId, 'sessionZip')
      log.info('[export:sessionZip] starting', {
        sessionId,
        projectDir,
        filePath: outputFilePath
      })
      sendProgress({
        stage: 'preparing',
        progress: 5
      })

      const zipRootName = `amy-ppt-session-${sessionName}`
      const zipFiles: Record<string, Uint8Array> = {}
      collectDirectoryZipFiles(projectDir, zipRootName, zipFiles)
      sendProgress({
        stage: 'packaging',
        progress: 55
      })
      const zipData = zipSync(zipFiles)
      sendProgress({
        stage: 'writing',
        progress: 94
      })
      outputTransaction = await createExportOutputTransaction(outputFilePath)
      await fs.promises.writeFile(outputTransaction.tempPath, Buffer.from(zipData))
      await outputTransaction.commit()

      log.info('[export:sessionZip] completed', {
        sessionId,
        filePath: outputFilePath,
        fileCount: Object.keys(zipFiles).length,
        zipSize: zipData.byteLength
      })
      const dl = registerDownloadToken(outputFilePath, downloadFileName)

      return {
        success: true,
        cancelled: false,
        path: outputFilePath,
        downloadUrl: dl.downloadUrl,
        fileName: dl.fileName,
        pageCount: Object.keys(zipFiles).length,
        warnings: []
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      log.error('[export:sessionZip] failed', { sessionId, message })
      throw error
    } finally {
      await outputTransaction?.cleanup()
    }
  })
}

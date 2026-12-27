import fs from 'fs'
import path from 'path'
import type { Page } from 'playwright-core'
import log from '@server/logger'
import {
  navigatePageToSlideFile,
  PRINT_READY_PREFIX,
  settleFrozenSlideForCapture,
  waitForPrintReadyOnPage,
  withRenderPage
} from '@server/renderer/chromium'
import type { PPTDatabase } from '../../db/database'
import { FREEZE_PAGE_FOR_EXPORT_SCRIPT } from '../../io/html-pptx/browser-scripts'
import type { RuntimeLocalFiles } from './local-files'
import type { SessionProjectResolver } from './session-project'

export type SessionPageFile = {
  id: string
  pageNumber: number
  pageId: string
  title: string
  htmlPath: string
}

export type PageExport = {
  PRINT_READY_PREFIX: string
  EXPORT_PAGE_READY_TIMEOUT_MS: number
  EXPORT_CAPTURE_SETTLE_MS: number
  resolveSessionPageFiles(sessionId: string): Promise<{
    session: Record<string, unknown>
    pages: SessionPageFile[]
    projectDir: string
  }>
  waitForPrintReadySignal(args: {
    page: Page
    pageId: string
    timeoutMs: number
  }): Promise<{ timedOut: boolean; reportedPageId?: string }>
  renderPageToPdfBuffer(args: {
    page: SessionPageFile
    timeoutMs: number
    slideSize: import('@shared/slide-size').SlideSizePreset
  }): Promise<{ pngBuffer: Buffer; warning?: string }>
}

const EXPORT_PAGE_READY_TIMEOUT_MS = 4000
const EXPORT_CAPTURE_SETTLE_MS = 120

export function createPageExport(args: {
  db: PPTDatabase
  localFiles: RuntimeLocalFiles
  sessionProject: SessionProjectResolver
}): PageExport {
  const { db, localFiles, sessionProject } = args

  const resolveSessionPageFiles = async (
    sessionId: string
  ): Promise<{
    session: Record<string, unknown>
    pages: SessionPageFile[]
    projectDir: string
  }> => {
    const session = await db.getSession(sessionId)
    if (!session) throw new Error('Session not found')
    const sessionRecord = session as unknown as Record<string, unknown>
    const projectDir = await sessionProject.resolveSessionProjectDir(sessionId)
    const sessionPages = await db.listSessionPages(sessionId)
    if (sessionPages.length === 0) {
      throw new Error(
        'session_pages is empty after migration; export path requires session_pages as source of truth'
      )
    }
    const pages = sessionPages.map((page) => ({
      id: page.id,
      pageNumber: page.page_number,
      pageId: page.file_slug,
      title: page.title,
      htmlPath: sessionProject.resolveProjectPageHtmlPath(
        projectDir,
        page.file_slug,
        page.html_path
      )
    }))

    const missingPages: string[] = []
    const safePages: SessionPageFile[] = []
    for (const page of pages) {
      try {
        const safePath = await localFiles.assertPathInAllowedRoots({
          filePath: page.htmlPath,
          mode: 'read',
          sessionId,
          htmlOnly: true
        })
        safePages.push({ ...page, htmlPath: safePath })
      } catch {
        missingPages.push(page.pageId)
      }
    }
    if (missingPages.length > 0) {
      throw new Error(`页面文件缺失：${missingPages.join(', ')}`)
    }
    return { session: sessionRecord, pages: safePages, projectDir }
  }

  const waitForPrintReadySignal = (signalArgs: {
    page: Page
    pageId: string
    timeoutMs: number
  }): Promise<{ timedOut: boolean; reportedPageId?: string }> =>
    waitForPrintReadyOnPage(signalArgs)

  const renderPageToPdfBuffer = async (renderArgs: {
    page: SessionPageFile
    timeoutMs: number
    slideSize: import('@shared/slide-size').SlideSizePreset
  }): Promise<{ pngBuffer: Buffer; warning?: string }> => {
    const { page: slidePage, timeoutMs, slideSize } = renderArgs
    const captureWidth = slideSize.width
    const captureHeight = slideSize.height

    return withRenderPage(
      {
        width: captureWidth,
        height: captureHeight,
        timeoutMs: Math.max(20_000, timeoutMs + 5000),
        contextKey: path.dirname(slidePage.htmlPath)
      },
      async (browserPage) => {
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

        await browserPage.evaluate(FREEZE_PAGE_FOR_EXPORT_SCRIPT)
        const readyResult = await readyWaitPromise
        if (readyResult.timedOut) {
          log.warn('[export:pdf] print ready timeout', {
            pageId: slidePage.pageId,
            htmlPath: slidePage.htmlPath,
            timeoutMs
          })
        }
        await settleFrozenSlideForCapture({
          page: browserPage,
          freezeScript: FREEZE_PAGE_FOR_EXPORT_SCRIPT,
          initialSettleMs: EXPORT_CAPTURE_SETTLE_MS,
          animationDrainMs: 350,
          finalSettleMs: 80
        })

        const pngBuffer = await browserPage.screenshot({
          type: 'png',
          clip: { x: 0, y: 0, width: captureWidth, height: captureHeight }
        })

        return {
          pngBuffer,
          warning: readyResult.timedOut
            ? `页面 ${slidePage.pageId} 未收到打印就绪信号，已按当前状态导出`
            : undefined
        }
      }
    )
  }

  return {
    PRINT_READY_PREFIX,
    EXPORT_PAGE_READY_TIMEOUT_MS,
    EXPORT_CAPTURE_SETTLE_MS,
    resolveSessionPageFiles,
    waitForPrintReadySignal,
    renderPageToPdfBuffer
  }
}

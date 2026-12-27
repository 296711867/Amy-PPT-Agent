import fs from 'fs'
import os from 'os'
import path from 'path'
import { unzipSync } from 'fflate'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => {
  const handlers = new Map<string, (...args: any[]) => Promise<unknown>>()
  return {
    handlers,
    exportsRoot: '',
    ipcMain: {
      handle: vi.fn((channel: string, handler: (...args: any[]) => Promise<unknown>) => {
        handlers.set(channel, handler)
      })
    },
    writeHtmlToPptx: vi.fn(),
    exportHtmlPagesToVideo: vi.fn(),
    resolveBundledFfmpegPath: vi.fn(),
    renderPageToPdfBuffer: vi.fn(),
    captureHtmlPageToPptxImageSlide: vi.fn(),
    extractHtmlPageToPptxSlide: vi.fn(),
    assertPptxPagesHaveResolvedIcons: vi.fn(),
    collectEmbeddedFonts: vi.fn(),
    normalizeVideoExportFps: vi.fn((value: unknown) => Number(value) || 24),
    normalizeVideoExportSecondsPerPage: vi.fn((value: unknown) => Number(value) || 1)
  }
})

vi.mock('@server/rpc-bus', () => ({
  rpcBus: state.ipcMain
}))
vi.mock('@server/logger', () => ({
  default: { info: vi.fn(), warn: vi.fn(), error: vi.fn() }
}))
vi.mock('@server/env', () => ({
  getResourcesRoot: () => state.exportsRoot,
  getWebExportsRoot: () => state.exportsRoot
}))
vi.mock('@server/files/mounts', () => ({
  registerDownloadToken: (filePath: string, fileName: string) => ({
    token: 'tok-test',
    downloadUrl: `/api/download/tok-test?name=${encodeURIComponent(fileName)}`,
    fileName,
    filePath
  })
}))
vi.mock('@arcsin1/html2pptx/node', () => ({ writeHtmlToPptx: state.writeHtmlToPptx }))
vi.mock('../../../src/main/io/html-pptx/renderer', () => ({
  captureHtmlPageToPptxImageSlide: state.captureHtmlPageToPptxImageSlide,
  extractHtmlPageToPptxSlide: state.extractHtmlPageToPptxSlide
}))
vi.mock('../../../src/main/io/html-pptx/icon-preflight', () => ({
  assertPptxPagesHaveResolvedIcons: state.assertPptxPagesHaveResolvedIcons
}))
vi.mock('../../../src/main/io/html-pptx/font-collect', () => ({
  collectEmbeddedFonts: state.collectEmbeddedFonts
}))
vi.mock('../../../src/main/io/html-video/exporter', () => ({
  exportHtmlPagesToVideo: state.exportHtmlPagesToVideo,
  normalizeVideoExportFps: state.normalizeVideoExportFps,
  normalizeVideoExportSecondsPerPage: state.normalizeVideoExportSecondsPerPage,
  resolveBundledFfmpegPath: state.resolveBundledFfmpegPath
}))

const onePixelPng = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  'base64'
)

const page = {
  id: 'page-1',
  pageNumber: 1,
  pageId: 'page-1',
  title: 'Cover',
  htmlPath: '/session/page-1.html'
}

const createContext = (projectDir: string, renderPageToPdfBuffer = state.renderPageToPdfBuffer) => ({
  db: {
    getProject: vi.fn().mockResolvedValue({ id: 'project-1' }),
    updateProjectStatus: vi.fn().mockResolvedValue(undefined),
    listSessionPages: vi.fn().mockResolvedValue([
      { id: 'page-1', page_number: 1, title: 'Cover' }
    ])
  },
  ensureSessionAssets: vi.fn().mockResolvedValue(undefined),
  resolveSessionProjectDir: vi.fn().mockResolvedValue(projectDir),
  resolveSessionPageFiles: vi.fn().mockResolvedValue({
    session: {
      id: 'session-1',
      title: 'Demo',
      slideSizeId: 'wide-16-9',
      slideWidth: 1600,
      slideHeight: 900
    },
    pages: [page],
    projectDir
  }),
  renderPageToPdfBuffer,
  waitForPrintReadySignal: vi.fn(),
  EXPORT_PAGE_READY_TIMEOUT_MS: 4000,
  EXPORT_CAPTURE_SETTLE_MS: 120
})

const createEvent = () => ({ sender: { send: vi.fn() } })

let registerExportHandlers: typeof import('../../../src/main/io/export-handlers').registerExportHandlers

const temporaryDirectories: string[] = []

const createTemporaryDirectory = async (prefix: string): Promise<string> => {
  const directory = await fs.promises.mkdtemp(path.join(os.tmpdir(), prefix))
  temporaryDirectories.push(directory)
  return directory
}

beforeEach(async () => {
  vi.resetModules()
  state.handlers.clear()
  state.ipcMain.handle.mockClear()
  state.exportsRoot = await createTemporaryDirectory('amy-ppt-web-exports-')
  state.writeHtmlToPptx.mockReset().mockImplementation(async (outputPath: string) => {
    await fs.promises.writeFile(outputPath, 'pptx-output', 'utf-8')
  })
  state.exportHtmlPagesToVideo.mockReset().mockImplementation(async (options: { outputPath: string }) => {
    await fs.promises.writeFile(options.outputPath, 'video-output', 'utf-8')
    return { pageCount: 1, frameCount: 24, durationMs: 1000, warnings: [] }
  })
  state.resolveBundledFfmpegPath.mockReset().mockResolvedValue('/resources/ffmpeg/ffmpeg')
  state.captureHtmlPageToPptxImageSlide.mockReset().mockResolvedValue({
    slide: { texts: [], shapes: [] }
  })
  state.extractHtmlPageToPptxSlide.mockReset().mockResolvedValue({
    slide: { texts: [], shapes: [] }
  })
  state.assertPptxPagesHaveResolvedIcons.mockReset().mockResolvedValue(undefined)
  state.collectEmbeddedFonts.mockReset().mockResolvedValue([])
  state.normalizeVideoExportFps.mockClear()
  state.normalizeVideoExportSecondsPerPage.mockClear()
  state.renderPageToPdfBuffer.mockReset().mockResolvedValue({ pngBuffer: onePixelPng })
  const exportHandlers = await import('../../../src/main/io/export-handlers')
  registerExportHandlers = exportHandlers.registerExportHandlers
})

afterEach(async () => {
  await Promise.all(
    temporaryDirectories
      .splice(0)
      .map((directory) => fs.promises.rm(directory, { recursive: true, force: true }))
  )
})

describe('export output transactions in Web RPC handlers', () => {
  it('reports bundled ffmpeg availability through the renderer-safe capability handler', async () => {
    const projectDir = await createTemporaryDirectory('amy-ppt-export-handler-')
    registerExportHandlers(createContext(projectDir) as never)

    await expect(state.handlers.get('export:capabilities')?.(createEvent(), undefined)).resolves.toEqual({
      video: { available: true, reason: null }
    })

    state.resolveBundledFfmpegPath.mockResolvedValueOnce(null)
    await expect(state.handlers.get('export:capabilities')?.(createEvent(), undefined)).resolves.toEqual({
      video: { available: false, reason: 'ffmpeg-missing' }
    })
  })

  it('refreshes old runtime assets before resolving pages and commits PDF output for Web download', async () => {
    const projectDir = await createTemporaryDirectory('amy-ppt-export-handler-')
    const context = createContext(projectDir)
    registerExportHandlers(context as never)

    const result = (await state.handlers.get('export:pdf')?.(createEvent(), 'session-1')) as {
      success: boolean
      path: string
      downloadUrl: string
      fileName: string
    }

    expect(result).toMatchObject({
      success: true,
      fileName: 'Demo.pdf',
      downloadUrl: expect.stringContaining('/api/download/')
    })
    expect((await fs.promises.readFile(result.path)).byteLength).toBeGreaterThan(0)
    expect(context.ensureSessionAssets).toHaveBeenCalledTimes(1)
    expect(context.ensureSessionAssets.mock.invocationCallOrder[0]).toBeLessThan(
      context.resolveSessionPageFiles.mock.invocationCallOrder[0]
    )
  })

  it('commits PPTX output only after the writer succeeds', async () => {
    const projectDir = await createTemporaryDirectory('amy-ppt-export-handler-')
    registerExportHandlers(createContext(projectDir) as never)

    const result = (await state.handlers.get('export:pptx')?.(createEvent(), 'session-1')) as {
      success: boolean
      path: string
      downloadUrl: string
      fileName: string
    }

    expect(result).toMatchObject({
      success: true,
      fileName: '【Edit】Demo.pptx',
      downloadUrl: expect.stringContaining('/api/download/')
    })
    expect(await fs.promises.readFile(result.path, 'utf-8')).toBe('pptx-output')
    expect(state.writeHtmlToPptx).toHaveBeenCalledWith(
      expect.stringContaining('.tmp-'),
      expect.anything()
    )
  })

  it('packages rendered PNG pages into a downloadable ZIP archive', async () => {
    const projectDir = await createTemporaryDirectory('amy-ppt-export-handler-')
    registerExportHandlers(createContext(projectDir) as never)

    const result = (await state.handlers.get('export:png')?.(createEvent(), 'session-1')) as {
      success: boolean
      path: string
      downloadUrl: string
      fileName: string
    }

    expect(result).toMatchObject({
      success: true,
      fileName: 'Demo-images.zip',
      downloadUrl: expect.stringContaining('/api/download/')
    })
    const entries = unzipSync(new Uint8Array(await fs.promises.readFile(result.path)))
    expect(Buffer.from(entries['01-Cover.png'])).toEqual(onePixelPng)
  })

  it('cleans failed video staging output when ffmpeg throws', async () => {
    const projectDir = await createTemporaryDirectory('amy-ppt-export-handler-')
    state.exportHtmlPagesToVideo.mockImplementation(async (options: { outputPath: string }) => {
      await fs.promises.writeFile(options.outputPath, 'partial-video', 'utf-8')
      throw new Error('ffmpeg failed')
    })
    registerExportHandlers(createContext(projectDir) as never)

    await expect(state.handlers.get('export:video')?.(createEvent(), 'session-1')).rejects.toThrow(
      'ffmpeg failed'
    )
    const remainingEntries = await fs.promises.readdir(state.exportsRoot)
    expect(remainingEntries.some((entry) => entry.includes('.tmp-'))).toBe(false)
  })

  it('rejects video export before invoking exporter when ffmpeg is unavailable', async () => {
    const projectDir = await createTemporaryDirectory('amy-ppt-export-handler-')
    state.resolveBundledFfmpegPath.mockResolvedValue(null)
    registerExportHandlers(createContext(projectDir) as never)

    await expect(state.handlers.get('export:video')?.(createEvent(), 'session-1')).rejects.toThrow(
      '视频编码器缺失'
    )
    expect(state.exportHtmlPagesToVideo).not.toHaveBeenCalled()
  })

  it('exports a downloadable session ZIP archive to the Web exports directory', async () => {
    const projectDir = await createTemporaryDirectory('amy-ppt-export-handler-')
    await fs.promises.writeFile(path.join(projectDir, 'index.html'), 'deck', 'utf-8')
    registerExportHandlers(createContext(projectDir) as never)

    const result = (await state.handlers.get('export:sessionZip')?.(createEvent(), 'session-1')) as {
      success: boolean
      path: string
      downloadUrl: string
      fileName: string
    }

    expect(result).toMatchObject({
      success: true,
      fileName: 'Demo-session.zip',
      downloadUrl: expect.stringContaining('/api/download/')
    })
    await expect(fs.promises.lstat(result.path)).resolves.toBeDefined()
  })
})

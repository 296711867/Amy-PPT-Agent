import { describe, expect, it } from 'vitest'
import { PNG } from 'pngjs'
import {
  VIDEO_EXPORT_FRAME_SIZE,
  VIDEO_EXPORT_EVEN_DIMENSIONS_FILTER,
  buildVideoExportFfmpegArgs,
  normalizeCapturedVideoFrameImage,
  normalizeVideoExportCaptureFps,
  normalizeVideoExportFps,
  normalizeVideoExportSecondsPerPage,
  resolveVideoExportFrameLayout
} from '../../../src/main/io/html-video/exporter'

describe('html video exporter', () => {
  it('normalizes captured PNG frames to the export canvas size', () => {
    const src = new PNG({ width: 32, height: 18 })
    src.data.fill(255)
    const srcBuffer = PNG.sync.write(src)

    const resized = normalizeCapturedVideoFrameImage(srcBuffer)
    const parsed = PNG.sync.read(resized)
    expect(parsed.width).toBe(VIDEO_EXPORT_FRAME_SIZE.width)
    expect(parsed.height).toBe(VIDEO_EXPORT_FRAME_SIZE.height)
  })

  it('scales ffmpeg output to even dimensions before libx264 encoding', () => {
    const args = buildVideoExportFfmpegArgs({
      concatPath: '/tmp/video-export/concat.txt',
      outputPath: '/tmp/video-export/out.mp4',
      fps: 30
    })

    const filterIndex = args.indexOf('-vf')
    const codecIndex = args.indexOf('-c:v')

    expect(filterIndex).toBeGreaterThan(-1)
    expect(codecIndex).toBeGreaterThan(filterIndex)
    expect(args[filterIndex + 1]).toBe(VIDEO_EXPORT_EVEN_DIMENSIONS_FILTER)
    expect(VIDEO_EXPORT_EVEN_DIMENSIONS_FILTER).toContain('scale=')
    expect(VIDEO_EXPORT_EVEN_DIMENSIONS_FILTER).toContain('ceil(iw/2)*2')
    expect(VIDEO_EXPORT_EVEN_DIMENSIONS_FILTER).toContain('ceil(ih/2)*2')
    expect(args).toContain('libx264')
    expect(args).toContain('yuv420p')
  })

  it('keeps video timing options within supported bounds', () => {
    expect(normalizeVideoExportFps(120)).toBe(60)
    expect(normalizeVideoExportFps(5)).toBe(12)
    expect(normalizeVideoExportCaptureFps(30, 24)).toBe(24)
    expect(normalizeVideoExportSecondsPerPage(0)).toBe(1)
  })

  it('uses a 2K video frame and centers non-16:9 slide canvases inside it', () => {
    expect(VIDEO_EXPORT_FRAME_SIZE).toEqual({ width: 2560, height: 1440 })

    const portrait = resolveVideoExportFrameLayout({
      frameWidth: 2560,
      frameHeight: 1440,
      slideWidth: 900,
      slideHeight: 1600
    })
    expect(portrait.scale).toBeCloseTo(1440 / 1600)
    expect(portrait.top).toBeCloseTo(0)
    expect(portrait.left).toBeCloseTo((2560 - 900 * (1440 / 1600)) / 2)

    const square = resolveVideoExportFrameLayout({
      frameWidth: 2560,
      frameHeight: 1440,
      slideWidth: 1200,
      slideHeight: 1200
    })
    expect(square.scale).toBeCloseTo(1440 / 1200)
    expect(square.top).toBeCloseTo(0)
    expect(square.left).toBeCloseTo(560)
  })
})

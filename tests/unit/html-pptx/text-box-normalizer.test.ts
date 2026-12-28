import { describe, expect, it } from 'vitest'
import type { HtmlToPptxTextBox } from '@arcsin1/html2pptx'
import {
  applyLeadingWhitespaceOffsets,
  buildCollectLeadingWhitespaceOffsetsScript,
  normalizePptxTextBoxes,
  type LeadingWhitespaceOffset
} from '../../../src/main/io/html-pptx/text-box-normalizer'
import type { PptxExportLayout } from '../../../src/main/io/html-pptx/static-background'

const DEFAULT_LAYOUT: PptxExportLayout = {
  captureWidthPx: 1600,
  captureHeightPx: 900,
  slideWidthIn: 13.3333333333,
  slideHeightIn: 7.5
}

const makeBox = (overrides: Partial<HtmlToPptxTextBox> = {}): HtmlToPptxTextBox => ({
  text: 'Sample',
  x: 1,
  y: 1,
  w: 2,
  h: 0.5,
  fontSize: 18,
  fontFace: 'SmartDriveSans',
  color: 'F8FAFC',
  bold: true,
  italic: false,
  align: 'left',
  wrap: false,
  ...overrides
})

describe('text-box-normalizer (mixed-size inline baseline + leading whitespace)', () => {
  it('removes abnormally inflated fixed lineSpacing from smaller single-line unit spans while preserving main KPI numbers', () => {
    // Exact geometry from Smart Driving P03:
    // 254–508: 33.6pt, h=0.7033in (50.64pt), lineSpacing=42pt (1.25x fontSize, < h*72) -> KEEP
    // TOPS:    17.4pt, h=0.3883in (27.96pt), lineSpacing=42pt (2.41x fontSize, > h*72) -> DROP
    const kpiNumber = makeBox({
      text: '254–508',
      x: 8.45,
      y: 1.5417,
      w: 2.1674,
      h: 0.7033,
      fontSize: 33.6,
      lineSpacing: 42,
      wrap: false
    })
    const kpiUnit = makeBox({
      text: 'TOPS',
      x: 10.3704,
      y: 1.775,
      w: 0.9436,
      h: 0.3883,
      fontSize: 17.4,
      lineSpacing: 42,
      wrap: false
    })

    const result = normalizePptxTextBoxes([kpiNumber, kpiUnit])
    expect(result.normalizedCount).toBe(1)
    expect(result.texts[0].lineSpacing).toBe(42)
    expect(result.texts[1].lineSpacing).toBeUndefined()

    // Idempotent on second pass
    const rerun = normalizePptxTextBoxes(result.texts)
    expect(rerun.normalizedCount).toBe(0)

    // Also handles boxes whose parent box.fontSize inherited the larger 33.6pt paragraph size
    // while the actual rendered run inside box.runs is 17.4pt (exact html2pptx inline-span shape)
    const inheritedParentUnit = makeBox({
      text: 'TOPS',
      x: 10.3704,
      y: 1.775,
      w: 0.9436,
      h: 0.3883,
      fontSize: 33.6,
      lineSpacing: 42,
      wrap: false,
      runs: [{ text: 'TOPS', fontSize: 17.4 }]
    })
    const inheritedRes = normalizePptxTextBoxes([inheritedParentUnit])
    expect(inheritedRes.normalizedCount).toBe(1)
    expect(inheritedRes.texts[0].lineSpacing).toBeUndefined()
  })

  it('never strips lineSpacing from wrapping multi-line paragraphs, rotated boxes, or middle/bottom-aligned boxes', () => {
    const wrappingBox = makeBox({ text: 'Multi line paragraph', wrap: true, fontSize: 14, h: 0.25, lineSpacing: 36 })
    const explicitNewline = makeBox({ text: 'Line 1\nLine 2', wrap: false, fontSize: 14, h: 0.25, lineSpacing: 36 })
    const rotatedBox = makeBox({ text: 'Rotated', wrap: false, fontSize: 14, h: 0.25, lineSpacing: 36, rotate: 90 })
    const middleAligned = makeBox({
      text: 'Middle',
      wrap: false,
      fontSize: 14,
      h: 0.25,
      lineSpacing: 36,
      verticalAlign: 'middle'
    })
    const largeRunBox = makeBox({
      text: 'Rich',
      wrap: false,
      fontSize: 14,
      h: 0.25,
      lineSpacing: 36,
      runs: [{ text: 'Rich', fontSize: 32 }]
    })

    const result = normalizePptxTextBoxes([
      wrappingBox,
      explicitNewline,
      rotatedBox,
      middleAligned,
      largeRunBox
    ])
    expect(result.normalizedCount).toBe(0)
    expect(result.texts.every((b) => b.lineSpacing === 36)).toBe(true)
  })

  it('advances x and tightens w for single-line left-aligned boxes with stripped leading whitespace and stays idempotent', () => {
    const unitBox = makeBox({
      text: 'TOPS',
      x: 10.3704,
      y: 1.775,
      w: 0.9436,
      h: 0.3883,
      fontSize: 17.4,
      align: 'left',
      wrap: false
    })
    const offset: LeadingWhitespaceOffset = {
      rawXIn: 10.3704,
      rawYIn: 1.78,
      rawWIn: 0.85,
      rawHIn: 0.34,
      deltaXIn: 0.135,
      trimmedText: 'TOPS'
    }

    const applied = applyLeadingWhitespaceOffsets([unitBox], [offset], DEFAULT_LAYOUT)
    expect(applied.normalizedCount).toBe(1)
    expect(applied.texts[0].x).toBeCloseTo(10.3704 + 0.135, 5)
    expect(applied.texts[0].w).toBeCloseTo(0.9436 - 0.135, 5)

    // Re-applying the same offsets is a safe no-op because x has already advanced
    const rerun = applyLeadingWhitespaceOffsets(applied.texts, [offset], DEFAULT_LAYOUT)
    expect(rerun.normalizedCount).toBe(0)
    expect(rerun.texts[0].x).toBeCloseTo(applied.texts[0].x, 5)
  })

  it('skips center/right aligned boxes and ambiguous duplicate matches', () => {
    const centered = makeBox({ text: 'TOPS', x: 5, y: 2, w: 1, h: 0.4, align: 'center', wrap: false })
    const dup1 = makeBox({ text: 'TOPS', x: 2, y: 2, w: 1, h: 0.4, align: 'left', wrap: false })
    const dup2 = makeBox({ text: 'TOPS', x: 2.001, y: 2, w: 1, h: 0.4, align: 'left', wrap: false })
    const offsets: LeadingWhitespaceOffset[] = [
      { rawXIn: 5, rawYIn: 2, rawWIn: 1, rawHIn: 0.4, deltaXIn: 0.12, trimmedText: 'TOPS' },
      { rawXIn: 2, rawYIn: 2, rawWIn: 1, rawHIn: 0.4, deltaXIn: 0.12, trimmedText: 'TOPS' }
    ]

    const result = applyLeadingWhitespaceOffsets([centered, dup1, dup2], offsets, DEFAULT_LAYOUT)
    expect(result.normalizedCount).toBe(0)
  })

  it('builds a syntactically valid browser measurement script', () => {
    const script = buildCollectLeadingWhitespaceOffsetsScript(DEFAULT_LAYOUT)
    expect(() => new Function(script)).not.toThrow()
  })
})

import fs from 'fs'
import os from 'os'
import path from 'path'
import { afterEach, describe, expect, it } from 'vitest'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import {
  normalizePptxTableCells,
  normalizeSlideTableXml
} from '../../../src/main/io/html-pptx/table-ooxml-normalizer'

const tempDirs: string[] = []

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()
    if (dir && fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  }
})

describe('table-ooxml-normalizer (ECMA-376 CT_TableCellProperties)', () => {
  it('reorders <a:lnL/R/T/B> before <a:solidFill> inside <a:tcPr> without disturbing nested line fills', () => {
    const brokenSlideXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">
  <p:cSld><p:spTree>
    <p:graphicFrame>
      <a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table">
        <a:tbl>
          <a:tr h="457200">
            <a:tc>
              <a:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:t>Cell 1</a:t></a:r></a:p></a:txBody>
              <a:tcPr anchor="ctr"><a:solidFill><a:srgbClr val="15182B"/></a:solidFill><a:lnL w="12700"><a:solidFill><a:srgbClr val="725C36"/></a:solidFill><a:prstDash val="solid"/></a:lnL><a:lnR w="12700"><a:solidFill><a:srgbClr val="725C36"/></a:solidFill><a:prstDash val="solid"/></a:lnR><a:lnT w="12700"><a:solidFill><a:srgbClr val="725C36"/></a:solidFill><a:prstDash val="solid"/></a:lnT><a:lnB w="25400"><a:solidFill><a:srgbClr val="A7894C"/></a:solidFill><a:prstDash val="solid"/></a:lnB></a:tcPr>
            </a:tc>
          </a:tr>
        </a:tbl>
      </a:graphicData></a:graphic>
    </p:graphicFrame>
  </p:spTree></p:cSld>
</p:sld>`

    const result = normalizeSlideTableXml(brokenSlideXml)
    expect(result.normalizedCells).toBe(1)

    const tcPrMatch = result.xml.match(/<a:tcPr anchor="ctr">([\s\S]*?)<\/a:tcPr>/)
    expect(tcPrMatch).not.toBeNull()
    const inner = tcPrMatch![1]

    const lnLIdx = inner.indexOf('<a:lnL ')
    const lnRIdx = inner.indexOf('<a:lnR ')
    const lnTIdx = inner.indexOf('<a:lnT ')
    const lnBIdx = inner.indexOf('<a:lnB ')
    const cellFillIdx = inner.indexOf('<a:solidFill><a:srgbClr val="15182B"/>')

    expect(lnLIdx).toBeGreaterThanOrEqual(0)
    expect(lnRIdx).toBeGreaterThan(lnLIdx)
    expect(lnTIdx).toBeGreaterThan(lnRIdx)
    expect(lnBIdx).toBeGreaterThan(lnTIdx)
    expect(cellFillIdx).toBeGreaterThan(lnBIdx)

    // Nested <a:solidFill> inside <a:lnB> must remain intact
    expect(inner).toContain('<a:lnB w="25400"><a:solidFill><a:srgbClr val="A7894C"/></a:solidFill><a:prstDash val="solid"/></a:lnB>')

    // Idempotency: second run makes zero changes
    const secondRun = normalizeSlideTableXml(result.xml)
    expect(secondRun.normalizedCells).toBe(0)
    expect(secondRun.xml).toBe(result.xml)
  })

  it('leaves already-valid <a:tcPr>, self-closing <a:tcPr/>, and non-table <a:spPr> untouched', () => {
    const validXml = `<p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">
  <p:sp><p:spPr><a:solidFill><a:srgbClr val="112233"/></a:solidFill><a:ln w="12700"><a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill></a:ln></p:spPr></p:sp>
  <a:tbl><a:tr h="300000">
    <a:tc><a:tcPr/></a:tc>
    <a:tc><a:tcPr anchor="ctr"><a:lnL w="12700"><a:noFill/></a:lnL><a:solidFill><a:srgbClr val="223344"/></a:solidFill></a:tcPr></a:tc>
  </a:tr></a:tbl>
</p:sld>`

    const result = normalizeSlideTableXml(validXml)
    expect(result.normalizedCells).toBe(0)
    expect(result.xml).toBe(validXml)
  })

  it('normalizes slide XML entries inside a PPTX archive while preserving fonts and media byte-for-byte', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'amy-table-norm-'))
    tempDirs.push(dir)
    const pptxPath = path.join(dir, 'deck.pptx')

    const fontBytes = new Uint8Array([0x01, 0x02, 0x50, 0x4c, 0xff, 0x00, 0xaa])
    const mediaBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
    const slide1 = `<p:sld><a:tbl><a:tr h="300000"><a:tc><a:tcPr><a:solidFill><a:srgbClr val="111111"/></a:solidFill><a:lnB w="12700"><a:solidFill><a:srgbClr val="EAC478"/></a:solidFill></a:lnB></a:tcPr></a:tc></a:tr></a:tbl></p:sld>`
    const slide2 = `<p:sld><p:sp><p:txBody><a:p><a:r><a:t>Plain Slide</a:t></a:r></a:p></p:txBody></p:sp></p:sld>`

    fs.writeFileSync(
      pptxPath,
      zipSync({
        'ppt/slides/slide1.xml': strToU8(slide1),
        'ppt/slides/slide2.xml': strToU8(slide2),
        'ppt/fonts/font1.fntdata': fontBytes,
        'ppt/media/image1.png': [mediaBytes, { level: 0 }]
      })
    )

    const summary = normalizePptxTableCells(pptxPath)
    expect(summary).toEqual({ slidesUpdated: 1, normalizedCells: 1 })

    const updated = unzipSync(new Uint8Array(fs.readFileSync(pptxPath)))
    const updatedSlide1 = strFromU8(updated['ppt/slides/slide1.xml'])
    expect(updatedSlide1).toBe(
      `<p:sld><a:tbl><a:tr h="300000"><a:tc><a:tcPr><a:lnB w="12700"><a:solidFill><a:srgbClr val="EAC478"/></a:solidFill></a:lnB><a:solidFill><a:srgbClr val="111111"/></a:solidFill></a:tcPr></a:tc></a:tr></a:tbl></p:sld>`
    )
    expect(strFromU8(updated['ppt/slides/slide2.xml'])).toBe(slide2)
    expect(updated['ppt/fonts/font1.fntdata']).toEqual(fontBytes)
    expect(updated['ppt/media/image1.png']).toEqual(mediaBytes)

    // Running again is a no-op
    const rerun = normalizePptxTableCells(pptxPath)
    expect(rerun).toEqual({ slidesUpdated: 0, normalizedCells: 0 })

    // Non-ZIP file (e.g. stub output in mocked tests) is safely ignored
    const stubPath = path.join(dir, 'stub.pptx')
    fs.writeFileSync(stubPath, 'pptx-output', 'utf-8')
    expect(normalizePptxTableCells(stubPath)).toEqual({ slidesUpdated: 0, normalizedCells: 0 })
    expect(fs.readFileSync(stubPath, 'utf-8')).toBe('pptx-output')
  })
})

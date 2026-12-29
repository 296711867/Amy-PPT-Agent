import fs from 'fs'
import os from 'os'
import path from 'path'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import {
  normalizeMicroDecorations,
  type RawMicroDecoration
} from '../../../src/main/io/html-pptx/micro-decorations-extractor'
import { buildGeometrySpecsFromCollection } from '../../../src/main/io/html-pptx/geometry-extractor'
import {
  normalizePptxGeometries,
  normalizeSlideGeometryXml
} from '../../../src/main/io/html-pptx/shape-image-ooxml-normalizer'
import type { GeometrySpec } from '../../../src/main/io/html-pptx/geometry-types'

const LAYOUT_1600 = {
  captureWidthPx: 1600,
  captureHeightPx: 900,
  slideWidthIn: 13.333333333333334,
  slideHeightIn: 7.5
}

const sampleSlideXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">
  <p:cSld>
    <p:spTree>
      <p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>
      <p:grpSpPr/>
      <p:pic>
        <p:nvPicPr><p:cNvPr id="2" name="Image 2"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr>
        <p:blipFill><a:blip r:embed="rId2"/><a:stretch><a:fillRect/></a:stretch></p:blipFill>
        <p:spPr>
          <a:xfrm><a:off x="693420" y="2537460"/><a:ext cx="2194560" cy="1630680"/></a:xfrm>
          <a:prstGeom prst="rect"><a:avLst/></a:prstGeom>
        </p:spPr>
      </p:pic>
      <p:sp>
        <p:nvSpPr><p:cNvPr id="3" name="Shape 3"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr>
        <p:spPr>
          <a:xfrm><a:off x="784860" y="1463040"/><a:ext cx="2026920" cy="91440"/></a:xfrm>
          <a:prstGeom prst="rect"><a:avLst/></a:prstGeom>
          <a:solidFill><a:srgbClr val="26A1FF"/></a:solidFill>
        </p:spPr>
      </p:sp>
      <p:sp>
        <p:nvSpPr><p:cNvPr id="4" name="TextBox 4"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr>
        <p:spPr>
          <a:xfrm><a:off x="784860" y="1463040"/><a:ext cx="2026920" cy="91440"/></a:xfrm>
          <a:prstGeom prst="rect"><a:avLst/></a:prstGeom>
          <a:noFill/>
        </p:spPr>
        <p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:t>Keep Text Untouched</a:t></a:r></a:p></p:txBody>
      </p:sp>
      <p:graphicFrame>
        <p:nvGraphicFramePr><p:cNvPr id="5" name="Chart 1"/><p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr>
        <p:xfrm><a:off x="693420" y="2537460"/><a:ext cx="2194560" cy="1630680"/></p:xfrm>
      </p:graphicFrame>
    </p:spTree>
  </p:cSld>
</p:sld>`

describe('shape-image-ooxml-normalizer & micro-decorations-extractor', () => {
  it('upgrades <p:pic> to roundRect and <p:sp> accent strip to custGeom while preserving text and chart frames', () => {
    const specs: GeometrySpec[] = [
      {
        sourceId: 'img-geom-1',
        target: 'picture',
        bounds: { x: 693420, y: 2537460, cx: 2194560, cy: 1630680 },
        sourceRect: { x: 91, y: 333, w: 288, h: 214 },
        plan: { kind: 'roundRect', adj: 10280 }
      },
      {
        sourceId: 'micro-dec-1',
        target: 'shape',
        bounds: { x: 784860, y: 1463040, cx: 2026920, cy: 91440 },
        sourceRect: { x: 103, y: 192, w: 266, h: 12 },
        plan: {
          kind: 'custom',
          radii: {
            tl: { rx: 0, ry: 0 },
            tr: { rx: 0, ry: 0 },
            br: { rx: 12, ry: 12 },
            bl: { rx: 12, ry: 12 }
          }
        },
        fillHex: '26A1FF'
      }
    ]

    const first = normalizeSlideGeometryXml(sampleSlideXml, 'page-2', specs)
    expect(first.picturesUpdated).toBe(1)
    expect(first.shapesUpdated).toBe(1)
    expect(first.skipped).toBe(0)
    expect(first.xml).toContain(
      '<a:prstGeom prst="roundRect"><a:avLst><a:gd name="adj" fmla="val 10280"/></a:avLst></a:prstGeom>'
    )
    expect(first.xml).toContain('<a:custGeom>')
    expect(first.xml).toContain('<a:t>Keep Text Untouched</a:t>')
    expect(first.xml).toContain('<p:graphicFrame>')
    expect(first.xml).toContain('<a:blip r:embed="rId2"/>')

    // Second pass must be strictly idempotent (zero changes)
    const second = normalizeSlideGeometryXml(first.xml, 'page-2', specs)
    expect(second.picturesUpdated).toBe(0)
    expect(second.shapesUpdated).toBe(0)
    expect(second.unchanged).toBe(2)
    expect(second.xml).toBe(first.xml)
  })

  it('skips ambiguous overlapping duplicate pictures cleanly without corrupting XML', () => {
    const dupXml = sampleSlideXml.replace(
      '</p:pic>',
      `</p:pic>
      <p:pic>
        <p:nvPicPr><p:cNvPr id="99" name="Image 99"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr>
        <p:blipFill><a:blip r:embed="rId9"/><a:stretch><a:fillRect/></a:stretch></p:blipFill>
        <p:spPr>
          <a:xfrm><a:off x="693420" y="2537460"/><a:ext cx="2194560" cy="1630680"/></a:xfrm>
          <a:prstGeom prst="rect"><a:avLst/></a:prstGeom>
        </p:spPr>
      </p:pic>`
    )

    const res = normalizeSlideGeometryXml(dupXml, 'page-2', [
      {
        sourceId: 'img-geom-1',
        target: 'picture',
        bounds: { x: 693420, y: 2537460, cx: 2194560, cy: 1630680 },
        sourceRect: { x: 91, y: 333, w: 288, h: 214 },
        plan: { kind: 'roundRect', adj: 10280 }
      }
    ])
    expect(res.picturesUpdated).toBe(0)
    expect(res.skipped).toBe(1)
    expect(res.reasons[0]?.reason).toBe('ambiguous-geometry-match')
    expect(res.xml).toBe(dupXml)
  })

  it('round-trips a real PPTX ZIP archive idempotently and preserves ppt/media entries', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'amy-geom-test-'))
    const pptxPath = path.join(tmpDir, 'test.pptx')
    try {
      const mediaBytes = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 0, 1, 2, 3])
      const archive = zipSync({
        'ppt/slides/slide1.xml': strToU8(sampleSlideXml),
        'ppt/media/image1.png': [mediaBytes, { level: 0 }]
      })
      fs.writeFileSync(pptxPath, archive)

      const sidecars = [
        {
          pageId: 'page-1',
          geometries: [
            {
              sourceId: 'img-geom-1',
              target: 'picture' as const,
              bounds: { x: 693420, y: 2537460, cx: 2194560, cy: 1630680 },
              sourceRect: { x: 91, y: 333, w: 288, h: 214 },
              plan: { kind: 'roundRect' as const, adj: 10280 }
            }
          ]
        }
      ]

      const pass1 = normalizePptxGeometries(pptxPath, sidecars)
      expect(pass1.slidesUpdated).toBe(1)
      expect(pass1.picturesUpdated).toBe(1)

      const unzipped = unzipSync(new Uint8Array(fs.readFileSync(pptxPath)))
      expect(Array.from(unzipped['ppt/media/image1.png'])).toEqual(Array.from(mediaBytes))
      expect(strFromU8(unzipped['ppt/slides/slide1.xml'])).toContain('prst="roundRect"')

      const pass2 = normalizePptxGeometries(pptxPath, sidecars)
      expect(pass2.slidesUpdated).toBe(0)
      expect(pass2.unchanged).toBe(1)
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true })
    }
  })

  it('rescues P02 accent strip (266x12), rounded divider (48x5 -> 38100 EMU), and dot (9x9 -> ellipse)', () => {
    const raw: RawMicroDecoration[] = [
      {
        sourceId: 'micro-dec-1',
        rect: { x: 103, y: 192, w: 266, h: 12 },
        order: 15,
        fillHex: '26A1FF',
        transparency: 0,
        rawRadii: { tl: '0px', tr: '0px', br: '12px', bl: '12px' }
      },
      {
        sourceId: 'micro-dec-2',
        rect: { x: 215, y: 632, w: 48, h: 5 },
        order: 22,
        fillHex: '26A1FF',
        transparency: 0,
        rawRadii: { tl: '4px', tr: '4px', br: '4px', bl: '4px' }
      },
      {
        sourceId: 'micro-dec-3',
        rect: { x: 220, y: 754, w: 9, h: 9 },
        order: 28,
        fillHex: 'B5E2FF',
        transparency: 0,
        rawRadii: { tl: '50%', tr: '50%', br: '50%', bl: '50%' }
      }
    ]

    const res = normalizeMicroDecorations(raw, [], LAYOUT_1600)
    expect(res.shapes).toHaveLength(3)
    expect(res.acceptedSourceIds).toEqual(['micro-dec-1', 'micro-dec-2', 'micro-dec-3'])

    // 1. Accent strip -> basic rect in writer + custom GeometrySpec for exact 12px bottom corners
    expect(res.shapes[0].shapeType).toBe('rect')
    expect(Math.round(res.shapes[0].h * 914400)).toBe(91440)
    expect(res.geometries).toHaveLength(1)
    expect(res.geometries[0].plan.kind).toBe('custom')

    // 2. 48x5 divider -> exact 38100 EMU (unclamped below 0.05in!) + roundRect adj=50000
    expect(res.shapes[1].shapeType).toBe('roundRect')
    expect(res.shapes[1].radiusAdj).toBe(50000)
    expect(Math.round(res.shapes[1].h * 914400)).toBe(38100)

    // 3. 9x9 dot -> exact 68580 EMU + ellipse
    expect(res.shapes[2].shapeType).toBe('ellipse')
    expect(Math.round(res.shapes[2].w * 914400)).toBe(68580)
    expect(Math.round(res.shapes[2].h * 914400)).toBe(68580)
  })

  it('rejects shape fill-color conflicts, resolves order-matched images, refuses equidistant ties, and uses layout pt scale for borders', () => {
    // T06: same coordinates but conflicting fillHex must NOT upgrade the wrong shape
    const mismatchRes = normalizeSlideGeometryXml(sampleSlideXml, 'page-2', [
      {
        sourceId: 'micro-wrong-color',
        target: 'shape',
        bounds: { x: 784860, y: 1463040, cx: 2026920, cy: 91440 },
        sourceRect: { x: 103, y: 192, w: 266, h: 12 },
        plan: { kind: 'round2SameRect', adj1: 0, adj2: 50000 },
        fillHex: 'FF0000'
      }
    ])
    expect(mismatchRes.shapesUpdated).toBe(0)
    expect(mismatchRes.skipped).toBe(1)

    // T05: equidistant DOM image candidates without order must be skipped, while matching DOM order resolves uniquely
    const pxToIn = LAYOUT_1600.slideWidthIn / LAYOUT_1600.captureWidthPx
    const equidistantImgs = [
      { dataUri: 'data:image/png;base64,AA', mimeType: 'image/png', x: 100 * pxToIn, y: 100 * pxToIn, w: 200 * pxToIn, h: 150 * pxToIn, order: 10 },
      { dataUri: 'data:image/png;base64,BB', mimeType: 'image/png', x: 102 * pxToIn, y: 100 * pxToIn, w: 200 * pxToIn, h: 150 * pxToIn, order: 20 }
    ]
    const tieSpecs = buildGeometrySpecsFromCollection(
      {
        images: [
          {
            sourceId: 'img-tie',
            rect: { x: 101, y: 100, w: 200, h: 150 },
            rawRadii: { tl: '16px', tr: '16px', br: '16px', bl: '16px' },
            clipAncestors: []
          }
        ],
        shapes: []
      },
      equidistantImgs,
      [],
      LAYOUT_1600
    )
    expect(tieSpecs).toHaveLength(0)

    const orderedSpecs = buildGeometrySpecsFromCollection(
      {
        images: [
          {
            sourceId: 'img-ordered',
            rect: { x: 101, y: 100, w: 200, h: 150 },
            order: 20,
            rawRadii: { tl: '16px', tr: '16px', br: '16px', bl: '16px' },
            clipAncestors: []
          }
        ],
        shapes: []
      },
      equidistantImgs,
      [],
      LAYOUT_1600
    )
    expect(orderedSpecs).toHaveLength(1)
    expect(orderedSpecs[0].order).toBe(20)

    // T08: 1600px canvas border widthPt uses exact layout ratio (1px = 0.6pt, 2px = 1.2pt)
    const bordered = normalizeMicroDecorations(
      [
        {
          sourceId: 'micro-bordered',
          rect: { x: 50, y: 50, w: 12, h: 12 },
          order: 33,
          fillHex: 'FFFFFF',
          transparency: 0,
          borderColor: '26A1FF',
          borderWidthPx: 2,
          borderTransparency: 0,
          borderDash: 'solid',
          rawRadii: { tl: '50%', tr: '50%', br: '50%', bl: '50%' }
        }
      ],
      [],
      LAYOUT_1600
    )
    expect(bordered.shapes[0].border?.widthPt).toBeCloseTo(1.2, 4)
  })
})

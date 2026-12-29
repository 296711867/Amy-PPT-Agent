import { describe, expect, it } from 'vitest'
import {
  buildDrawingMlGeometryXml,
  combineImageWithClipAncestors,
  computePaddingBoxRadii,
  normalizeCssRadii,
  parseAndNormalizeCssRadii,
  planGeometry
} from '../../../src/main/io/html-pptx/rounded-geometry'

describe('rounded-geometry pure math & DrawingML XML generation', () => {
  it('returns rect when all corner radii are zero', () => {
    const radii = parseAndNormalizeCssRadii(288, 214, {
      tl: '0px',
      tr: '0px',
      br: '0px',
      bl: '0px'
    })
    const plan = planGeometry(288, 214, radii)
    expect(plan).toEqual({ kind: 'rect' })
    expect(buildDrawingMlGeometryXml(plan, 288, 214)).toBe(
      '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>'
    )
  })

  it('computes exact roundRect adj for P02 full-bleed 288x214 photo with 22px radius', () => {
    const radii = parseAndNormalizeCssRadii(288, 214, {
      tl: '22px',
      tr: '22px',
      br: '22px',
      bl: '22px'
    })
    const plan = planGeometry(288, 214, radii)
    expect(plan).toEqual({ kind: 'roundRect', adj: 10280 })
    expect(buildDrawingMlGeometryXml(plan, 288, 214)).toBe(
      '<a:prstGeom prst="roundRect"><a:avLst><a:gd name="adj" fmla="val 10280"/></a:avLst></a:prstGeom>'
    )
  })

  it('normalizes overlapping CSS radii per W3C §4.5 (48x5 divider with 4px radius -> 2.5px pill)', () => {
    const radii = parseAndNormalizeCssRadii(48, 5, {
      tl: '4px',
      tr: '4px',
      br: '4px',
      bl: '4px'
    })
    expect(radii.tl.rx).toBeCloseTo(2.5, 4)
    expect(radii.tl.ry).toBeCloseTo(2.5, 4)
    const plan = planGeometry(48, 5, radii)
    expect(plan).toEqual({ kind: 'roundRect', adj: 50000 })
  })

  it('distinguishes true 50% ellipse from capsule pill and detects 9x9 dot as ellipse', () => {
    const wideEllipseRadii = parseAndNormalizeCssRadii(48, 5, {
      tl: '50%',
      tr: '50%',
      br: '50%',
      bl: '50%'
    })
    expect(planGeometry(48, 5, wideEllipseRadii)).toEqual({ kind: 'ellipse' })

    const dotRadii = parseAndNormalizeCssRadii(9, 9, {
      tl: '50%',
      tr: '50%',
      br: '50%',
      bl: '50%'
    })
    expect(planGeometry(9, 9, dotRadii)).toEqual({ kind: 'ellipse' })
    expect(buildDrawingMlGeometryXml({ kind: 'ellipse' }, 9, 9)).toBe(
      '<a:prstGeom prst="ellipse"><a:avLst/></a:prstGeom>'
    )
  })

  it('maps top/bottom symmetric radii <= min(w,h)/2 to round2SameRect (adj1=top, adj2=bottom)', () => {
    const botRadii = parseAndNormalizeCssRadii(266, 12, {
      tl: '0px',
      tr: '0px',
      br: '6px',
      bl: '6px'
    })
    const botPlan = planGeometry(266, 12, botRadii)
    expect(botPlan).toEqual({ kind: 'round2SameRect', adj1: 0, adj2: 50000 })
    expect(buildDrawingMlGeometryXml(botPlan, 266, 12)).toBe(
      '<a:prstGeom prst="round2SameRect"><a:avLst><a:gd name="adj1" fmla="val 0"/><a:gd name="adj2" fmla="val 50000"/></a:avLst></a:prstGeom>'
    )

    const topRadii = parseAndNormalizeCssRadii(320, 180, {
      tl: '24px',
      tr: '24px',
      br: '0px',
      bl: '0px'
    })
    const topPlan = planGeometry(320, 180, topRadii)
    expect(topPlan).toEqual({ kind: 'round2SameRect', adj1: 13333, adj2: 0 })
  })

  it('uses exact DrawingML <a:custGeom> for P02 266x12 bottom-12px accent strip (exceeds min/2=6px)', () => {
    const radii = parseAndNormalizeCssRadii(266, 12, {
      tl: '0px',
      tr: '0px',
      br: '12px',
      bl: '12px'
    })
    // CSS §4.5 preserves full 12px bottom radius because tl.ry + bl.ry = 0 + 12 <= 12
    expect(radii.br.rx).toBeCloseTo(12, 4)
    expect(radii.br.ry).toBeCloseTo(12, 4)

    const plan = planGeometry(266, 12, radii)
    expect(plan.kind).toBe('custom')

    const xml = buildDrawingMlGeometryXml(plan, 266, 12)
    expect(xml).toContain('<a:custGeom>')
    expect(xml).toContain('<a:path w="266000" h="12000">')
    expect(xml).toContain('<a:arcTo wR="12000" hR="12000" stAng="0" swAng="5400000"/>')
    expect(xml).toContain('<a:arcTo wR="12000" hR="12000" stAng="5400000" swAng="5400000"/>')
    // Must not emit degenerate zero-radius arcs for sharp top corners
    expect(xml).not.toContain('wR="0"')
    expect(xml).not.toContain('hR="0"')
    expect(xml).toContain('<a:close/>')
  })

  it('computes inner padding-box radii and combines ancestor overflow clipping accurately', () => {
    const outer = parseAndNormalizeCssRadii(294, 220, {
      tl: '25px',
      tr: '25px',
      br: '25px',
      bl: '25px'
    })
    const inner = computePaddingBoxRadii(outer, { top: 3, right: 3, bottom: 3, left: 3 })
    expect(inner.tl).toEqual({ rx: 22, ry: 22 })

    // Full-bleed 288x214 image with 21px own radius inside 288x214 22px clip box -> 22px wins
    const fullImgRadii = parseAndNormalizeCssRadii(288, 214, {
      tl: '21px',
      tr: '21px',
      br: '21px',
      bl: '21px'
    })
    const fullCombined = combineImageWithClipAncestors(
      { x: 100, y: 200, w: 288, h: 214 },
      fullImgRadii,
      [{ rect: { x: 100, y: 200, w: 288, h: 214 }, radii: inner }]
    )
    expect(fullCombined.tl.rx).toBeCloseTo(22, 4)

    // Inset 288x162 image (26px inset top/bottom) stays clear of 22px corner arc -> keeps own 16px
    const insetImgRadii = parseAndNormalizeCssRadii(288, 162, {
      tl: '16px',
      tr: '16px',
      br: '16px',
      bl: '16px'
    })
    const insetCombined = combineImageWithClipAncestors(
      { x: 100, y: 226, w: 288, h: 162 },
      insetImgRadii,
      [{ rect: { x: 100, y: 200, w: 288, h: 214 }, radii: inner }]
    )
    expect(insetCombined.tl.rx).toBeCloseTo(16, 4)

    // P1-02 regression (T03/T04): single-axis non-aligned offset (gapX=10, gapY=0, ancR=22) or
    // straight-edge overflow (gapX=-8) must NOT produce an inaccurate 12x22 over-chopped ellipse
    const singleAxisOffset = combineImageWithClipAncestors(
      { x: 110, y: 200, w: 278, h: 214 },
      parseAndNormalizeCssRadii(278, 214, { tl: '0px', tr: '0px', br: '0px', bl: '0px' }),
      [{ rect: { x: 100, y: 200, w: 288, h: 214 }, radii: inner }]
    )
    expect(singleAxisOffset.tl).toEqual({ rx: 0, ry: 0 })
    // Right corners ARE aligned (gapRight=0, gapTop=0) so right corners still inherit 22px cleanly
    expect(singleAxisOffset.tr).toEqual({ rx: 22, ry: 22 })

    const overflowParent = combineImageWithClipAncestors(
      { x: 92, y: 200, w: 288, h: 214 },
      parseAndNormalizeCssRadii(288, 214, { tl: '8px', tr: '8px', br: '8px', bl: '8px' }),
      [{ rect: { x: 100, y: 200, w: 288, h: 214 }, radii: inner }]
    )
    expect(overflowParent.tl).toEqual({ rx: 8, ry: 8 })
  })

  it('scales asymmetric elliptical radii proportionally when overlapping', () => {
    const norm = normalizeCssRadii(100, 40, {
      tl: { rx: 80, ry: 30 },
      tr: { rx: 80, ry: 30 },
      br: { rx: 0, ry: 0 },
      bl: { rx: 0, ry: 0 }
    })
    // f = min(1, 100/160, 40/30) = 0.625
    expect(norm.tl.rx).toBeCloseTo(50, 4)
    expect(norm.tl.ry).toBeCloseTo(18.75, 4)
  })
})

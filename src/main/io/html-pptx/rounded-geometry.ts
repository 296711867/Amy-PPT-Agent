import type {
  BorderWidthsPx,
  CornerRadiiPx,
  GeometryPlan,
  RadiusPx,
  RectPx,
  RoundedClipBox
} from './geometry-types'

const ZERO_EPS_PX = 0.25
const EQUAL_EPS_PX = 0.4
const ELLIPSE_EPS_PX = 0.65
const EDGE_ALIGN_EPS_PX = 2.0
const CUST_GEOM_SCALE = 1000

const clamp = (value: number, min: number, max: number): number =>
  Math.max(min, Math.min(max, value))

const nearlyEqual = (a: number, b: number, eps = EQUAL_EPS_PX): boolean => Math.abs(a - b) <= eps

export const ZERO_CORNER_RADII: CornerRadiiPx = {
  tl: { rx: 0, ry: 0 },
  tr: { rx: 0, ry: 0 },
  br: { rx: 0, ry: 0 },
  bl: { rx: 0, ry: 0 }
}

const parseLengthToken = (token: string, refPx: number): number => {
  const trimmed = token.trim().toLowerCase()
  if (!trimmed || trimmed === '0' || trimmed === '0px') return 0
  if (trimmed.endsWith('%')) {
    const pct = Number.parseFloat(trimmed.slice(0, -1))
    return Number.isFinite(pct) && pct > 0 ? (pct / 100) * refPx : 0
  }
  const num = Number.parseFloat(trimmed)
  return Number.isFinite(num) && num > 0 ? num : 0
}

/**
 * Parse a computed CSS corner radius property (e.g. "21px", "50%", "20px 10px")
 * into horizontal (rx) and vertical (ry) radii in CSS pixels.
 */
export function parseCornerRadiusPx(raw: string | null | undefined, widthPx: number, heightPx: number): RadiusPx {
  const value = String(raw || '').trim()
  if (!value || value === '0px' || value === '0') {
    return { rx: 0, ry: 0 }
  }
  const parts = value.split(/\s+/).filter(Boolean)
  if (parts.length === 0) return { rx: 0, ry: 0 }
  const rx = parseLengthToken(parts[0], widthPx)
  const ry = parts.length >= 2 ? parseLengthToken(parts[1], heightPx) : parseLengthToken(parts[0], heightPx)
  return { rx, ry }
}

/**
 * Parse all four computed CSS border-*-radius strings and apply W3C CSS Backgrounds §4.5
 * corner overlap scaling so adjacent corners never exceed the element's width or height.
 */
export function parseAndNormalizeCssRadii(
  widthPx: number,
  heightPx: number,
  raw: {
    tl?: string | null
    tr?: string | null
    br?: string | null
    bl?: string | null
  }
): CornerRadiiPx {
  if (widthPx <= 0 || heightPx <= 0) return ZERO_CORNER_RADII
  return normalizeCssRadii(widthPx, heightPx, {
    tl: parseCornerRadiusPx(raw.tl, widthPx, heightPx),
    tr: parseCornerRadiusPx(raw.tr, widthPx, heightPx),
    br: parseCornerRadiusPx(raw.br, widthPx, heightPx),
    bl: parseCornerRadiusPx(raw.bl, widthPx, heightPx)
  })
}

/**
 * W3C CSS Backgrounds & Borders Level 3 §4.5 corner overlap normalization.
 * Scales all radii proportionally by f <= 1 when any side's adjacent radii sum exceeds that side.
 */
export function normalizeCssRadii(widthPx: number, heightPx: number, radii: CornerRadiiPx): CornerRadiiPx {
  if (widthPx <= 0 || heightPx <= 0) return ZERO_CORNER_RADII
  const ratio = (size: number, sum: number): number => (sum > 0 ? size / sum : Infinity)
  const f = Math.min(
    1,
    ratio(widthPx, radii.tl.rx + radii.tr.rx),
    ratio(widthPx, radii.bl.rx + radii.br.rx),
    ratio(heightPx, radii.tl.ry + radii.bl.ry),
    ratio(heightPx, radii.tr.ry + radii.br.ry)
  )
  const scale = (r: RadiusPx): RadiusPx => ({
    rx: Math.max(0, r.rx * f),
    ry: Math.max(0, r.ry * f)
  })
  return {
    tl: scale(radii.tl),
    tr: scale(radii.tr),
    br: scale(radii.br),
    bl: scale(radii.bl)
  }
}

/**
 * Compute inner padding-edge corner radii for an overflow-clipping ancestor per CSS Backgrounds §5.3:
 * innerRadius = max(0, outerRadius - borderWidth).
 */
export function computePaddingBoxRadii(
  outerRadii: CornerRadiiPx,
  borders: BorderWidthsPx
): CornerRadiiPx {
  const bTop = Math.max(0, borders.top || 0)
  const bRight = Math.max(0, borders.right || 0)
  const bBottom = Math.max(0, borders.bottom || 0)
  const bLeft = Math.max(0, borders.left || 0)
  const sub = (rx: number, bx: number, ry: number, by: number): RadiusPx => {
    const nrx = Math.max(0, rx - bx)
    const nry = Math.max(0, ry - by)
    // CSS spec: if either inner axis hits 0, the inner corner becomes sharp (0, 0)
    if (nrx <= 0 || nry <= 0) return { rx: 0, ry: 0 }
    return { rx: nrx, ry: nry }
  }
  return {
    tl: sub(outerRadii.tl.rx, bLeft, outerRadii.tl.ry, bTop),
    tr: sub(outerRadii.tr.rx, bRight, outerRadii.tr.ry, bTop),
    br: sub(outerRadii.br.rx, bRight, outerRadii.br.ry, bBottom),
    bl: sub(outerRadii.bl.rx, bLeft, outerRadii.bl.ry, bBottom)
  }
}

export function hasAnyCornerRadius(radii: CornerRadiiPx): boolean {
  return (
    radii.tl.rx > ZERO_EPS_PX ||
    radii.tl.ry > ZERO_EPS_PX ||
    radii.tr.rx > ZERO_EPS_PX ||
    radii.tr.ry > ZERO_EPS_PX ||
    radii.br.rx > ZERO_EPS_PX ||
    radii.br.ry > ZERO_EPS_PX ||
    radii.bl.rx > ZERO_EPS_PX ||
    radii.bl.ry > ZERO_EPS_PX
  )
}

/**
 * Combine an image's own normalized corner radii with any overflow-clipping rounded ancestors.
 *
 * For each corner:
 * - If the image corner lies safely inside the ancestor's non-curved interior (inset >= ancestor radius),
 *   the ancestor does not clip that corner.
 * - If the image corner touches or closely aligns with the ancestor clip box (within EDGE_ALIGN_EPS_PX),
 *   the stricter (larger) radius governs the visible corner.
 * - If the image is partially inset into a curved corner zone, compute the reduced effective radius
 *   so slightly inset images never get over-rounded.
 */
export function combineImageWithClipAncestors(
  imgRect: RectPx,
  imgRadii: CornerRadiiPx,
  clipAncestors: readonly RoundedClipBox[]
): CornerRadiiPx {
  let tl: RadiusPx = { ...imgRadii.tl }
  let tr: RadiusPx = { ...imgRadii.tr }
  let br: RadiusPx = { ...imgRadii.br }
  let bl: RadiusPx = { ...imgRadii.bl }

  const imgRight = imgRect.x + imgRect.w
  const imgBottom = imgRect.y + imgRect.h

  const applyCorner = (
    cur: RadiusPx,
    anc: RadiusPx,
    gapX: number,
    gapY: number
  ): RadiusPx => {
    if (anc.rx <= ZERO_EPS_PX || anc.ry <= ZERO_EPS_PX) return cur
    // If image corner is safely past the ancestor's rounded corner arc on either axis, no clip occurs.
    if (gapX >= anc.rx - ZERO_EPS_PX || gapY >= anc.ry - ZERO_EPS_PX) {
      return cur
    }
    // Check if the corner vertex itself lies inside the ancestor's corner ellipse:
    // ellipse center is at (anc.rx, anc.ry) relative to the ancestor's corner.
    if (gapX > EDGE_ALIGN_EPS_PX && gapY > EDGE_ALIGN_EPS_PX) {
      const dx = (anc.rx - gapX) / anc.rx
      const dy = (anc.ry - gapY) / anc.ry
      if (dx * dx + dy * dy <= 1) {
        return cur
      }
    }
    // Only merge ancestor corner radius when both edges align closely with the ancestor clip corner.
    // Non-aligned single-axis offsets or straight-edge overflows form non-concentric arc intersections
    // that cannot be accurately represented by a single scalar corner radius (avoid over-chopping).
    if (
      Math.abs(gapX) <= EDGE_ALIGN_EPS_PX &&
      Math.abs(gapY) <= EDGE_ALIGN_EPS_PX
    ) {
      return {
        rx: Math.max(cur.rx, anc.rx),
        ry: Math.max(cur.ry, anc.ry)
      }
    }
    return cur
  }

  for (const clip of clipAncestors) {
    if (!hasAnyCornerRadius(clip.radii)) continue
    const clipRight = clip.rect.x + clip.rect.w
    const clipBottom = clip.rect.y + clip.rect.h

    tl = applyCorner(tl, clip.radii.tl, imgRect.x - clip.rect.x, imgRect.y - clip.rect.y)
    tr = applyCorner(tr, clip.radii.tr, clipRight - imgRight, imgRect.y - clip.rect.y)
    br = applyCorner(br, clip.radii.br, clipRight - imgRight, clipBottom - imgBottom)
    bl = applyCorner(bl, clip.radii.bl, imgRect.x - clip.rect.x, clipBottom - imgBottom)
  }

  return normalizeCssRadii(imgRect.w, imgRect.h, { tl, tr, br, bl })
}

/**
 * Choose the optimal native DrawingML geometry plan for a rectangle of size (widthPx, heightPx)
 * with CSS-normalized corner radii.
 *
 * Priority:
 * 1. rect — all corners <= 0.25px
 * 2. ellipse — all 4 corners equal (w/2, h/2) (circles and true CSS 50% ellipses)
 * 3. roundRect — all 4 corners equal circular radius <= min(w, h) / 2
 * 4. round2SameRect — top pair equal circular AND bottom pair equal circular, both <= min(w, h) / 2
 *    (ECMA-376 preset: adj1 = top corners, adj2 = bottom corners, range 0..50000)
 * 5. custom (<a:custGeom>) — single-side radius > min(w, h) / 2 (e.g. 266x12 border-radius: 0 0 12px 12px),
 *    4 distinct corners, left/right-only rounding, or elliptical corner radii
 */
export function planGeometry(
  widthPx: number,
  heightPx: number,
  rawRadii: CornerRadiiPx,
  scaleX = 1,
  scaleY = 1
): GeometryPlan {
  if (widthPx <= 0 || heightPx <= 0) return { kind: 'rect' }
  const normalized = normalizeCssRadii(widthPx, heightPx, rawRadii)
  if (!hasAnyCornerRadius(normalized)) {
    return { kind: 'rect' }
  }

  // Convert into physical aspect space (accounts for non-square pixel-to-EMU scales if any)
  const physW = widthPx * scaleX
  const physH = heightPx * scaleY
  const physRadii: CornerRadiiPx = {
    tl: { rx: normalized.tl.rx * scaleX, ry: normalized.tl.ry * scaleY },
    tr: { rx: normalized.tr.rx * scaleX, ry: normalized.tr.ry * scaleY },
    br: { rx: normalized.br.rx * scaleX, ry: normalized.br.ry * scaleY },
    bl: { rx: normalized.bl.rx * scaleX, ry: normalized.bl.ry * scaleY }
  }
  const corners = [physRadii.tl, physRadii.tr, physRadii.br, physRadii.bl]
  const epsX = ELLIPSE_EPS_PX * scaleX
  const epsY = ELLIPSE_EPS_PX * scaleY
  const eqEps = EQUAL_EPS_PX * Math.max(scaleX, scaleY)

  // 2. True ellipse / circle (border-radius: 50% on circle or ellipse)
  const isTrueEllipse = corners.every(
    (c) => nearlyEqual(c.rx, physW / 2, epsX) && nearlyEqual(c.ry, physH / 2, epsY)
  )
  if (isTrueEllipse) {
    return { kind: 'ellipse' }
  }

  const ss = Math.min(physW, physH)
  const isCircular = (c: RadiusPx): boolean => nearlyEqual(c.rx, c.ry, eqEps)
  const allCircular = corners.every(isCircular)

  // 3. Uniform circular roundRect
  if (allCircular) {
    const rVals = corners.map((c) => (c.rx + c.ry) / 2)
    const r0 = rVals[0]
    const allUniform = rVals.every((v) => nearlyEqual(v, r0, eqEps))
    if (allUniform && r0 <= ss / 2 + eqEps) {
      const adj = clamp(Math.round((100000 * r0) / ss), 0, 50000)
      return { kind: 'roundRect', adj }
    }

    // 4. Top-pair / Bottom-pair symmetric circular -> round2SameRect (adj1=top, adj2=bottom)
    const topMatch = nearlyEqual(rVals[0], rVals[1], eqEps)
    const botMatch = nearlyEqual(rVals[2], rVals[3], eqEps)
    if (topMatch && botMatch) {
      const topR = (rVals[0] + rVals[1]) / 2
      const botR = (rVals[2] + rVals[3]) / 2
      if (topR <= ss / 2 + eqEps && botR <= ss / 2 + eqEps) {
        const adj1 = clamp(Math.round((100000 * topR) / ss), 0, 50000)
        const adj2 = clamp(Math.round((100000 * botR) / ss), 0, 50000)
        return { kind: 'round2SameRect', adj1, adj2 }
      }
    }
  }

  // 5. Exact DrawingML <a:custGeom> quarter-ellipse path
  return { kind: 'custom', radii: normalized }
}

/**
 * Generate ECMA-376 DrawingML geometry XML (<a:prstGeom> or <a:custGeom>) for a GeometryPlan.
 * All <a:arcTo> segments omit degenerate zero-radius arcs and strictly follow clockwise DrawingML angles
 * in 1/60000th-degree units: TR=16200000, BR=0, BL=5400000, TL=10800000, sweep=5400000 (+90 deg).
 */
export function buildDrawingMlGeometryXml(
  plan: GeometryPlan,
  widthPx: number,
  heightPx: number
): string {
  switch (plan.kind) {
    case 'rect':
      return '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>'
    case 'ellipse':
      return '<a:prstGeom prst="ellipse"><a:avLst/></a:prstGeom>'
    case 'roundRect':
      return `<a:prstGeom prst="roundRect"><a:avLst><a:gd name="adj" fmla="val ${clamp(Math.round(plan.adj), 0, 50000)}"/></a:avLst></a:prstGeom>`
    case 'round2SameRect':
      return `<a:prstGeom prst="round2SameRect"><a:avLst><a:gd name="adj1" fmla="val ${clamp(Math.round(plan.adj1), 0, 50000)}"/><a:gd name="adj2" fmla="val ${clamp(Math.round(plan.adj2), 0, 50000)}"/></a:avLst></a:prstGeom>`
    case 'custom':
      return buildCustomRoundedRectXml(widthPx, heightPx, plan.radii)
  }
}

function buildCustomRoundedRectXml(
  widthPx: number,
  heightPx: number,
  rawRadii: CornerRadiiPx
): string {
  const norm = normalizeCssRadii(widthPx, heightPx, rawRadii)
  const w = Math.max(1, Math.round(widthPx * CUST_GEOM_SCALE))
  const h = Math.max(1, Math.round(heightPx * CUST_GEOM_SCALE))

  const clampCorner = (r: RadiusPx): { rx: number; ry: number } => {
    const rx = Math.max(0, Math.round(r.rx * CUST_GEOM_SCALE))
    const ry = Math.max(0, Math.round(r.ry * CUST_GEOM_SCALE))
    if (rx <= 0 || ry <= 0) return { rx: 0, ry: 0 }
    return { rx: Math.min(rx, w), ry: Math.min(ry, h) }
  }

  const tl = clampCorner(norm.tl)
  const tr = clampCorner(norm.tr)
  const br = clampCorner(norm.br)
  const bl = clampCorner(norm.bl)

  const cmds: string[] = []
  // Start at top-left after TL horizontal radius
  cmds.push(`<a:moveTo><a:pt x="${tl.rx}" y="0"/></a:moveTo>`)
  // Top edge -> top-right arc start
  cmds.push(`<a:lnTo><a:pt x="${w - tr.rx}" y="0"/></a:lnTo>`)
  // Top-right corner (270 deg -> 360 deg: stAng=16200000, swAng=5400000)
  if (tr.rx > 0 && tr.ry > 0) {
    cmds.push(`<a:arcTo wR="${tr.rx}" hR="${tr.ry}" stAng="16200000" swAng="5400000"/>`)
  }
  // Right edge -> bottom-right arc start
  if (tr.ry < h - br.ry) {
    cmds.push(`<a:lnTo><a:pt x="${w}" y="${h - br.ry}"/></a:lnTo>`)
  }
  // Bottom-right corner (0 deg -> 90 deg: stAng=0, swAng=5400000)
  if (br.rx > 0 && br.ry > 0) {
    cmds.push(`<a:arcTo wR="${br.rx}" hR="${br.ry}" stAng="0" swAng="5400000"/>`)
  }
  // Bottom edge -> bottom-left arc start
  if (w - br.rx > bl.rx) {
    cmds.push(`<a:lnTo><a:pt x="${bl.rx}" y="${h}"/></a:lnTo>`)
  }
  // Bottom-left corner (90 deg -> 180 deg: stAng=5400000, swAng=5400000)
  if (bl.rx > 0 && bl.ry > 0) {
    cmds.push(`<a:arcTo wR="${bl.rx}" hR="${bl.ry}" stAng="5400000" swAng="5400000"/>`)
  }
  // Left edge -> top-left arc start
  if (h - bl.ry > tl.ry) {
    cmds.push(`<a:lnTo><a:pt x="0" y="${tl.ry}"/></a:lnTo>`)
  }
  // Top-left corner (180 deg -> 270 deg: stAng=10800000, swAng=5400000)
  if (tl.rx > 0 && tl.ry > 0) {
    cmds.push(`<a:arcTo wR="${tl.rx}" hR="${tl.ry}" stAng="10800000" swAng="5400000"/>`)
  }
  cmds.push('<a:close/>')

  return `<a:custGeom><a:avLst/><a:gdLst/><a:ahLst/><a:cxnLst/><a:rect l="l" t="t" r="r" b="b"/><a:pathLst><a:path w="${w}" h="${h}">${cmds.join('')}</a:path></a:pathLst></a:custGeom>`
}

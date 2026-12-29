import type { HtmlToPptxImage, HtmlToPptxShape } from '@arcsin1/html2pptx'
import type { PptxExportLayout } from './static-background'
import type { BorderWidthsPx, GeometrySpec, RectPx, RoundedClipBox } from './geometry-types'
import {
  combineImageWithClipAncestors,
  computePaddingBoxRadii,
  parseAndNormalizeCssRadii,
  planGeometry
} from './rounded-geometry'

const EMU_PER_IN = 914400

export interface RawClipAncestor {
  rect: RectPx
  borders: BorderWidthsPx
  rawRadii: {
    tl: string
    tr: string
    br: string
    bl: string
  }
}

export interface RawExtractedImageGeometry {
  sourceId: string
  rect: RectPx
  order?: number
  rawRadii: {
    tl: string
    tr: string
    br: string
    bl: string
  }
  clipAncestors: RawClipAncestor[]
}

export interface RawExtractedShapeGeometry {
  sourceId: string
  rect: RectPx
  order?: number
  fillHex?: string
  rawRadii: {
    tl: string
    tr: string
    br: string
    bl: string
  }
}

export interface RawGeometryCollection {
  images: RawExtractedImageGeometry[]
  shapes: RawExtractedShapeGeometry[]
}

/**
 * Browser script to measure CSS border-radius and overflow-clipping ancestors for every
 * extracted <img> element and any extracted shape with asymmetric corner radii.
 *
 * Strictly skips <canvas> (Chart.js), <svg>, formulas, rotated/masked elements, and invisible items.
 */
export function buildCollectGeometryScript(layout: PptxExportLayout): string {
  const captureW = Math.max(1, Math.round(layout.captureWidthPx))
  const captureH = Math.max(1, Math.round(layout.captureHeightPx))

  return `(() => {
    const root =
      document.querySelector('.ppt-page-root[data-ppt-guard-root="1"]') ||
      document.querySelector('.ppt-page-root') ||
      document.querySelector('[data-ppt-page], [data-page], .ppt-page, .slide, .page') ||
      document.body;
    const rootRect = root.getBoundingClientRect();
    const pageW = rootRect.width || ${captureW};
    const pageH = rootRect.height || ${captureH};

    const parseHex = (raw) => {
      const s = String(raw || '').trim();
      if (!s || s === 'transparent') return undefined;
      if (s.startsWith('#')) {
        const hex = s.slice(1).toUpperCase();
        const full = hex.length === 3 ? hex.split('').map((c) => c + c).join('') : hex.slice(0, 6);
        return /^[0-9A-F]{6}$/.test(full) ? full : undefined;
      }
      const m = s.match(/rgba?\\(\\s*(\\d+(?:\\.\\d+)?)(?:\\s*,\\s*|\\s+)(\\d+(?:\\.\\d+)?)(?:\\s*,\\s*|\\s+)(\\d+(?:\\.\\d+)?)(?:\\s*(?:,|\\/)\\s*(\\d+(?:\\.\\d+)?%?))?/i);
      if (!m) return undefined;
      const alpha = m[4] === undefined ? 1 : String(m[4]).endsWith('%') ? parseFloat(m[4]) / 100 : parseFloat(m[4]);
      if (!Number.isFinite(alpha) || alpha <= 0.04) return undefined;
      return [m[1], m[2], m[3]]
        .map((v) => Math.max(0, Math.min(255, Math.round(Number(v) || 0))).toString(16).padStart(2, '0'))
        .join('')
        .toUpperCase();
    };

    const readRadii = (cs) => ({
      tl: cs.borderTopLeftRadius || '0px',
      tr: cs.borderTopRightRadius || '0px',
      br: cs.borderBottomRightRadius || '0px',
      bl: cs.borderBottomLeftRadius || '0px'
    });

    const hasAnyRadiusStr = (r) =>
      parseFloat(r.tl || '0') > 0.25 ||
      parseFloat(r.tr || '0') > 0.25 ||
      parseFloat(r.br || '0') > 0.25 ||
      parseFloat(r.bl || '0') > 0.25;

    const isIdentityTransform = (raw) => {
      const t = String(raw || '').trim();
      return !t || t === 'none' || t === 'matrix(1, 0, 0, 1, 0, 0)' || t === 'matrix3d(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1)';
    };

    const domOrder = new WeakMap();
    Array.from(root.querySelectorAll('*')).forEach((node, idx) => domOrder.set(node, idx + 1));

    const images = [];
    let imgIdx = 0;
    for (const img of Array.from(root.querySelectorAll('img[data-pptx-extracted-image]'))) {
      if (!img.complete || img.naturalWidth === 0 || img.naturalHeight === 0) continue;
      const cs = window.getComputedStyle(img);
      if (cs.display === 'none' || cs.visibility === 'hidden') continue;
      if (!isIdentityTransform(cs.transform)) continue;
      if (cs.clipPath && cs.clipPath !== 'none') continue;
      const maskImg = cs.maskImage || cs.webkitMaskImage || 'none';
      if (maskImg && maskImg !== 'none') continue;

      const r = img.getBoundingClientRect();
      if (r.width < 4 || r.height < 4) continue;
      const rect = {
        x: r.left - rootRect.left,
        y: r.top - rootRect.top,
        w: r.width,
        h: r.height
      };
      if (rect.x + rect.w <= 0 || rect.y + rect.h <= 0 || rect.x >= pageW || rect.y >= pageH) continue;

      const rawRadii = readRadii(cs);
      const clipAncestors = [];
      let blockedAncestor = false;
      let anc = img.parentElement;
      while (anc && anc !== root.parentElement && anc.nodeType === 1) {
        const acs = window.getComputedStyle(anc);
        if (!isIdentityTransform(acs.transform) || (acs.clipPath && acs.clipPath !== 'none')) {
          blockedAncestor = true;
          break;
        }
        const ancMask = acs.maskImage || acs.webkitMaskImage || 'none';
        if (ancMask && ancMask !== 'none') {
          blockedAncestor = true;
          break;
        }
        const ovx = String(acs.overflowX || 'visible');
        const ovy = String(acs.overflowY || 'visible');
        const clipsBoth =
          (ovx === 'hidden' || ovx === 'clip' || ovx === 'scroll' || ovx === 'auto') &&
          (ovy === 'hidden' || ovy === 'clip' || ovy === 'scroll' || ovy === 'auto');
        if (clipsBoth) {
          const ancRadii = readRadii(acs);
          if (hasAnyRadiusStr(ancRadii)) {
            const ar = anc.getBoundingClientRect();
            const bTop = parseFloat(acs.borderTopWidth || '0') || 0;
            const bRight = parseFloat(acs.borderRightWidth || '0') || 0;
            const bBottom = parseFloat(acs.borderBottomWidth || '0') || 0;
            const bLeft = parseFloat(acs.borderLeftWidth || '0') || 0;
            clipAncestors.push({
              rect: {
                x: ar.left - rootRect.left + bLeft,
                y: ar.top - rootRect.top + bTop,
                w: Math.max(0, ar.width - bLeft - bRight),
                h: Math.max(0, ar.height - bTop - bBottom)
              },
              borders: { top: bTop, right: bRight, bottom: bBottom, left: bLeft },
              rawRadii: ancRadii
            });
          }
        }
        anc = anc.parentElement;
      }
      if (blockedAncestor) continue;

      if (!hasAnyRadiusStr(rawRadii) && clipAncestors.length === 0) continue;
      imgIdx += 1;
      images.push({
        sourceId: 'img-geom-' + imgIdx,
        rect,
        order: domOrder.get(img) || 0,
        rawRadii,
        clipAncestors
      });
    }

    // Also inspect upstream-extracted shapes for asymmetric corner radii (e.g. 20px 20px 0 0)
    const shapes = [];
    let shpIdx = 0;
    for (const el of Array.from(root.querySelectorAll('[data-pptx-extracted-shape]:not([data-pptx-micro-decoration])'))) {
      const cs = window.getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden') continue;
      if (!isIdentityTransform(cs.transform)) continue;
      const rawRadii = readRadii(cs);
      if (!hasAnyRadiusStr(rawRadii)) continue;
      // Only collect shapes with non-uniform corner radii (uniform roundRect/ellipse is already handled upstream)
      if (rawRadii.tl === rawRadii.tr && rawRadii.tr === rawRadii.br && rawRadii.br === rawRadii.bl && !rawRadii.tl.includes(' ')) {
        continue;
      }
      const r = el.getBoundingClientRect();
      if (r.width < 4 || r.height < 4) continue;
      shpIdx += 1;
      shapes.push({
        sourceId: 'shp-geom-' + shpIdx,
        rect: {
          x: r.left - rootRect.left,
          y: r.top - rootRect.top,
          w: r.width,
          h: r.height
        },
        order: domOrder.get(el) || 0,
        fillHex: parseHex(cs.backgroundColor),
        rawRadii
      });
    }

    return { images, shapes };
  })()`
}

/**
 * Reconcile browser-measured image/shape corner geometries against the retained slide.images
 * and slide.shapes arrays so target EMU coordinates match the exact writer output (±2 EMU)
 * and static background images already filtered out of slide.images are cleanly skipped.
 */
export function buildGeometrySpecsFromCollection(
  collection: RawGeometryCollection,
  slideImages: readonly HtmlToPptxImage[],
  slideShapes: readonly HtmlToPptxShape[],
  layout: PptxExportLayout
): GeometrySpec[] {
  const specs: GeometrySpec[] = []
  const pxToInX = layout.slideWidthIn / layout.captureWidthPx
  const pxToInY = layout.slideHeightIn / layout.captureHeightPx
  const tolInX = 3.5 * pxToInX
  const tolInY = 3.5 * pxToInY

  const pickUniqueCandidate = <T extends { x: number; y: number; w: number; h: number; order?: number; fill?: string }>(
    list: readonly T[],
    used: Set<number>,
    xIn: number,
    yIn: number,
    wIn: number,
    hIn: number,
    domOrder?: number,
    fillHex?: string
  ): number => {
    const matches: Array<{ idx: number; dist: number; orderExact: boolean }> = []
    for (let i = 0; i < list.length; i += 1) {
      if (used.has(i)) continue
      const cand = list[i]
      const dx = Math.abs(cand.x - xIn)
      const dy = Math.abs(cand.y - yIn)
      const dw = Math.abs(cand.w - wIn)
      const dh = Math.abs(cand.h - hIn)
      if (dx > tolInX || dy > tolInY || dw > tolInX || dh > tolInY) continue
      if (fillHex && cand.fill && cand.fill.toUpperCase() !== fillHex.toUpperCase()) continue
      matches.push({
        idx: i,
        dist: dx + dy + dw + dh,
        orderExact: Boolean(domOrder && domOrder > 0 && cand.order === domOrder)
      })
    }
    if (matches.length === 0) return -1
    const exactOrderMatches = matches.filter((m) => m.orderExact)
    if (exactOrderMatches.length === 1) return exactOrderMatches[0].idx
    const pool = exactOrderMatches.length > 0 ? exactOrderMatches : matches
    pool.sort((a, b) => a.dist - b.dist)
    // Reject equidistant ties instead of greedily picking index 0
    if (pool.length > 1 && Math.abs(pool[1].dist - pool[0].dist) <= 1e-6) {
      return -1
    }
    return pool[0].idx
  }

  const usedImageIdx = new Set<number>()
  for (const rawImg of collection.images || []) {
    const xIn = rawImg.rect.x * pxToInX
    const yIn = rawImg.rect.y * pxToInY
    const wIn = rawImg.rect.w * pxToInX
    const hIn = rawImg.rect.h * pxToInY

    const bestIdx = pickUniqueCandidate(
      slideImages,
      usedImageIdx,
      xIn,
      yIn,
      wIn,
      hIn,
      rawImg.order
    )
    if (bestIdx === -1) continue
    usedImageIdx.add(bestIdx)
    const matched = slideImages[bestIdx]

    const imgRadii = parseAndNormalizeCssRadii(rawImg.rect.w, rawImg.rect.h, rawImg.rawRadii)
    const clipBoxes: RoundedClipBox[] = (rawImg.clipAncestors || []).map((anc) => {
      const outerW = anc.rect.w + (anc.borders.left || 0) + (anc.borders.right || 0)
      const outerH = anc.rect.h + (anc.borders.top || 0) + (anc.borders.bottom || 0)
      const outerRadii = parseAndNormalizeCssRadii(outerW, outerH, anc.rawRadii)
      const innerRadii = computePaddingBoxRadii(outerRadii, anc.borders)
      return {
        rect: anc.rect,
        radii: innerRadii
      }
    })

    const effectiveRadii = combineImageWithClipAncestors(rawImg.rect, imgRadii, clipBoxes)
    const plan = planGeometry(rawImg.rect.w, rawImg.rect.h, effectiveRadii, pxToInX, pxToInY)
    if (plan.kind === 'rect') continue

    specs.push({
      sourceId: rawImg.sourceId,
      target: 'picture',
      bounds: {
        x: Math.round(matched.x * EMU_PER_IN),
        y: Math.round(matched.y * EMU_PER_IN),
        cx: Math.round(matched.w * EMU_PER_IN),
        cy: Math.round(matched.h * EMU_PER_IN)
      },
      sourceRect: rawImg.rect,
      order: matched.order,
      plan
    })
  }

  const usedShapeIdx = new Set<number>()
  for (const rawShp of collection.shapes || []) {
    const xIn = rawShp.rect.x * pxToInX
    const yIn = rawShp.rect.y * pxToInY
    const wIn = rawShp.rect.w * pxToInX
    const hIn = rawShp.rect.h * pxToInY

    const bestIdx = pickUniqueCandidate(
      slideShapes,
      usedShapeIdx,
      xIn,
      yIn,
      wIn,
      hIn,
      rawShp.order,
      rawShp.fillHex
    )
    if (bestIdx === -1) continue
    const matched = slideShapes[bestIdx]
    const normRadii = parseAndNormalizeCssRadii(rawShp.rect.w, rawShp.rect.h, rawShp.rawRadii)
    const plan = planGeometry(rawShp.rect.w, rawShp.rect.h, normRadii, pxToInX, pxToInY)
    if (plan.kind !== 'round2SameRect' && plan.kind !== 'custom') continue

    usedShapeIdx.add(bestIdx)
    specs.push({
      sourceId: rawShp.sourceId,
      target: 'shape',
      bounds: {
        x: Math.round(matched.x * EMU_PER_IN),
        y: Math.round(matched.y * EMU_PER_IN),
        cx: Math.round(matched.w * EMU_PER_IN),
        cy: Math.round(matched.h * EMU_PER_IN)
      },
      sourceRect: rawShp.rect,
      order: matched.order,
      plan,
      fillHex: matched.fill || rawShp.fillHex
    })
  }

  return specs
}

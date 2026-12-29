import type { HtmlToPptxShape } from '@arcsin1/html2pptx'
import type { PptxExportLayout } from './static-background'
import { isPptxStaticBackgroundShape } from './static-background'
import type { GeometrySpec, RectPx } from './geometry-types'
import { parseAndNormalizeCssRadii, planGeometry } from './rounded-geometry'

const EMU_PER_IN = 914400

export interface RawMicroDecoration {
  sourceId: string
  rect: RectPx
  order: number
  fillHex: string
  transparency: number
  borderColor?: string
  borderWidthPx?: number
  borderTransparency?: number
  borderDash?: 'solid' | 'dash'
  rawRadii: {
    tl: string
    tr: string
    br: string
    bl: string
  }
}

export interface MicroDecorationExtractionResult {
  shapes: HtmlToPptxShape[]
  geometries: GeometrySpec[]
  acceptedSourceIds: string[]
}

/**
 * Browser script to detect pure geometric CSS micro-decorations (accent strips, rounded thin dividers,
 * bullet dots, small color chips — including those inside aria-hidden containers) that upstream
 * @arcsin1/html2pptx skipped because of area/size/radius/aria-hidden cutoffs, and which would
 * otherwise be buried beneath an extracted opaque parent card in PowerPoint.
 *
 * Runs AFTER upstream extraction and RESET_SCALE_FOR_PPTX_CAPTURE_SCRIPT, and BEFORE
 * HIDE_FOR_PPTX_BACKGROUND_SCRIPT. Does not mutate visibility until Node confirms accepted IDs.
 */
export function buildExtractMicroDecorationsScript(layout: PptxExportLayout): string {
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

    const parseRgba = (raw) => {
      const s = String(raw || '').trim();
      if (!s || s === 'transparent') return null;
      if (s.startsWith('#')) {
        const hex = s.slice(1).toUpperCase();
        const full = hex.length === 3 ? hex.split('').map((c) => c + c).join('') : hex.slice(0, 6);
        return /^[0-9A-F]{6}$/.test(full) ? { hex: full, alpha: 1 } : null;
      }
      const m = s.match(/rgba?\\(\\s*(\\d+(?:\\.\\d+)?)(?:\\s*,\\s*|\\s+)(\\d+(?:\\.\\d+)?)(?:\\s*,\\s*|\\s+)(\\d+(?:\\.\\d+)?)(?:\\s*(?:,|\\/)\\s*(\\d+(?:\\.\\d+)?%?))?/i);
      if (!m) return null;
      const alpha = m[4] === undefined ? 1 : String(m[4]).endsWith('%') ? parseFloat(m[4]) / 100 : parseFloat(m[4]);
      if (!Number.isFinite(alpha) || alpha <= 0.04) return null;
      const hex = [m[1], m[2], m[3]]
        .map((v) => Math.max(0, Math.min(255, Math.round(Number(v) || 0))).toString(16).padStart(2, '0'))
        .join('')
        .toUpperCase();
      return { hex, alpha: Math.max(0, Math.min(1, alpha)) };
    };

    const isIdentityTransform = (raw) => {
      const t = String(raw || '').trim();
      return !t || t === 'none' || t === 'matrix(1, 0, 0, 1, 0, 0)' || t === 'matrix3d(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1)';
    };

    const domOrder = new WeakMap();
    const allNodes = Array.from(root.querySelectorAll('*'));
    allNodes.forEach((node, idx) => domOrder.set(node, idx + 1));

    const results = [];
    let counter = 0;
    const excludedAncestors = 'svg, canvas, table, video, iframe, math, .katex, .katex-mathml, [data-pptx-formula-block], script, style, noscript, [data-pptx-raster-fallback="1"]';

    for (const el of allNodes) {
      const tag = el.tagName ? el.tagName.toLowerCase() : '';
      if (tag !== 'div' && tag !== 'span' && tag !== 'i' && tag !== 'b' && tag !== 'hr') continue;
      if (el.getAttribute('data-pptx-decoration') === 'ignore') continue;
      if (
        el.hasAttribute('data-pptx-extracted-shape') ||
        el.hasAttribute('data-pptx-extracted-image') ||
        el.hasAttribute('data-pptx-extracted-text')
      ) continue;
      if (el.closest(excludedAncestors)) continue;
      if (el.childElementCount > 0) continue;
      if ((el.textContent || '').trim().length > 0) continue;

      const style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden') continue;

      // Check cumulative opacity, hidden ancestors, ancestor overflow clipping & unsupported transforms/masks/filters
      const r = el.getBoundingClientRect();
      const w = r.width;
      const h = r.height;
      if (w < 1.5 || h < 1.5) continue;
      const x = r.left - rootRect.left;
      const y = r.top - rootRect.top;
      if (x + w <= 0 || y + h <= 0 || x >= pageW || y >= pageH) continue;

      let cur = el;
      let cumOpacity = 1;
      let blocked = false;
      while (cur && cur !== root.parentElement && cur.nodeType === 1) {
        const cs = cur === el ? style : window.getComputedStyle(cur);
        if (cs.display === 'none' || cs.visibility === 'hidden') { blocked = true; break; }
        cumOpacity *= Number(cs.opacity || '1');
        if (cumOpacity < 0.15) { blocked = true; break; }
        if (!isIdentityTransform(cs.transform)) { blocked = true; break; }
        if (cs.clipPath && cs.clipPath !== 'none') { blocked = true; break; }
        const maskImg = cs.maskImage || cs.webkitMaskImage || 'none';
        if (maskImg && maskImg !== 'none') { blocked = true; break; }
        if (cs.filter && cs.filter !== 'none') { blocked = true; break; }
        if (cur === el) {
          if (cs.boxShadow && cs.boxShadow !== 'none') { blocked = true; break; }
          const bgImg = String(cs.backgroundImage || 'none').trim().toLowerCase();
          if (bgImg && bgImg !== 'none') { blocked = true; break; }
        } else {
          const ovx = String(cs.overflowX || 'visible');
          const ovy = String(cs.overflowY || 'visible');
          const clipsX = ovx === 'hidden' || ovx === 'clip' || ovx === 'scroll' || ovx === 'auto';
          const clipsY = ovy === 'hidden' || ovy === 'clip' || ovy === 'scroll' || ovy === 'auto';
          if (clipsX || clipsY) {
            const ar = cur.getBoundingClientRect();
            const bL = parseFloat(cs.borderLeftWidth || '0') || 0;
            const bR = parseFloat(cs.borderRightWidth || '0') || 0;
            const bT = parseFloat(cs.borderTopWidth || '0') || 0;
            const bB = parseFloat(cs.borderBottomWidth || '0') || 0;
            const clipL = ar.left + bL;
            const clipR = ar.right - bR;
            const clipT = ar.top + bT;
            const clipB = ar.bottom - bB;
            if (
              (clipsX && (r.left < clipL - 1 || r.right > clipR + 1)) ||
              (clipsY && (r.top < clipT - 1 || r.bottom > clipB + 1))
            ) {
              blocked = true;
              break;
            }
          }
        }
        cur = cur.parentElement;
      }
      if (blocked) continue;

      // Skip if ::before / ::after pseudo-elements generate visible paint (including content:"")
      const hasVisiblePseudo = (pseudo) => {
        const ps = window.getComputedStyle(el, pseudo);
        const content = String(ps.content || 'none').trim();
        if (!content || content === 'none' || content === 'normal') return false;
        if (content !== '""' && content !== "''") return true;
        const pw = parseFloat(ps.width || '0') || 0;
        const ph = parseFloat(ps.height || '0') || 0;
        const pbg = parseRgba(ps.backgroundColor);
        const pb = (parseFloat(ps.borderTopWidth || '0') || 0) + (parseFloat(ps.borderLeftWidth || '0') || 0);
        return Boolean((pw > 0 || ph > 0) && (pbg || pb > 0 || (ps.backgroundImage && ps.backgroundImage !== 'none')));
      };
      if (hasVisiblePseudo('::before') || hasVisiblePseudo('::after')) {
        continue;
      }

      const fill = parseRgba(style.backgroundColor);
      if (!fill) continue;
      const effectiveAlpha = fill.alpha * cumOpacity;
      if (effectiveAlpha < 0.15) continue;

      // Check uniform border if any
      const bTop = parseFloat(style.borderTopWidth || '0') || 0;
      const bRight = parseFloat(style.borderRightWidth || '0') || 0;
      const bBottom = parseFloat(style.borderBottomWidth || '0') || 0;
      const bLeft = parseFloat(style.borderLeftWidth || '0') || 0;
      const hasAnyBorder = bTop > 0 || bRight > 0 || bBottom > 0 || bLeft > 0;
      let borderInfo = null;
      if (hasAnyBorder) {
        const uniformWidth = Math.abs(bTop - bRight) < 0.2 && Math.abs(bTop - bBottom) < 0.2 && Math.abs(bTop - bLeft) < 0.2;
        const uniformStyle = style.borderTopStyle === style.borderRightStyle &&
          style.borderTopStyle === style.borderBottomStyle &&
          style.borderTopStyle === style.borderLeftStyle &&
          style.borderTopStyle !== 'none';
        const uniformColor = style.borderTopColor === style.borderRightColor &&
          style.borderTopColor === style.borderBottomColor &&
          style.borderTopColor === style.borderLeftColor;
        if (!uniformWidth || !uniformStyle || !uniformColor) continue;
        const bc = parseRgba(style.borderTopColor);
        if (bc) {
          borderInfo = {
            color: bc.hex,
            widthPx: bTop,
            transparency: Math.round((1 - bc.alpha * cumOpacity) * 100),
            dash: style.borderTopStyle === 'dashed' || style.borderTopStyle === 'dotted' ? 'dash' : 'solid'
          };
        }
      }

      const explicitNative = el.getAttribute('data-pptx-decoration') === 'native';
      const minSide = Math.min(w, h);
      const maxSide = Math.max(w, h);
      const area = w * h;
      const ratio = maxSide / Math.max(0.1, minSide);
      const insideExtractedCard = Boolean(el.parentElement && el.parentElement.closest('[data-pptx-extracted-shape]'));
      const hasRadius = [
        style.borderTopLeftRadius,
        style.borderTopRightRadius,
        style.borderBottomRightRadius,
        style.borderBottomLeftRadius
      ].some((v) => parseFloat(v || '0') > 0.25);

      const isThinBar = minSide >= 1.5 && minSide <= 20 && ratio >= 2 && maxSide <= pageW * 0.6;
      const isDotOrChip = minSide >= 3 && maxSide <= 32 && ratio <= 2 && (hasRadius || insideExtractedCard);
      const isSmallDecorBlock = area <= 7200 && minSide >= 3 && maxSide <= 280 && (hasRadius || insideExtractedCard);

      if (!explicitNative && !isThinBar && !isDotOrChip && !isSmallDecorBlock) continue;

      counter += 1;
      const sourceId = 'micro-dec-' + counter;
      el.setAttribute('data-pptx-micro-cand', sourceId);
      results.push({
        sourceId,
        rect: { x, y, w, h },
        order: domOrder.get(el) || 0,
        fillHex: fill.hex,
        transparency: Math.max(0, Math.min(100, Math.round((1 - effectiveAlpha) * 100))),
        borderColor: borderInfo ? borderInfo.color : undefined,
        borderWidthPx: borderInfo ? borderInfo.widthPx : undefined,
        borderTransparency: borderInfo ? borderInfo.transparency : undefined,
        borderDash: borderInfo ? borderInfo.dash : undefined,
        rawRadii: {
          tl: style.borderTopLeftRadius || '0px',
          tr: style.borderTopRightRadius || '0px',
          br: style.borderBottomRightRadius || '0px',
          bl: style.borderBottomLeftRadius || '0px'
        }
      });
    }
    return results;
  })()`
}

/**
 * Two-phase confirmation script: marks ONLY Node-accepted micro-decorations so
 * HIDE_FOR_PPTX_BACKGROUND_SCRIPT hides them cleanly (via visibility: hidden) without
 * disturbing flex/grid layout or erasing rejected candidates.
 */
export function buildMarkMicroDecorationsScript(acceptedSourceIds: readonly string[]): string {
  const idList = JSON.stringify(acceptedSourceIds)
  return `(() => {
    const accepted = new Set(${idList});
    document.querySelectorAll('[data-pptx-micro-cand]').forEach((el) => {
      const id = el.getAttribute('data-pptx-micro-cand') || '';
      el.removeAttribute('data-pptx-micro-cand');
      if (accepted.has(id)) {
        el.setAttribute('data-pptx-extracted-shape', '1');
        el.setAttribute('data-pptx-micro-decoration', '1');
      }
    });
    return accepted.size;
  })()`
}

/**
 * Convert validated raw micro-decorations into native HtmlToPptxShape items (preserving sub-0.05in
 * pixel heights like 5px dividers by bypassing upstream normalization clamping) plus GeometrySpec
 * entries for any asymmetric/custom rounded shapes (like P02's 266x12 bottom-rounded accent strip).
 */
export function normalizeMicroDecorations(
  rawItems: readonly RawMicroDecoration[],
  existingShapes: readonly HtmlToPptxShape[],
  layout: PptxExportLayout
): MicroDecorationExtractionResult {
  const shapes: HtmlToPptxShape[] = []
  const geometries: GeometrySpec[] = []
  const acceptedSourceIds: string[] = []

  const pxToInX = layout.slideWidthIn / layout.captureWidthPx
  const pxToInY = layout.slideHeightIn / layout.captureHeightPx
  const tolInX = 2.5 * pxToInX
  const tolInY = 2.5 * pxToInY

  for (const item of rawItems) {
    if (!item || !item.rect || item.rect.w <= 0 || item.rect.h <= 0 || !item.fillHex) continue
    const xIn = item.rect.x * pxToInX
    const yIn = item.rect.y * pxToInY
    const wIn = item.rect.w * pxToInX
    const hIn = item.rect.h * pxToInY

    // Never rescue full-canvas/edge-anchored backgrounds
    if (isPptxStaticBackgroundShape({ x: xIn, y: yIn, w: wIn, h: hIn }, layout)) continue

    // Deduplicate against upstream extracted shapes with same bounds & fill
    const duplicate = existingShapes.some(
      (s) =>
        Math.abs(s.x - xIn) <= tolInX &&
        Math.abs(s.y - yIn) <= tolInY &&
        Math.abs(s.w - wIn) <= tolInX &&
        Math.abs(s.h - hIn) <= tolInY &&
        String(s.fill || '').toUpperCase() === item.fillHex.toUpperCase()
    )
    if (duplicate) continue

    const normRadii = parseAndNormalizeCssRadii(item.rect.w, item.rect.h, item.rawRadii)
    const plan = planGeometry(item.rect.w, item.rect.h, normRadii, pxToInX, pxToInY)

    let shapeType: HtmlToPptxShape['shapeType'] = 'rect'
    let radius = 0
    let radiusAdj = 0

    if (plan.kind === 'ellipse') {
      shapeType = 'ellipse'
    } else if (plan.kind === 'roundRect') {
      shapeType = 'roundRect'
      radius = (normRadii.tl.rx + normRadii.tl.ry) / 2
      radiusAdj = plan.adj
    }

    const shape: HtmlToPptxShape = {
      x: xIn,
      y: yIn,
      w: wIn,
      h: hIn,
      fill: item.fillHex,
      transparency: item.transparency,
      shapeType,
      radius: radius > 0 ? radius : undefined,
      radiusAdj: radiusAdj > 0 ? radiusAdj : undefined,
      border:
        item.borderColor && item.borderWidthPx && item.borderWidthPx > 0
          ? {
              color: item.borderColor,
              widthPt: Math.max(0.25, Math.min(20, item.borderWidthPx * pxToInX * 72)),
              transparency: item.borderTransparency ?? 0,
              dash: item.borderDash === 'dash' ? 'dash' : 'solid'
            }
          : undefined,
      order: item.order > 0 ? item.order : undefined
    }

    shapes.push(shape)
    acceptedSourceIds.push(item.sourceId)

    // Asymmetric or custom rounded shapes (e.g. round2SameRect or custGeom for 266x12 bottom-12px strip)
    // are written as basic 'rect' by upstream writer and upgraded cleanly by shape-image-ooxml-normalizer.
    if (plan.kind === 'round2SameRect' || plan.kind === 'custom') {
      geometries.push({
        sourceId: item.sourceId,
        target: 'shape',
        bounds: {
          x: Math.round(xIn * EMU_PER_IN),
          y: Math.round(yIn * EMU_PER_IN),
          cx: Math.round(wIn * EMU_PER_IN),
          cy: Math.round(hIn * EMU_PER_IN)
        },
        sourceRect: item.rect,
        order: item.order,
        plan,
        fillHex: item.fillHex
      })
    }
  }

  return { shapes, geometries, acceptedSourceIds }
}

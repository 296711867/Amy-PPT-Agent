import fs from 'fs'
import os from 'os'
import path from 'path'
import pLimit from 'p-limit'
import log from '@server/logger'
import {
  navigatePageToSlideFile,
  withRenderPage
} from '@server/renderer/chromium'
import { resolveCanvasFontFloors } from '@shared/layout-rules'
import type { SlideSizePreset } from '@shared/slide-size'
import type { QualityViolation } from './page-quality-validator'

type RenderedRect = {
  x: number
  y: number
  width: number
  height: number
}

export type RenderedTextSnapshot = {
  id: string
  groupId: string
  text: string
  rect: RenderedRect
  clipped: boolean
  effectiveFontSize?: number
  isHeading?: boolean
}

export type RenderedPageSnapshot = {
  scale: number
  canvas: RenderedRect
  texts: RenderedTextSnapshot[]
  brokenImages?: string[]
  outsideBoxes?: Array<{ tag: string; text: string; rect: RenderedRect }>
  occludedSvgTexts?: Array<{ text: string; occluderTag: string }>
  fitOverflow?: string
  metrics?: RenderedPageMetrics
}

export type RenderedTextStyleMetric = {
  text: string
  rect: RenderedRect
  fontFamily: string
  fontSize: number
  color: string
  lineCount: number
}

export type RenderedPageMetrics = {
  title?: RenderedTextStyleMetric
  bodyFontFamily?: string
  textBounds?: RenderedRect
  textCharacters: number
  elementCount: number
  visualCount: number
  cardCount: number
  backgroundColor: string
  dominantColors: string[]
  layoutSignature: string
}

export type RenderedPageValidationResult = {
  available: boolean
  violations: QualityViolation[]
  unavailableReason?: string
}

const SCALE_FLOOR = 0.92
const EDGE_TOLERANCE_PX = 2
const OVERLAP_MIN_RATIO = 0.2
const OVERLAP_MIN_AXIS_PX = 3
// 环境抖动（高负载、冷启动、GPU 初始化）会让整套页面全部超时。策略：
// 1) 校验窗口跨页复用，超时后只 stop 当前加载、不销毁窗口，避免每页付完整冷启动；
// 2) loadURL 单独限界，卡住的加载主动 stop 并用同一个暖窗口重试一次；
// 3) 最终仍超时按"基础设施不可用"上报，由 deck 门禁降级为非阻断（见 deck-render-gate）。
const VALIDATION_TIMEOUT_MS = 25_000
const PAGE_LOAD_TIMEOUT_MS = 15_000
const VALIDATION_TIMEOUT_ATTEMPTS = 2
const MASTER_STYLE_TIMEOUT_MS = 5_000
const RENDER_TIMEOUT_COOLDOWN_MS = 60 * 60_000
let renderTimeoutCooldownUntil = 0
let renderTimeoutCooldownReason = ''
const intersection = (a: RenderedRect, b: RenderedRect): RenderedRect => {
  const x = Math.max(a.x, b.x)
  const y = Math.max(a.y, b.y)
  const right = Math.min(a.x + a.width, b.x + b.width)
  const bottom = Math.min(a.y + a.height, b.y + b.height)
  return {
    x,
    y,
    width: Math.max(0, right - x),
    height: Math.max(0, bottom - y)
  }
}

const outsideCanvas = (rect: RenderedRect, canvas: RenderedRect): boolean =>
  rect.x < canvas.x - EDGE_TOLERANCE_PX ||
  rect.y < canvas.y - EDGE_TOLERANCE_PX ||
  rect.x + rect.width > canvas.x + canvas.width + EDGE_TOLERANCE_PX ||
  rect.y + rect.height > canvas.y + canvas.height + EDGE_TOLERANCE_PX

const summarizeText = (text: string): string => {
  const normalized = text.replace(/\s+/g, ' ').trim()
  return normalized.length > 34 ? `${normalized.slice(0, 34)}...` : normalized
}

/** Pure classification kept separate from Electron so thresholds can be regression-tested. */
export function classifyRenderedPageSnapshot(snapshot: RenderedPageSnapshot): QualityViolation[] {
  const violations: QualityViolation[] = []

  if (Number.isFinite(snapshot.scale) && snapshot.scale < SCALE_FLOOR) {
    violations.push({
      code: 'render-scale-too-small',
      severity: 'error',
      detail: `页面内容必须整体缩放到 ${(snapshot.scale * 100).toFixed(1)}% 才能放入画布，低于 ${Math.round(SCALE_FLOOR * 100)}% 下限`,
      fix: '精简文字、减少并列模块或重新分配版面空间；不要依赖整体缩小来塞入内容'
    })
  }

  const outside = snapshot.texts.filter((entry) => outsideCanvas(entry.rect, snapshot.canvas))
  if (outside.length > 0) {
    violations.push({
      code: 'render-text-outside-canvas',
      severity: 'error',
      detail: `${outside.length} 处文字越出 PPT 画布：${outside
        .slice(0, 4)
        .map((entry) => `“${summarizeText(entry.text)}”`)
        .join('、')}`,
      fix: '把越界文字移回安全区；检查 absolute 定位、固定宽高、负 margin 和过长不换行文字'
    })
  }

  const clipped = snapshot.texts.filter((entry) => entry.clipped)
  if (clipped.length > 0) {
    violations.push({
      code: 'render-text-clipped',
      severity: 'error',
      detail: `${clipped.length} 处文字被 overflow 容器裁切：${clipped
        .slice(0, 4)
        .map((entry) => `“${summarizeText(entry.text)}”`)
        .join('、')}`,
      fix: '增加文本容器高度或宽度、允许合理换行并精简文案；不要用 overflow:hidden 掩盖溢出文字'
    })
  }

  const overlapPairs: Array<[RenderedTextSnapshot, RenderedTextSnapshot]> = []
  const visibleTexts = snapshot.texts.filter(
    (entry) => entry.rect.width >= OVERLAP_MIN_AXIS_PX && entry.rect.height >= OVERLAP_MIN_AXIS_PX
  )
  for (let i = 0; i < visibleTexts.length && overlapPairs.length < 6; i += 1) {
    const left = visibleTexts[i]
    for (let j = i + 1; j < visibleTexts.length && overlapPairs.length < 6; j += 1) {
      const right = visibleTexts[j]
      if (left.groupId === right.groupId) continue
      const overlap = intersection(left.rect, right.rect)
      if (overlap.width < OVERLAP_MIN_AXIS_PX || overlap.height < OVERLAP_MIN_AXIS_PX) continue
      const overlapArea = overlap.width * overlap.height
      const smallerArea = Math.min(
        left.rect.width * left.rect.height,
        right.rect.width * right.rect.height
      )
      if (smallerArea <= 0 || overlapArea / smallerArea < OVERLAP_MIN_RATIO) continue
      overlapPairs.push([left, right])
    }
  }
  if (overlapPairs.length > 0) {
    violations.push({
      code: 'render-text-overlap',
      severity: 'error',
      detail: `检测到 ${overlapPairs.length} 组明显文字重叠：${overlapPairs
        .slice(0, 3)
        .map(([left, right]) => `“${summarizeText(left.text)}” / “${summarizeText(right.text)}”`)
        .join('；')}`,
      fix: '重新分配文本框位置和尺寸，统一间距；必要时精简文案，禁止用遮挡或裁切隐藏内容'
    })
  }

  const { bodyFloorPx } = resolveCanvasFontFloors(
    snapshot.canvas.height > 0 ? snapshot.canvas.height : 900,
    true
  )
  const effectiveBodyFloor = bodyFloorPx - 1
  const subFloorTexts = snapshot.texts.filter(
    (entry) =>
      typeof entry.effectiveFontSize === 'number' &&
      Number.isFinite(entry.effectiveFontSize) &&
      entry.effectiveFontSize > 0 &&
      entry.effectiveFontSize < effectiveBodyFloor
  )
  if (subFloorTexts.length > 0) {
    violations.push({
      code: 'render-font-below-floor',
      severity: 'error',
      detail: `渲染后仍有 ${subFloorTexts.length} 处文字实际字号低于 ${bodyFloorPx}px 下限（最小 ${Math.min(...subFloorTexts.map((t) => t.effectiveFontSize || 99)).toFixed(1)}px）：${subFloorTexts
        .slice(0, 3)
        .map((entry) => `“${summarizeText(entry.text)}”`)
        .join('、')}`,
      fix: '提高字号并精简文案，不要通过缩小字号、CSS transform 缩放或辅助小字塞入文字'
    })
  }

  // Borrowed from ppt-master Visual Review Rubric H8: catch broken/empty rendered images mechanically
  const brokenImages = Array.isArray(snapshot.brokenImages) ? snapshot.brokenImages : []
  if (brokenImages.length > 0) {
    violations.push({
      code: 'render-image-broken',
      severity: 'error',
      detail: `页面存在 ${brokenImages.length} 张图片加载失败或尺寸为 0：${brokenImages.slice(0, 3).join('、')}`,
      fix: '检查图片相对路径是否存在于 ./images/，若无可用图片请替换为规范的 data-role="image-placeholder" 或内置矢量 SVG'
    })
  }

  // Catch card/panel box edges pushed past the slide canvas (e.g. w-full + ml-[13%]) even when inner text stays inside
  const outsideBoxes = Array.isArray(snapshot.outsideBoxes) ? snapshot.outsideBoxes : []
  if (outsideBoxes.length > 0) {
    violations.push({
      code: 'render-box-outside-canvas',
      severity: 'error',
      detail: `${outsideBoxes.length} 个卡片或内容容器边框越出画布边界：${outsideBoxes
        .slice(0, 3)
        .map((entry) => `“${summarizeText(entry.text || entry.tag)}”`)
        .join('、')}`,
      fix: '禁止对 w-full 容器再叠加 ml-* 左偏移，改用 w-[calc(100%-...)]、max-w-full 或 flex/grid 分配空间，确保卡片四边完整落在安全区内'
    })
  }

  // Catch opaque SVG shapes painted on top of earlier SVG <text> nodes in painter's order
  const occludedSvgTexts = Array.isArray(snapshot.occludedSvgTexts) ? snapshot.occludedSvgTexts : []
  if (occludedSvgTexts.length > 0) {
    violations.push({
      code: 'render-svg-text-occluded',
      severity: 'error',
      detail: `SVG 图示内有 ${occludedSvgTexts.length} 处文字被后绘制的不透明图形遮挡：${occludedSvgTexts
        .slice(0, 3)
        .map((entry) => `“${summarizeText(entry.text)}”`)
        .join('、')}`,
      fix: '检查 SVG 节点坐标与绘制顺序，确保不同层/侧栏 <rect> 的 x/y/width/height 互不重叠，背景形状先画、文字最后画'
    })
  }

  return violations
}

const COLLECT_RENDERED_PAGE_SNAPSHOT_SCRIPT = `
(async () => {
  if (document.fonts && document.fonts.ready) {
    await Promise.race([
      document.fonts.ready,
      new Promise((resolve) => setTimeout(resolve, 2000))
    ]);
  }
  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));

  const root = document.querySelector('.ppt-page-root[data-ppt-guard-root="1"]');
  if (!root) throw new Error('render-root-missing');
  const scope = root.querySelector(':scope > .ppt-page-fit-scope');
  const rootRect = root.getBoundingClientRect();
  const transform = scope ? getComputedStyle(scope).transform : 'none';
  let scale = 1;
  if (transform && transform !== 'none') {
    const matrix = new DOMMatrixReadOnly(transform);
    scale = Math.hypot(matrix.a, matrix.b);
  }

  const rectOf = (rect) => ({
    x: Number(rect.x.toFixed(2)),
    y: Number(rect.y.toFixed(2)),
    width: Number(rect.width.toFixed(2)),
    height: Number(rect.height.toFixed(2))
  });
  const clipsRange = (rangeRect, parent) => {
    let current = parent;
    while (current && current !== root.parentElement) {
      const style = getComputedStyle(current);
      const clipsX = /(hidden|clip|auto|scroll)/.test(style.overflowX);
      const clipsY = /(hidden|clip|auto|scroll)/.test(style.overflowY);
      if (clipsX || clipsY) {
        const bounds = current.getBoundingClientRect();
        if (
          (clipsX &&
            (rangeRect.left < bounds.left - 2 || rangeRect.right > bounds.right + 2)) ||
          (clipsY &&
            (rangeRect.top < bounds.top - 2 || rangeRect.bottom > bounds.bottom + 2))
        ) {
          return true;
        }
      }
      current = current.parentElement;
    }
    return false;
  };

  const texts = [];
  const layoutTextRects = [];
  let textCharacters = 0;
  const bodyFontWeights = new Map();
  const colorWeights = new Map();
  const groups = new WeakMap();
  let groupCursor = 0;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let node = walker.nextNode();
  let textCursor = 0;
  while (node && texts.length < 240) {
    const parent = node.parentElement;
    const text = String(node.textContent || '').replace(/\\s+/g, ' ').trim();
    if (text && parent && !parent.closest('script,style,svg,canvas,.katex')) {
      const style = getComputedStyle(parent);
      if (
        style.display !== 'none' &&
        style.visibility !== 'hidden' &&
        Number(style.opacity || 1) > 0.02
      ) {
        textCharacters += text.replace(/\\s+/g, '').length;
        if (!groups.has(parent)) groups.set(parent, 'g' + groupCursor++);
        const range = document.createRange();
        range.selectNodeContents(node);
        const rawFontSize = Number.parseFloat(style.fontSize || '0');
        const effectiveFontSize = Number.isFinite(rawFontSize) ? Number((rawFontSize * scale).toFixed(2)) : undefined;
        const isHeadingNode = Boolean(parent.closest('[data-role="title"],[data-block-id="title"],h1,h2,h3,h4,h5,h6'));
        Array.from(range.getClientRects()).forEach((rect, rectIndex) => {
          if (rect.width < 1 || rect.height < 1 || texts.length >= 240) return;
          texts.push({
            id: 't' + textCursor + ':' + rectIndex,
            groupId: groups.get(parent),
            text,
            rect: rectOf(rect),
            clipped: clipsRange(rect, parent),
            effectiveFontSize,
            isHeading: isHeadingNode
          });
        });
        const weight = Math.max(1, text.replace(/\\s+/g, '').length);
        const isTitle = isHeadingNode;
        layoutTextRects.push(...Array.from(range.getClientRects()).map(rectOf));
        if (!isTitle) {
          bodyFontWeights.set(style.fontFamily, (bodyFontWeights.get(style.fontFamily) || 0) + weight);
        }
        colorWeights.set(style.color, (colorWeights.get(style.color) || 0) + weight);
        range.detach();
        textCursor += 1;
      }
    }
    node = walker.nextNode();
  }

  const titleElement = root.querySelector('[data-role="title"],[data-block-id="title"],h1,h2,h3,h4,h5,h6');
  let title;
  if (titleElement && titleElement.textContent && titleElement.textContent.trim()) {
    const rect = titleElement.getBoundingClientRect();
    const style = getComputedStyle(titleElement);
    const range = document.createRange();
    range.selectNodeContents(titleElement);
    title = {
      text: titleElement.textContent.replace(/\\s+/g, ' ').trim(),
      rect: rectOf(rect),
      fontFamily: style.fontFamily,
      fontSize: Number.parseFloat(style.fontSize || '0'),
      color: style.color,
      lineCount: Math.max(1, new Set(Array.from(range.getClientRects()).filter((item) => item.width > 1 && item.height > 1).map((item) => Math.round(item.top / 3))).size)
    };
    range.detach();
  }

  const visibleElements = Array.from(root.querySelectorAll('*')).filter((element) => {
    const rect = element.getBoundingClientRect();
    const style = getComputedStyle(element);
    return rect.width > 1 && rect.height > 1 && style.display !== 'none' && style.visibility !== 'hidden' && Number(style.opacity || 1) > 0.02;
  });
  visibleElements.forEach((element) => {
    const style = getComputedStyle(element);
    const rect = element.getBoundingClientRect();
    if (style.backgroundColor && !/rgba?\\(0, 0, 0, 0\\)|transparent/.test(style.backgroundColor)) {
      const weight = Math.max(1, Math.min(rect.width * rect.height, rootRect.width * rootRect.height) / 10000);
      colorWeights.set(style.backgroundColor, (colorWeights.get(style.backgroundColor) || 0) + weight);
    }
  });

  const unionRects = (rects) => {
    if (!rects.length) return undefined;
    const left = Math.min(...rects.map((rect) => rect.x));
    const top = Math.min(...rects.map((rect) => rect.y));
    const right = Math.max(...rects.map((rect) => rect.x + rect.width));
    const bottom = Math.max(...rects.map((rect) => rect.y + rect.height));
    return rectOf({ x: left, y: top, width: right - left, height: bottom - top });
  };
  const cardPattern = /(?:^|\\s)(?:card|panel|tile)(?:\\s|$)|rounded-(?:xl|2xl|3xl)[\\s\\S]*(?:shadow|border)|(?:shadow|border)[\\s\\S]*rounded-(?:xl|2xl|3xl)/i;
  const visualSelector = 'img,picture,video,canvas,svg,figure,table,[data-chart],[data-ppt-chart],[data-role="image-placeholder"]';
  const majorElements = visibleElements.filter((element) => {
    if (element === root || element.matches('html,body,.ppt-page-fit-scope,.ppt-page-content,[data-page-scaffold="1"],main[data-role="content"]')) return false;
    const rect = element.getBoundingClientRect();
    const areaRatio = (rect.width * rect.height) / Math.max(1, rootRect.width * rootRect.height);
    if (areaRatio < 0.025 || areaRatio > 0.92) return false;
    return element.matches('article,aside,figure,table,img,picture,video,canvas,svg,[data-block-id],[data-role="image-placeholder"]');
  });
  const signatureParts = majorElements.slice(0, 16).map((element) => {
    const rect = element.getBoundingClientRect();
    const x = Math.max(0, Math.min(3, Math.floor(((rect.x - rootRect.x) / Math.max(1, rootRect.width)) * 4)));
    const y = Math.max(0, Math.min(2, Math.floor(((rect.y - rootRect.y) / Math.max(1, rootRect.height)) * 3)));
    const w = Math.max(1, Math.min(4, Math.round((rect.width / Math.max(1, rootRect.width)) * 4)));
    const h = Math.max(1, Math.min(3, Math.round((rect.height / Math.max(1, rootRect.height)) * 3)));
    return x + ':' + y + ':' + w + ':' + h;
  }).sort();

  const metrics = {
    title,
    bodyFontFamily: Array.from(bodyFontWeights.entries()).sort((a, b) => b[1] - a[1])[0]?.[0],
    textBounds: unionRects(layoutTextRects),
    textCharacters,
    elementCount: visibleElements.length,
    visualCount: root.querySelectorAll(visualSelector).length,
    cardCount: visibleElements.filter((element) => cardPattern.test(element.getAttribute('class') || '')).length,
    backgroundColor: getComputedStyle(root).backgroundColor || getComputedStyle(document.body).backgroundColor,
    dominantColors: Array.from(colorWeights.entries()).sort((a, b) => b[1] - a[1]).slice(0, 8).map((entry) => entry[0]),
    layoutSignature: signatureParts.join('|') || 'text-only'
  };

  const brokenImages = Array.from(root.querySelectorAll('img'))
    .filter((img) => {
      const style = getComputedStyle(img);
      if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity || 1) <= 0.02) {
        return false;
      }
      return img.complete && img.naturalWidth === 0;
    })
    .map((img) => img.getAttribute('src') || img.getAttribute('alt') || '<img without src>')
    .slice(0, 8);

  const outsideBoxes = [];
  const boxEdgeTolerance = 8;
  for (const element of visibleElements) {
    if (outsideBoxes.length >= 6) break;
    if (element === root || element.closest('svg') || element.matches('html,body,.ppt-page-fit-scope,.ppt-page-content,[data-page-scaffold="1"],main[data-role="content"]')) continue;
    const style = getComputedStyle(element);
    // Skip absolute/fixed decorative orbs/stripes (no inner text); check real content boxes & cards
    const isDecorOnly = (style.position === 'absolute' || style.position === 'fixed') && !(element.textContent || '').trim();
    if (isDecorOnly) continue;
    const hasVisualBox =
      (style.borderWidth && parseFloat(style.borderWidth) >= 0.5 && style.borderStyle !== 'none') ||
      (style.backgroundColor && !/rgba?\\(0, 0, 0, 0\\)|transparent/.test(style.backgroundColor));
    if (!hasVisualBox) continue;
    const rect = element.getBoundingClientRect();
    if (rect.width < 40 || rect.height < 24) continue;
    if (
      rect.right > rootRect.right + boxEdgeTolerance ||
      rect.bottom > rootRect.bottom + boxEdgeTolerance ||
      rect.left < rootRect.left - boxEdgeTolerance ||
      rect.top < rootRect.top - boxEdgeTolerance
    ) {
      outsideBoxes.push({
        tag: element.tagName.toLowerCase(),
        text: String(element.textContent || '').replace(/\\s+/g, ' ').trim().slice(0, 40),
        rect: rectOf(rect)
      });
    }
  }

  const occludedSvgTexts = [];
  for (const svg of Array.from(root.querySelectorAll('svg'))) {
    if (occludedSvgTexts.length >= 6) break;
    const svgRect = svg.getBoundingClientRect();
    if (svgRect.width < 120 || svgRect.height < 80) continue;
    const nodes = Array.from(svg.querySelectorAll('text, rect, circle, ellipse, polygon'));
    for (let i = 0; i < nodes.length && occludedSvgTexts.length < 6; i += 1) {
      const node = nodes[i];
      if (node.tagName.toLowerCase() !== 'text') continue;
      const text = String(node.textContent || '').replace(/\\s+/g, ' ').trim();
      if (!text) continue;
      const tRect = node.getBoundingClientRect();
      if (tRect.width < 4 || tRect.height < 4) continue;
      const tArea = tRect.width * tRect.height;
      for (let j = i + 1; j < nodes.length; j += 1) {
        const shape = nodes[j];
        const sTag = shape.tagName.toLowerCase();
        if (sTag === 'text') continue;
        const sStyle = getComputedStyle(shape);
        const fill = (sStyle.fill || shape.getAttribute('fill') || '').trim().toLowerCase();
        const opacity = Number(sStyle.opacity || 1) * Number(sStyle.fillOpacity || 1);
        if (!fill || fill === 'none' || fill === 'transparent' || /rgba\\([^)]*,\\s*0\\s*\\)/.test(fill) || opacity < 0.2) continue;
        const sRect = shape.getBoundingClientRect();
        const ox = Math.max(0, Math.min(tRect.right, sRect.right) - Math.max(tRect.left, sRect.left));
        const oy = Math.max(0, Math.min(tRect.bottom, sRect.bottom) - Math.max(tRect.top, sRect.top));
        if (ox >= 4 && oy >= 4 && (ox * oy) / tArea >= 0.2) {
          occludedSvgTexts.push({ text: text.slice(0, 40), occluderTag: sTag });
          break;
        }
      }
    }
  }

  return {
    scale: Number(scale.toFixed(4)),
    canvas: rectOf(rootRect),
    texts,
    brokenImages,
    outsideBoxes,
    occludedSvgTexts,
    fitOverflow: root.dataset.pptFitOverflow || '',
    metrics
  };
})()
`

const VALIDATION_CONCURRENCY = Math.max(2, Math.min(4, Math.floor((os.cpus().length || 4) / 2)))
const validationLimit = pLimit(VALIDATION_CONCURRENCY)
const RENDER_TIMEOUT_WINDOW_MS = 60_000
const RENDER_TIMEOUT_BREAKER_THRESHOLD = 3
let recentRenderTimeoutTimestamps: number[] = []

const withTimeout = async <T>(promise: Promise<T>, timeoutMs: number): Promise<T> =>
  new Promise<T>((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error(`render validation timeout (${timeoutMs}ms)`)),
      timeoutMs
    )
    promise.then(
      (value) => {
        clearTimeout(timer)
        resolve(value)
      },
      (error) => {
        clearTimeout(timer)
        reject(error)
      }
    )
  })

const WAIT_FOR_RENDERED_PAGE_READY_SCRIPT = `
(async () => {
  const search = new URLSearchParams(window.location.search);
  const master = document.querySelector('link[data-ppt-master="1"]');
  const expectsMaster = search.get('_pptMasterExpected') === '1';
  if (expectsMaster) {
    if (!master) throw new Error('母版样式表链接缺失');
    if (master.sheet) {
      master.dataset.pptMasterRenderReady = '1';
    } else if (!(master.dataset.pptMasterRenderReady === '1' && master.sheet)) {
      const masterUrl = new URL(master.href, window.location.href);
      masterUrl.searchParams.set('_pptMasterRender', String(Date.now()));
      master.href = masterUrl.toString();
      await new Promise((resolve, reject) => {
        let settled = false;
        const finish = (callback) => {
          if (settled) return;
          settled = true;
          clearTimeout(timeout);
          master.removeEventListener('load', onLoad);
          master.removeEventListener('error', onError);
          callback();
        };
        const onLoad = () => finish(() => {
          if (!master.sheet) {
            reject(new Error('母版样式表加载后不可用'));
            return;
          }
          master.dataset.pptMasterRenderReady = '1';
          resolve(true);
        });
        const onError = () => finish(() => reject(new Error('母版样式表加载失败')));
        const timeout = setTimeout(
          () => finish(() => reject(new Error('母版样式表加载超时'))),
          ${MASTER_STYLE_TIMEOUT_MS}
        );
        master.addEventListener('load', onLoad, { once: true });
        master.addEventListener('error', onError, { once: true });
      });
    }
  }

  if (window.PPT?.whenReadyForPrint) {
    await window.PPT.whenReadyForPrint(${MASTER_STYLE_TIMEOUT_MS});
  }
  const expectsMasterElements = search.get('_pptMasterElementsExpected') === '1';
  if (expectsMasterElements && !window.PPT?.assertMasterElementsReady) {
    throw new Error('母版全局元素运行时不可用');
  }
  if (window.PPT?.assertMasterElementsReady) {
    await window.PPT.assertMasterElementsReady(${MASTER_STYLE_TIMEOUT_MS});
  }
  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  return true;
})()
`

const isRenderValidationTimeout = (error: unknown): boolean =>
  error instanceof Error && error.message.includes('render validation timeout')

const inspectRenderedPageOnce = async (args: {
  pageId: string
  targetPath: string
  slideSize: SlideSizePreset
}): Promise<{ available: true; snapshot: RenderedPageSnapshot }> => {
  if (!fs.existsSync(args.targetPath)) throw new Error('page file is missing after write')
  return withRenderPage(
    {
      width: args.slideSize.width,
      height: args.slideSize.height,
      timeoutMs: VALIDATION_TIMEOUT_MS,
      contextKey: path.dirname(args.targetPath)
    },
    async (page) => {
      await withTimeout(
        navigatePageToSlideFile(page, args.targetPath, {
          timeoutMs: PAGE_LOAD_TIMEOUT_MS,
          queryParams: {
            pageId: args.pageId,
            _ts: String(Date.now()),
            _pptMasterExpected: fs.existsSync(
              path.join(path.dirname(args.targetPath), 'master', 'master.css')
            )
              ? '1'
              : '0',
            _pptMasterElementsExpected: fs.existsSync(
              path.join(path.dirname(args.targetPath), 'master', 'master.html')
            )
              ? '1'
              : '0'
          }
        }),
        PAGE_LOAD_TIMEOUT_MS
      )
      await withTimeout(page.evaluate(WAIT_FOR_RENDERED_PAGE_READY_SCRIPT), VALIDATION_TIMEOUT_MS)
      const snapshot = await withTimeout(
        page.evaluate(COLLECT_RENDERED_PAGE_SNAPSHOT_SCRIPT),
        VALIDATION_TIMEOUT_MS
      )
      return { available: true as const, snapshot: snapshot as RenderedPageSnapshot }
    }
  )
}

const reportValidationUnavailable = (args: {
  pageId: string
  targetPath: string
  error: unknown
}): { available: false; unavailableReason: string } => {
  const unavailableReason =
    args.error instanceof Error ? args.error.message : String(args.error)
  log.warn('[deepagent] rendered page validation unavailable', {
    pageId: args.pageId,
    targetPath: args.targetPath,
    unavailableReason
  })
  return { available: false, unavailableReason }
}

const inspectRenderedPage = async (args: {
  pageId: string
  targetPath: string
  slideSize: SlideSizePreset
}): Promise<
  | { available: true; snapshot: RenderedPageSnapshot }
  | { available: false; unavailableReason: string }
> => {
  for (let attempt = 1; attempt <= VALIDATION_TIMEOUT_ATTEMPTS; attempt += 1) {
    try {
      return await inspectRenderedPageOnce(args)
    } catch (error) {
      const timedOut = isRenderValidationTimeout(error) && attempt < VALIDATION_TIMEOUT_ATTEMPTS
      if (timedOut) {
        log.warn('[deepagent] rendered page validation timed out, retrying once', {
          pageId: args.pageId,
          targetPath: args.targetPath,
          attempt
        })
        continue
      }
      return reportValidationUnavailable({ ...args, error })
    }
  }
  return { available: false, unavailableReason: 'render validation timeout' }
}

export type RenderedPageInspectionResult =
  | { available: true; snapshot: RenderedPageSnapshot }
  | { available: false; unavailableReason: string }

export function inspectRenderedPresentationPage(args: {
  pageId: string
  targetPath: string
  slideSize: SlideSizePreset
}): Promise<RenderedPageInspectionResult> {
  return validationLimit(async () => {
    const now = Date.now()
    if (now < renderTimeoutCooldownUntil) {
      const unavailableReason = `render validation cooldown after ${renderTimeoutCooldownReason}`
      log.warn('[deepagent] rendered page validation skipped during timeout cooldown', {
        pageId: args.pageId,
        targetPath: args.targetPath,
        cooldownUntil: renderTimeoutCooldownUntil,
        unavailableReason
      })
      return { available: false as const, unavailableReason }
    }

    const result = await inspectRenderedPage(args)
    const finishedAt = Date.now()
    if (!result.available && result.unavailableReason.includes('render validation timeout')) {
      recentRenderTimeoutTimestamps = recentRenderTimeoutTimestamps.filter(
        (ts) => finishedAt - ts <= RENDER_TIMEOUT_WINDOW_MS
      )
      recentRenderTimeoutTimestamps.push(finishedAt)
      if (recentRenderTimeoutTimestamps.length >= RENDER_TIMEOUT_BREAKER_THRESHOLD) {
        renderTimeoutCooldownUntil = finishedAt + RENDER_TIMEOUT_COOLDOWN_MS
        renderTimeoutCooldownReason = result.unavailableReason
      }
    } else if (result.available) {
      recentRenderTimeoutTimestamps = recentRenderTimeoutTimestamps.filter(
        (ts) => finishedAt - ts <= RENDER_TIMEOUT_WINDOW_MS
      )
      if (recentRenderTimeoutTimestamps.length === 0) {
        renderTimeoutCooldownUntil = 0
        renderTimeoutCooldownReason = ''
      }
    }
    return result
  })
}

/** Validate generated pages with bounded multi-tab Chromium concurrency. */
export function validateRenderedPresentationPage(args: {
  pageId: string
  targetPath: string
  slideSize: SlideSizePreset
}): Promise<RenderedPageValidationResult> {
  return inspectRenderedPresentationPage(args).then((inspection) =>
    inspection.available
      ? {
          available: true,
          violations: classifyRenderedPageSnapshot(inspection.snapshot)
        }
      : {
          available: false,
          violations: [],
          unavailableReason: inspection.unavailableReason
        }
  )
}

// scripts/style-v7/render-shells-v8.mjs
// Amy-PPT v8.0
// 纯 ESM，按所给 ctx 契约实现。未修改本地文件，未在实际构建器中运行验证。

import { escapeHtml } from './render-shells.mjs';

const W = 1600;
const H = 900;
const SVG_NS = 'http://www.w3.org/2000/svg';

const BLACK = '#000000';
const WHITE = '#FFFFFF';
const NONE = 'none';

const STYLE_DEFAULTS = Object.freeze({
  'resume-wireframe-mono': ['#F7F7F7', '#171717', '#555555'],
  'creative-memphis-pop': ['#FFCA16', '#52218B', '#DD1767'],
  'creative-brutalist-yellow': ['#FBE672', '#1153C6', '#E32B24'],
  'hr-talent-coral': ['#FFF3EF', '#DA514A', '#763D52'],
  'edu-chalkboard-classic': ['#1E2B22', '#F5F0D9', '#E9BD65'],
  'retro-newspaper-navy': ['#F4EFE6', '#233555', '#B62F38'],
  'culture-solar-autumn': ['#F7F0E0', '#785329', '#BF692E'],
  'lifestyle-cafe-latte': ['#F5EEE8', '#704A37', '#AE7651'],
  'bp-warm-espresso': ['#F2EADF', '#755438', '#B68A52'],
  'esg-botanical-green': ['#F0F5EC', '#20583F', '#79A05A'],
  'legal-bronze-charcoal': ['#1B191E', '#C7A574', '#E1BD8A'],
  'editorial-tangerine-mag': ['#F8F6F1', '#E94E16', '#F67E23'],
  'arch-sandstone-portfolio': ['#E7DFD3', '#48473F', '#A16F48'],
  'auto-ev-cyan': ['#08171C', '#2ADBE6', '#7BEBED'],
  'creative-acid-cyber': ['#0A0C0B', '#65F526', '#BCFF35'],
  'bp-venture-obsidian': ['#0D0E12', '#FF702B', '#FFAD59']
});

const DARK_STYLES = new Set([
  'edu-chalkboard-classic',
  'legal-bronze-charcoal',
  'auto-ev-cyan',
  'creative-acid-cyber',
  'bp-venture-obsidian'
]);

// -----------------------------------------------------------------------------
// 色彩解析与 WCAG 对比度
// -----------------------------------------------------------------------------

const NAMED_COLORS = Object.freeze({
  black: '#000000',
  white: '#FFFFFF',
  gray: '#808080',
  grey: '#808080',
  red: '#FF0000',
  green: '#008000',
  blue: '#0000FF',
  yellow: '#FFFF00',
  orange: '#FFA500',
  navy: '#000080',
  teal: '#008080',
  cyan: '#00FFFF',
  magenta: '#FF00FF',
  ivory: '#FFFFF0',
  beige: '#F5F5DC',
  transparent: '#00000000'
});

function clamp(value, min = 0, max = 1) {
  return Math.min(max, Math.max(min, value));
}

function round(value) {
  return Math.round(value * 100) / 100;
}

function channelHex(value) {
  return Math.round(clamp(value, 0, 255))
    .toString(16)
    .padStart(2, '0');
}

function rgbHex(rgb) {
  return `#${rgb.slice(0, 3).map(channelHex).join('')}`.toUpperCase();
}

function parseAlpha(value) {
  if (value == null) return 1;
  return clamp(
    String(value).endsWith('%')
      ? parseFloat(value) / 100
      : parseFloat(value)
  );
}

function parseHue(value) {
  const n = parseFloat(value);

  if (value.endsWith('turn')) return n * 360;
  if (value.endsWith('grad')) return n * 0.9;
  if (value.endsWith('rad')) return n * 180 / Math.PI;

  return n;
}

function hslToRgb(h, s, l) {
  const hue = ((h % 360) + 360) % 360 / 360;

  if (s === 0) return [l * 255, l * 255, l * 255];

  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;

  function hueChannel(t) {
    let u = t;

    if (u < 0) u += 1;
    if (u > 1) u -= 1;

    if (u < 1 / 6) return p + (q - p) * 6 * u;
    if (u < 1 / 2) return q;
    if (u < 2 / 3) return p + (q - p) * (2 / 3 - u) * 6;

    return p;
  }

  return [
    hueChannel(hue + 1 / 3) * 255,
    hueChannel(hue) * 255,
    hueChannel(hue - 1 / 3) * 255
  ];
}

function parseColor(value) {
  if (typeof value !== 'string') return null;

  let source = value.trim().toLowerCase();

  if (Object.prototype.hasOwnProperty.call(NAMED_COLORS, source)) {
    source = NAMED_COLORS[source];
  }

  const hex = source.match(
    /^#([a-f0-9]{3}|[a-f0-9]{4}|[a-f0-9]{6}|[a-f0-9]{8})$/i
  );

  if (hex) {
    let raw = hex[1];

    if (raw.length <= 4) {
      raw = [...raw].map(ch => ch + ch).join('');
    }

    return [
      parseInt(raw.slice(0, 2), 16),
      parseInt(raw.slice(2, 4), 16),
      parseInt(raw.slice(4, 6), 16),
      raw.length === 8 ? parseInt(raw.slice(6, 8), 16) / 255 : 1
    ];
  }

  const fn = source.match(/^(rgba?|hsla?)\(([^()]*)\)$/i);

  if (!fn) return null;

  const parts = fn[2]
    .trim()
    .replace(/[,/]/g, ' ')
    .split(/\s+/);

  if (parts.length < 3 || parts.length > 4) return null;

  const alpha = parseAlpha(parts[3]);

  let rgb;

  if (fn[1].startsWith('rgb')) {
    rgb = parts.slice(0, 3).map(part => {
      const n = parseFloat(part);
      return clamp(part.endsWith('%') ? n * 2.55 : n, 0, 255);
    });
  } else {
    rgb = hslToRgb(
      parseHue(parts[0]),
      clamp(parseFloat(parts[1]) / 100),
      clamp(parseFloat(parts[2]) / 100)
    );
  }

  return [...rgb, alpha].every(Number.isFinite)
    ? [...rgb, alpha]
    : null;
}

function color(value, fallback = BLACK, backdrop = fallback) {
  const rgba = parseColor(value);

  if (!rgba) return fallback;

  const base = parseColor(backdrop) || [0, 0, 0, 1];
  const alpha = rgba[3];

  return rgbHex(
    rgba.slice(0, 3).map((v, i) => v * alpha + base[i] * (1 - alpha))
  );
}

function mix(a, b, amount) {
  const left = parseColor(a) || [0, 0, 0, 1];
  const right = parseColor(b) || [255, 255, 255, 1];
  const t = clamp(amount);

  return rgbHex(
    left.slice(0, 3).map((v, i) => v + (right[i] - v) * t)
  );
}

function luminance(value) {
  const rgba = parseColor(value) || [0, 0, 0, 1];

  const rgb = rgba.slice(0, 3).map(v => {
    const n = v / 255;
    return n <= 0.04045
      ? n / 12.92
      : ((n + 0.055) / 1.055) ** 2.4;
  });

  return rgb[0] * 0.2126 + rgb[1] * 0.7152 + rgb[2] * 0.0722;
}

function contrast(a, b) {
  const l1 = luminance(a);
  const l2 = luminance(b);

  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

function monochrome(bg) {
  return contrast(bg, WHITE) >= contrast(bg, BLACK) ? WHITE : BLACK;
}

function readable(bg, preferred, minimum = 4.5) {
  const target = monochrome(bg);
  const initial = color(preferred, target, bg);

  if (contrast(bg, initial) >= minimum) return initial;

  if (contrast(bg, target) < minimum) return target;

  let lo = 0;
  let hi = 1;

  for (let i = 0; i < 14; i += 1) {
    const mid = (lo + hi) / 2;

    if (contrast(bg, mix(initial, target, mid)) >= minimum) {
      hi = mid;
    } else {
      lo = mid;
    }
  }

  const result = mix(initial, target, hi);

  return contrast(bg, result) >= minimum ? result : target;
}

function palette(ctx, cover = false) {
  const c = ctx.colors || {};
  const defaults = STYLE_DEFAULTS[ctx.styleKey];

  const darkHint = cover
    ? (ctx.coverIsDark ?? ctx.isDark ?? DARK_STYLES.has(ctx.styleKey))
    : (ctx.isDark ?? DARK_STYLES.has(ctx.styleKey));

  const fallbackBg = defaults?.[0] || (darkHint ? '#14181D' : '#F7F7F7');

  const bg = color(
    cover ? (c.coverBg1 ?? c.pageBg) : c.pageBg,
    fallbackBg
  );

  const dark = monochrome(bg) === WHITE;

  const ink = readable(
    bg,
    cover
      ? (c.coverText ?? c.textMain ?? (dark ? '#F5F4ED' : '#191919'))
      : (c.textMain ?? (dark ? '#F5F4ED' : '#191919')),
    7
  );

  const sub = readable(
    bg,
    cover
      ? (c.coverSubText ?? c.textMuted ?? mix(bg, ink, 0.74))
      : (c.textMuted ?? mix(bg, ink, 0.74))
  );

  const primary = color(
    c.primary,
    defaults?.[1] || (dark ? '#70DDE0' : '#254D78'),
    bg
  );

  const accent = color(
    c.accent,
    defaults?.[2] || (dark ? '#E9B464' : '#C15435'),
    bg
  );

  const card = color(
    c.cardBg,
    mix(bg, dark ? WHITE : WHITE, dark ? 0.055 : 0.55),
    bg
  );

  const edge = readable(bg, c.border ?? ink, 3);
  const key = readable(bg, primary, 3);
  const alt = readable(bg, accent, 3);

  return {
    bg,
    bg2: color(c.coverBg2, mix(bg, primary, 0.12), bg),
    dark,
    ink,
    sub,
    primary,
    accent,
    key,
    alt,
    card,
    edge,
    rule: mix(bg, ink, dark ? 0.52 : 0.46),
    faint: mix(bg, ink, dark ? 0.15 : 0.12),
    soft: color(c.primarySoft, mix(bg, primary, 0.16), bg),
    accentSoft: color(c.accentSoft, mix(bg, accent, 0.16), bg),
    cardInk: readable(card, c.textMain ?? ink),
    cardBorder: readable(card, c.border ?? edge, 3)
  };
}

// -----------------------------------------------------------------------------
// SVG 基础几何
// -----------------------------------------------------------------------------

function repeat(count, render) {
  return Array.from({ length: count }, (_, i) => render(i)).join('');
}

function svg(content) {
  return (
    `<svg xmlns="${SVG_NS}" width="${W}" height="${H}" ` +
    `viewBox="0 0 ${W} ${H}" ` +
    `style="position:absolute;left:0;top:0;width:${W}px;height:${H}px;` +
    `display:block;overflow:hidden;pointer-events:none;">` +
    content +
    '</svg>'
  );
}

function group(content, transform = '', opacity = 1) {
  return (
    `<g${transform ? ` transform="${transform}"` : ''}` +
    `${opacity !== 1 ? ` opacity="${opacity}"` : ''}>` +
    content +
    '</g>'
  );
}

function translate(x, y, content) {
  return group(content, `translate(${round(x)} ${round(y)})`);
}

function strokeAttrs(stroke = NONE, width = 1, extra = '') {
  return (
    `stroke="${stroke}" stroke-width="${width}"` +
    (extra ? ` ${extra}` : '')
  );
}

function rect(
  x, y, width, height,
  fill = NONE, stroke = NONE, sw = 1, radius = 0, extra = ''
) {
  return (
    `<rect x="${round(x)}" y="${round(y)}" ` +
    `width="${round(width)}" height="${round(height)}" ` +
    `rx="${round(radius)}" fill="${fill}" ` +
    `${strokeAttrs(stroke, sw, extra)}/>`
  );
}

function circle(cx, cy, radius, fill = NONE, stroke = NONE, sw = 1, extra = '') {
  return (
    `<circle cx="${round(cx)}" cy="${round(cy)}" r="${round(radius)}" ` +
    `fill="${fill}" ${strokeAttrs(stroke, sw, extra)}/>`
  );
}

function ellipse(cx, cy, rx, ry, fill = NONE, stroke = NONE, sw = 1, extra = '') {
  return (
    `<ellipse cx="${round(cx)}" cy="${round(cy)}" ` +
    `rx="${round(rx)}" ry="${round(ry)}" fill="${fill}" ` +
    `${strokeAttrs(stroke, sw, extra)}/>`
  );
}

function line(x1, y1, x2, y2, stroke, sw = 1, extra = '') {
  return (
    `<line x1="${round(x1)}" y1="${round(y1)}" ` +
    `x2="${round(x2)}" y2="${round(y2)}" ` +
    `${strokeAttrs(stroke, sw, extra)}/>`
  );
}

function path(d, stroke, sw = 1, fill = NONE, extra = '') {
  return `<path d="${d}" fill="${fill}" ${strokeAttrs(stroke, sw, extra)}/>`;
}

function polygon(points, fill, stroke = NONE, sw = 1, extra = '') {
  const values = points
    .map(([x, y]) => `${round(x)},${round(y)}`)
    .join(' ');

  return (
    `<polygon points="${values}" fill="${fill}" ` +
    `${strokeAttrs(stroke, sw, extra)}/>`
  );
}

function cross(x, y, size, ink, sw = 2) {
  return (
    line(x - size, y, x + size, y, ink, sw) +
    line(x, y - size, x, y + size, ink, sw)
  );
}

function diamond(x, y, radius, fill, stroke = NONE, sw = 1) {
  return polygon([
    [x, y - radius],
    [x + radius, y],
    [x, y + radius],
    [x - radius, y]
  ], fill, stroke, sw);
}

function dots(x, y, cols, rows, dx, dy, radius, fill) {
  return repeat(rows, row =>
    repeat(cols, col =>
      circle(x + col * dx, y + row * dy, radius, fill)
    )
  );
}

function polar(cx, cy, radius, degree) {
  const angle = degree * Math.PI / 180;

  return [
    round(cx + radius * Math.cos(angle)),
    round(cy + radius * Math.sin(angle))
  ];
}

function arc(cx, cy, radius, start, end, stroke, sw = 1, extra = '') {
  const [x1, y1] = polar(cx, cy, radius, start);
  const [x2, y2] = polar(cx, cy, radius, end);

  const large = Math.abs(end - start) > 180 ? 1 : 0;
  const sweep = end >= start ? 1 : 0;

  return path(
    `M${x1} ${y1} A${radius} ${radius} 0 ${large} ${sweep} ${x2} ${y2}`,
    stroke,
    sw,
    NONE,
    extra
  );
}

function ticks(cx, cy, radius, start, end, count, ink, options = {}) {
  const {
    majorEvery = 5,
    majorLength = 22,
    minorLength = 8,
    majorWidth = 3,
    minorWidth = 1.5
  } = options;

  return repeat(count, i => {
    const degree = start + (end - start) * i / Math.max(1, count - 1);
    const major = i % majorEvery === 0;
    const length = major ? majorLength : minorLength;
    const a = polar(cx, cy, radius, degree);
    const b = polar(cx, cy, radius - length, degree);

    return line(
      a[0], a[1], b[0], b[1],
      ink,
      major ? majorWidth : minorWidth
    );
  });
}

function arrow(x1, y1, x2, y2, ink, sw = 2, head = 12, extra = '') {
  const angle = Math.atan2(y2 - y1, x2 - x1);

  const p1 = [
    x2 - head * Math.cos(angle - Math.PI / 6),
    y2 - head * Math.sin(angle - Math.PI / 6)
  ];

  const p2 = [
    x2 - head * Math.cos(angle + Math.PI / 6),
    y2 - head * Math.sin(angle + Math.PI / 6)
  ];

  return (
    line(x1, y1, x2, y2, ink, sw, extra) +
    path(
      `M${round(p1[0])} ${round(p1[1])} ` +
      `L${x2} ${y2} L${round(p2[0])} ${round(p2[1])}`,
      ink,
      sw,
      NONE,
      'stroke-linecap="round" stroke-linejoin="round"'
    )
  );
}

function chevron(x, y, width, height, thickness, fill) {
  return polygon([
    [x, y],
    [x + thickness, y],
    [x + width, y + height / 2],
    [x + thickness, y + height],
    [x, y + height],
    [x + width - thickness, y + height / 2]
  ], fill);
}

function hardCard(x, y, width, height, fill, edge, offset = 8, sw = 3) {
  return (
    rect(x + offset, y + offset, width, height, edge) +
    rect(x, y, width, height, fill, edge, sw)
  );
}

function selectionBox(x, y, width, height, ink, background, size = 14, sw = 2) {
  const points = [
    [x, y],
    [x + width / 2, y],
    [x + width, y],
    [x + width, y + height / 2],
    [x + width, y + height],
    [x + width / 2, y + height],
    [x, y + height],
    [x, y + height / 2]
  ];

  return (
    rect(x, y, width, height, NONE, ink, sw) +
    points.map(([px, py]) =>
      rect(
        px - size / 2, py - size / 2,
        size, size, background, ink, sw
      )
    ).join('')
  );
}

function cursor(x, y, scale, fill, edge) {
  return group(
    polygon([
      [0, 0], [7, 56], [21, 42], [34, 66],
      [45, 60], [32, 36], [53, 34]
    ], fill, edge, 2.5, 'stroke-linejoin="round"'),
    `translate(${x} ${y}) scale(${scale})`
  );
}

function horizontalRule(x, y, width, ink, gap = 7, major = 2, minor = 1) {
  return (
    line(x, y, x + width, y, ink, major) +
    line(x, y + gap, x + width, y + gap, ink, minor)
  );
}

function doubleFrame(p, inset = 36, gap = 10, outer = 2.5, inner = 1) {
  return (
    rect(
      inset, inset,
      W - inset * 2, H - inset * 2,
      NONE, p.ink, outer
    ) +
    rect(
      inset + gap, inset + gap,
      W - (inset + gap) * 2, H - (inset + gap) * 2,
      NONE, p.ink, inner
    )
  );
}

function stripes(x, y, count, length, thickness, gap, fill) {
  return repeat(count, i => {
    const xx = x + i * (thickness + gap);

    return polygon([
      [xx, y + length],
      [xx + length, y],
      [xx + length + thickness, y],
      [xx + thickness, y + length]
    ], fill);
  });
}

// -----------------------------------------------------------------------------
// 安全文本排版
// -----------------------------------------------------------------------------

function fontFamily(ctx, role = 'title') {
  const defaults = {
    title: 'Microsoft YaHei, PingFang SC, Noto Sans CJK SC, sans-serif',
    body: 'Microsoft YaHei, PingFang SC, Noto Sans CJK SC, sans-serif',
    num: 'Arial, Microsoft YaHei, sans-serif'
  };

  const supplied = String(ctx.fonts?.[role] || '')
    .replace(/["'<>;:{}\\()\u0000-\u001F]/g, '')
    .trim();

  return escapeHtml(
    supplied ? `${supplied}, ${defaults[role]}` : defaults[role]
  );
}

function cleanText(value) {
  return String(value ?? '')
    .replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');
}

function glyphUnits(value) {
  let units = 0;

  for (const ch of value) {
    if (/\p{Mark}/u.test(ch)) continue;

    if (/\s/u.test(ch)) {
      units += 0.33;
    } else if (/[ilI|!.,:;'`]/.test(ch)) {
      units += 0.32;
    } else if (/[MW@%&]/.test(ch)) {
      units += 0.88;
    } else if (/[A-Z]/.test(ch)) {
      units += 0.69;
    } else if (/[0-9]/.test(ch)) {
      units += 0.62;
    } else if (/[\x20-\x7E]/.test(ch)) {
      units += 0.55;
    } else {
      units += 1;
    }
  }

  return units;
}

function layoutText(value, width, height, maxSize, options = {}) {
  const {
    minSize = maxSize,
    multiline = false,
    leading = 1.25,
    weight = 700
  } = options;

  const source = cleanText(value);

  const lines = multiline
    ? source.split('\n')
    : [source.replace(/\n+/g, ' ')];

  const weightFactor = weight >= 800 ? 1.025 : 1;
  const units = lines.map(s => glyphUnits(s) * weightFactor);
  const longest = Math.max(0.01, ...units);

  const safeWidth = Math.max(1, width - 6);
  const safeHeight = Math.max(1, height - 4);

  const heightUnits = 1.12 + (lines.length - 1) * leading;

  const size = round(Math.max(
    18,
    minSize,
    Math.min(maxSize, safeWidth / longest, safeHeight / heightUnits)
  ));

  const naturalHeight = size * heightUnits;
  const scaleY = Math.min(1, safeHeight / naturalHeight);

  return {
    lines,
    units,
    size,
    leading,
    safeWidth,
    naturalHeight,
    height: naturalHeight * scaleY,
    scaleY
  };
}

function textBox(ctx, value, x, y, width, height, maxSize, fill, options = {}) {
  const {
    role = 'title',
    weight = 700,
    align = 'left'
  } = options;

  const layout = layoutText(value, width, height, maxSize, options);

  const {
    lines,
    units,
    size,
    leading,
    safeWidth,
    scaleY
  } = layout;

  const textX = align === 'center'
    ? x + width / 2
    : align === 'right'
      ? x + width - 3
      : x + 3;

  const anchor = align === 'center'
    ? 'middle'
    : align === 'right'
      ? 'end'
      : 'start';

  const centerY = y + height / 2;

  const nodes = lines.map((s, i) => {
    if (!s) return '';

    const baseline =
      (i - (lines.length - 1) / 2) * size * leading +
      size * 0.35;

    const estWidth = units[i] * size;
    const clampAttr = estWidth > safeWidth
      ? ` textLength="${round(safeWidth)}" lengthAdjust="spacingAndGlyphs"`
      : '';

    return (
      `<text x="${round(textX)}" y="${round(baseline)}" ` +
      `fill="${fill}" font-family="${fontFamily(ctx, role)}" ` +
      `font-size="${size}px" font-weight="${weight}" ` +
      `text-anchor="${anchor}"${clampAttr} xml:space="preserve" ` +
      `style="white-space:pre;">${escapeHtml(s)}</text>`
    );
  }).join('');

  return group(
    nodes,
    `translate(0 ${round(centerY)}) scale(1 ${scaleY})`
  );
}

function numberBox(ctx, value, x, y, width, height, size, fill, minSize = size) {
  return textBox(ctx, value, x, y, width, height, size, fill, {
    role: 'num',
    align: 'center',
    weight: 800,
    minSize
  });
}

function chapterTitle(ctx, x, y, width, height, fill, options = {}) {
  const raw = cleanText(ctx.copy?.dividerTitle ?? '');
  let value = raw;

  if (!raw.includes('\n') && glyphUnits(raw) * 56 > width - 12) {
    const chars = [...raw];
    const total = glyphUnits(raw);
    let used = 0;
    let split = 0;

    for (let i = 0; i < chars.length - 1; i += 1) {
      used += glyphUnits(chars[i]);
      split = i + 1;
      if (used >= total / 2) break;
    }

    if (split > 0 && split < chars.length) {
      value = `${chars.slice(0, split).join('')}\n${chars.slice(split).join('')}`;
    }
  }

  return textBox(
    ctx,
    value,
    x, y, width, height,
    options.size ?? 68,
    fill,
    {
      minSize: 54,
      multiline: true,
      leading: 1.28,
      align: options.align ?? 'left',
      weight: options.weight ?? 800
    }
  );
}

function tocHeading(ctx, p, x, y, width, height, align = 'left', size = 72) {
  return textBox(ctx, '目录', x, y, width, height, size, p.ink, {
    minSize: size,
    align,
    weight: 800
  });
}

function tocItem(ctx, index, x, y, width, height, fill, options = {}) {
  const source = cleanText(ctx.copy?.tocItems?.[index] ?? '');
  const maxSize = options.size ?? 30;

  let value = source;

  if (
    options.wrap &&
    !source.includes('\n') &&
    glyphUnits(source) * 26 > width - 8
  ) {
    const chars = [...source];
    const total = glyphUnits(source);

    let used = 0;
    let split = 0;

    for (let i = 0; i < chars.length - 1; i += 1) {
      used += glyphUnits(chars[i]);
      split = i + 1;

      if (used >= total / 2) break;
    }

    if (split > 0 && split < chars.length) {
      value = `${chars.slice(0, split).join('')}\n${chars.slice(split).join('')}`;
    }
  }

  return textBox(ctx, value, x, y, width, height, maxSize, fill, {
    minSize: 26,
    weight: options.weight ?? 700,
    align: options.align ?? 'left',
    multiline: true,
    leading: 1.35
  });
}

function serial(i) {
  return String(i + 1).padStart(2, '0');
}

function coverWords(ctx, p, options = {}) {
  const {
    x = 120,
    width = 810,
    centerY = 446,
    maxHeight = 430,
    size = 92,
    weight = 800,
    align = 'left',
    marker = 'line'
  } = options;

  const title = ctx.copy?.coverTitle ?? '';
  const subtitle = ctx.copy?.coverSubtitle ?? '';

  const titleOptions = {
    minSize: 72,
    multiline: true,
    leading: 1.23,
    weight,
    align
  };

  const titleLayout = layoutText(
    title, width, maxHeight, size, titleOptions
  );

  const titleHeight = Math.min(maxHeight, titleLayout.height + 8);
  const subtitleHeight = subtitle ? 56 : 0;
  const gap = subtitle ? 30 : 0;
  const total = titleHeight + gap + subtitleHeight;

  const titleY = centerY - total / 2;
  const subtitleY = titleY + titleHeight + gap;

  let ornament = '';

  if (marker === 'line') {
    ornament =
      line(x + 3, titleY - 31, x + 101, titleY - 31, p.key, 5) +
      line(x + 114, titleY - 31, x + 144, titleY - 31, p.alt, 5);
  } else if (marker === 'square') {
    ornament =
      rect(x + 3, titleY - 48, 23, 23, p.key) +
      rect(x + 34, titleY - 48, 23, 23, p.alt) +
      rect(x + 65, titleY - 48, 23, 23, NONE, p.ink, 2);
  } else if (marker === 'diamond') {
    ornament =
      diamond(x + 14, titleY - 31, 10, p.alt) +
      line(x + 37, titleY - 31, x + 159, titleY - 31, p.rule, 1.5);
  } else if (marker === 'hud') {
    ornament =
      repeat(5, i =>
        polygon([
          [x + i * 17, titleY - 26],
          [x + 8 + i * 17, titleY - 43],
          [x + 17 + i * 17, titleY - 43],
          [x + 9 + i * 17, titleY - 26]
        ], i < 3 ? p.key : p.rule)
      ) +
      line(x + 102, titleY - 34, x + 231, titleY - 34, p.rule, 1.5);
  }

  return (
    ornament +
    textBox(
      ctx, title, x, titleY, width, titleHeight,
      size, p.ink, titleOptions
    ) +
    (subtitle
      ? textBox(
          ctx, subtitle, x, subtitleY, width, subtitleHeight,
          30, p.sub,
          {
            minSize: 28,
            role: 'body',
            weight: 500,
            align
          }
        )
      : '')
  );
}

// -----------------------------------------------------------------------------
// 画布与表面纹理
// -----------------------------------------------------------------------------

function canvas(bg, content, transparent = false) {
  return (
    `<div style="position:absolute;left:0;top:0;width:1600px;height:900px;` +
    `overflow:hidden;isolation:isolate;box-sizing:border-box;` +
    `background:${transparent ? 'transparent' : bg};` +
    `${transparent ? 'pointer-events:none;' : ''}">` +
    svg(content) +
    '</div>'
  );
}

function seededRandom(seed) {
  let state = seed >>> 0;

  return function next() {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

function chalkTexture(p, wood = true) {
  const random = seededRandom(70831);
  const grains = [];
  const wipes = [];

  for (let i = 0; i < 1550; i += 1) {
    const x = round(random() * W);
    const y = round(random() * H);
    const length = round(0.4 + random() * 2.4);

    grains.push(`M${x} ${y}l${length} ${round(random() * 0.7)}`);
  }

  for (let i = 0; i < 34; i += 1) {
    const x = round(random() * 1370);
    const y = round(35 + random() * 830);
    const length = round(50 + random() * 190);

    wipes.push(
      `M${x} ${y}q${round(length / 2)} ${round(random() * 12 - 6)} ${length} 0`
    );
  }

  const timber = readable(p.bg, '#B88B54', 2.5);

  return (
    path(
      grains.join(''),
      p.ink,
      0.9,
      NONE,
      'opacity="0.14" stroke-linecap="round"'
    ) +
    path(
      wipes.join(''),
      p.ink,
      5,
      NONE,
      'opacity="0.025" stroke-linecap="round"'
    ) +
    (wood
      ? rect(0, 0, W, 8, timber) +
        rect(0, 8, W, 3, mix(timber, p.bg, 0.35)) +
        line(0, 14, W, 14, timber, 1, 'opacity="0.65"')
      : '')
  );
}

function newspaperTexture(p, frame = true) {
  const random = seededRandom(81627);
  const fibers = [];

  for (let i = 0; i < 820; i += 1) {
    const x = round(random() * W);
    const y = round(random() * H);

    fibers.push(
      `M${x} ${y}l${round(1 + random() * 3)} ${round(random() * 1.3)}`
    );
  }

  return (
    path(fibers.join(''), p.ink, 0.7, NONE, 'opacity="0.07"') +
    repeat(5, i =>
      line(
        288 + i * 256, 58,
        288 + i * 256, 842,
        p.ink, 0.7, 'opacity="0.055"'
      )
    ) +
    (frame ? doubleFrame(p, 25, 7, 1.8, 0.8) : '')
  );
}

function cyberTexture(p) {
  let grid = '';
  let pixels = '';

  for (let x = 0; x <= W; x += 40) {
    grid += `M${x} 0V${H}`;
  }

  for (let y = 0; y <= H; y += 40) {
    grid += `M0 ${y}H${W}`;
    pixels += `M0 ${y}H${W}`;
  }

  return (
    path(grid, p.key, 0.7, NONE, 'opacity="0.095"') +
    path(
      pixels, p.key, 2, NONE,
      'opacity="0.23" stroke-dasharray="1 39" stroke-linecap="round"'
    ) +
    repeat(4, i => {
      const x = i % 2 ? 1552 : 48;
      const y = i < 2 ? 48 : 852;

      return cross(x, y, 9, p.key, 1.5);
    })
  );
}

function textureFor(ctx, p, surface = ctx.dna?.surface, frame = true) {
  switch (surface) {
    case 'chalkboard':
      return chalkTexture(p, true);

    case 'newspaper':
      return newspaperTexture(p, frame);

    case 'cybergrid':
      return cyberTexture(p);

    default:
      return '';
  }
}

function defaultSurface(ctx) {
  if (ctx.dna?.surface) return ctx.dna.surface;

  switch (ctx.styleKey) {
    case 'edu-chalkboard-classic':
      return 'chalkboard';

    case 'retro-newspaper-navy':
      return 'newspaper';

    case 'auto-ev-cyan':
    case 'creative-acid-cyber':
    case 'bp-venture-obsidian':
      return 'cybergrid';

    default:
      return 'brutalist';
  }
}

function page(ctx, p, content, options = {}) {
  const {
    surface = defaultSurface(ctx),
    frame = true,
    texture = true
  } = options;

  return canvas(
    p.bg,
    (texture ? textureFor(ctx, p, surface, frame) : '') + content
  );
}

function makeSurface(ctx, zone, kind) {
  const isCover =
    zone === 'cover' ||
    zone === 'coverBg' ||
    zone?.type === 'cover';

  const p = palette(ctx, isCover);

  let cardBg = p.card;
  let borderColor = p.cardBorder;
  let cardStyle = '';
  let background = '';

  switch (kind) {
    case 'brutalist': {
      borderColor = readable(cardBg, p.ink, 4.5);

      cardStyle =
        `background:${cardBg};` +
        `border:2.5px solid ${borderColor};` +
        `box-shadow:5px 5px 0 ${borderColor};` +
        'border-radius:0;';

      break;
    }

    case 'chalkboard': {
      cardBg = color(ctx.colors?.cardBg, mix(p.bg, p.ink, 0.055), p.bg);
      borderColor = readable(cardBg, p.ink, 3.5);
      background = chalkTexture(p, true);

      cardStyle =
        `background:${cardBg};` +
        `border:2px dashed ${borderColor};` +
        'border-radius:5px;box-shadow:none;';

      break;
    }

    case 'newspaper': {
      cardBg = color(ctx.colors?.cardBg, mix(p.bg, WHITE, 0.22), p.bg);
      borderColor = readable(cardBg, p.edge, 3.5);
      background = newspaperTexture(p, true);

      cardStyle =
        `background:${cardBg};` +
        `border:3px double ${borderColor};` +
        'border-radius:0;box-shadow:none;';

      break;
    }

    case 'cybergrid': {
      cardBg = color(
        ctx.colors?.cardBg,
        mix(p.bg, p.primary, 0.065),
        p.bg
      );

      borderColor = readable(cardBg, p.primary, 3.2);
      background = cyberTexture(p);

      cardStyle =
        `background:${cardBg};` +
        `border:1.5px solid ${borderColor};` +
        'border-radius:0;box-shadow:none;';

      break;
    }
  }

  return {
    bgStyle: `background:${p.bg};box-sizing:border-box;`,
    bgSvg: background ? svg(background) : '',
    cardStyle: `${cardStyle}box-sizing:border-box;`,
    cardBg,
    borderColor
  };
}

export const SURFACE_RENDERERS_V8 = {
  brutalist(ctx, zone) {
    return makeSurface(ctx, zone, 'brutalist');
  },

  chalkboard(ctx, zone) {
    return makeSurface(ctx, zone, 'chalkboard');
  },

  newspaper(ctx, zone) {
    return makeSurface(ctx, zone, 'newspaper');
  },

  cybergrid(ctx, zone) {
    return makeSurface(ctx, zone, 'cybergrid');
  }
};

// -----------------------------------------------------------------------------
// 内容页标题头
// -----------------------------------------------------------------------------

function brutalistHeader(ctx, titleText, modNum) {
  const p = palette(ctx);

  const tag = contrast(p.bg, p.primary) >= 2.5 ? p.primary : p.ink;
  const tagInk = readable(tag, p.bg, 4.5);

  const content =
    hardCard(80, 48, 98, 70, tag, p.ink, 5, 2.5) +
    numberBox(ctx, modNum, 87, 52, 84, 61, 34, tagInk, 28) +
    textBox(
      ctx, titleText,
      210, 42, 1298, 80,
      44, p.ink,
      { minSize: 44, weight: 800 }
    ) +
    line(80, 143, 1520, 143, p.ink, 4.5) +
    rect(1448, 134, 72, 9, p.alt);

  return canvas(p.bg, content, true);
}

function editorialHeader(ctx, titleText, modNum) {
  const p = palette(ctx);
  const showNumber = modNum != null && String(modNum).trim() !== '';

  const content =
    horizontalRule(80, 40, 1440, p.rule, 5, 1.3, 0.7) +
    diamond(103, 93, 11, p.key) +
    circle(103, 93, 3.5, p.bg) +
    (showNumber
      ? numberBox(ctx, modNum, 126, 61, 80, 60, 28, p.sub, 24) +
        line(219, 70, 219, 116, p.rule, 1)
      : '') +
    textBox(
      ctx, titleText,
      showNumber ? 243 : 135,
      55,
      showNumber ? 1268 : 1376,
      74, 44, p.ink,
      { minSize: 44, weight: 700 }
    ) +
    horizontalRule(80, 140, 1440, p.rule, 5, 0.8, 1.5);

  return canvas(p.bg, content, true);
}

export const HEADER_RENDERERS_V8 = {
  'brutalist-tag-rule': brutalistHeader,
  'double-editorial-rule': editorialHeader
};

// -----------------------------------------------------------------------------
// 封面一：新粗野主义、线框、孟菲斯、人才管理
// -----------------------------------------------------------------------------

function wireframeVisual(p) {
  return (
    dots(93, 83, 5, 6, 70, 57, 3.8, p.ink) +
    selectionBox(43, 44, 392, 365, p.ink, p.bg, 12, 1.8) +
    rect(74, 116, 319, 182, p.bg, p.ink, 2) +
    line(74, 153, 393, 153, p.ink, 1.5) +
    repeat(3, i => circle(93 + i * 15, 135, 3.7, p.ink)) +
    line(103, 186, 260, 186, p.ink, 5) +
    line(103, 210, 306, 210, p.rule, 2) +
    line(103, 228, 278, 228, p.rule, 2) +
    rect(103, 253, 81, 22, NONE, p.ink, 1.5, 11) +
    circle(345, 218, 29, p.ink) +
    arrow(332, 205, 357, 230, p.bg, 2.3, 10) +
    cursor(353, 287, 1.2, p.ink, p.bg) +
    cross(17, 20, 10, p.ink, 1.5) +
    cross(460, 437, 10, p.ink, 1.5)
  );
}

function memphisVisual(p) {
  const purple = color(p.primary, '#52218B');
  const pink = color(p.accent, '#DD1767');
  const outline = readable(p.bg, '#22142E', 4.5);
  const cream = '#FFF8E7';
  const orange = '#F7752A';

  return (
    circle(241, 235, 194, cream, outline, 3.5) +
    polygon([
      [95, 87], [389, 69], [311, 381]
    ], purple, outline, 4) +
    polygon([
      [41, 248], [204, 54], [309, 300]
    ], pink, outline, 4) +
    path(
      'M126 336 A139 139 0 0 1 404 336 Z',
      outline, 4, orange
    ) +
    path(
      'M152 336 A113 113 0 0 1 378 336',
      cream, 12
    ) +
    polygon([
      [184, 137], [215, 199], [280, 149], [258, 229],
      [333, 237], [264, 275], [279, 338], [211, 296],
      [165, 351], [169, 277], [102, 258], [169, 220]
    ], cream, outline, 3) +
    group(
      repeat(3, i =>
        path(
          `M49 ${365 + i * 13} ` +
          'q16 -20 32 0t32 0t32 0t32 0',
          outline, 4, NONE, 'stroke-linecap="round"'
        )
      ),
      'rotate(-12 112 375)'
    ) +
    group(
      repeat(3, i =>
        path(
          `M320 ${86 + i * 14} q16 -20 32 0t32 0t32 0t32 0`,
          cream, 5, NONE, 'stroke-linecap="round"'
        )
      ),
      'rotate(16 380 90)'
    ) +
    dots(348, 354, 5, 4, 17, 17, 3, outline) +
    circle(73, 78, 29, cream, outline, 4) +
    circle(73, 78, 12, pink) +
    cross(416, 245, 17, outline, 5) +
    diamond(242, 438, 13, pink, outline, 2.5) +
    polygon([[19, 122], [55, 132], [25, 168]], orange, outline, 3)
  );
}

function yellowVisual(p) {
  const ink = readable(p.bg, '#171719', 7);
  const blue = color(p.primary, '#1153C6');
  const red = color(p.accent, '#E32B24');
  const paper = '#FFFEF7';

  return (
    rect(70, 72, 372, 335, ink) +
    rect(52, 53, 372, 335, blue, ink, 5) +
    rect(30, 31, 372, 335, paper, ink, 5) +
    rect(48, 49, 336, 299, NONE, ink, 2) +
    polygon([
      [30, 31], [184, 31], [30, 184]
    ], p.bg, ink, 4) +
    repeat(6, i => {
      const a = 18 + i * 22;

      return line(
        31 + a, 33,
        33, 31 + a,
        ink, 6
      );
    }) +
    circle(250, 194, 96, red, ink, 5) +
    circle(250, 194, 64, p.bg, ink, 4) +
    polygon([
      [223, 151], [297, 194], [223, 237]
    ], ink) +
    repeat(3, i =>
      chevron(75 + i * 29, 286, 31, 37, 11, ink)
    ) +
    stripes(224, 299, 7, 27, 8, 8, ink) +
    rect(319, 369, 130, 39, red, ink, 4) +
    dots(70, 418, 8, 3, 14, 12, 2.7, ink) +
    cross(443, 32, 18, ink, 5)
  );
}

function coralVisual(p) {
  const coral = p.primary;
  const plum = p.alt;
  const soft = mix(p.bg, coral, 0.24);
  const pale = mix(p.bg, plum, 0.13);

  return (
    circle(244, 233, 210, pale) +
    rect(59, 92, 316, 59, soft, NONE, 0, 30) +
    rect(108, 174, 326, 59, coral, NONE, 0, 30) +
    rect(35, 256, 297, 59, plum, NONE, 0, 30) +
    rect(154, 338, 270, 59, soft, NONE, 0, 30) +
    circle(88, 121.5, 18, p.bg) +
    circle(404, 203.5, 18, p.bg) +
    circle(65, 285.5, 18, p.bg) +
    circle(394, 367.5, 18, p.bg) +
    path(
      'M49 389 H126 V323 H210 V252 H294 V180 H377 V99 H432',
      p.bg, 15, NONE,
      'stroke-linecap="round" stroke-linejoin="round"'
    ) +
    path(
      'M49 389 H126 V323 H210 V252 H294 V180 H377 V99 H432',
      p.ink, 4.5, NONE,
      'stroke-linecap="round" stroke-linejoin="round"'
    ) +
    [
      [126, 323], [210, 252], [294, 180], [377, 99]
    ].map(([x, y]) =>
      circle(x, y, 9, p.bg, p.ink, 3)
    ).join('') +
    arrow(399, 99, 437, 99, p.ink, 4, 15) +
    circle(62, 51, 11, coral) +
    circle(98, 51, 5.5, plum)
  );
}

function brutalistPoster(ctx) {
  const p = palette(ctx, true);

  let structure = '';
  let visual = '';
  let content = '';

  switch (ctx.styleKey) {
    case 'resume-wireframe-mono': {
      structure =
        rect(37, 33, 1526, 834, NONE, p.ink, 2, 14) +
        line(37, 104, 1563, 104, p.ink, 1.5) +
        repeat(3, i =>
          circle(
            78 + i * 25, 69, 6.5,
            i === 0 ? p.ink : NONE,
            p.ink, 1.5
          )
        ) +
        line(1480, 61, 1518, 61, p.ink, 1.5) +
        line(1480, 69, 1518, 69, p.ink, 1.5) +
        line(1480, 77, 1518, 77, p.ink, 1.5) +
        line(964, 182, 964, 744, p.rule, 1) +
        dots(111, 790, 15, 3, 15, 12, 1.8, p.rule);

      visual = wireframeVisual(p);

      content = coverWords(ctx, p, {
        x: 114, width: 788, centerY: 464,
        size: 90, marker: 'none'
      });

      break;
    }

    case 'creative-memphis-pop': {
      structure =
        polygon([[0, 0], [183, 0], [0, 134]], p.primary) +
        polygon([[1600, 900], [1404, 900], [1600, 765]], p.accent) +
        group(
          dots(101, 120, 7, 3, 18, 16, 2.8, p.ink),
          '',
          0.8
        ) +
        group(
          cross(875, 125, 18, p.ink, 5),
          'rotate(17 875 125)'
        ) +
        polygon([[82, 765], [135, 791], [82, 817]], NONE, p.key, 5) +
        repeat(3, i =>
          path(
            `M755 ${765 + i * 13}q15 -18 30 0t30 0t30 0t30 0`,
            p.alt, 4
          )
        );

      visual = memphisVisual(p);

      content = coverWords(ctx, p, {
        x: 110, width: 815, centerY: 451,
        size: 96, marker: 'square'
      });

      break;
    }

    case 'hr-talent-coral': {
      structure =
        rect(86, 83, 121, 19, p.primary, NONE, 0, 10) +
        rect(216, 83, 48, 19, p.alt, NONE, 0, 10) +
        rect(1352, 791, 151, 19, p.primary, NONE, 0, 10) +
        rect(1287, 791, 53, 19, p.alt, NONE, 0, 10) +
        circle(1494, 92, 17, NONE, p.alt, 3);

      visual = coralVisual(p);

      content = coverWords(ctx, p, {
        x: 112, width: 800, centerY: 449,
        size: 90, marker: 'line'
      });

      break;
    }

    default: {
      structure =
        rect(55, 56, 1502, 802, p.ink) +
        rect(40, 40, 1502, 802, p.bg, p.ink, 5) +
        rect(58, 58, 1466, 766, NONE, p.ink, 1.8) +
        stripes(112, 97, 8, 30, 9, 10, p.ink) +
        rect(1320, 91, 157, 35, p.primary, p.ink, 3) +
        repeat(4, i => chevron(112 + i * 31, 757, 27, 35, 9, p.ink)) +
        dots(826, 760, 6, 3, 15, 13, 2.8, p.ink);

      visual = yellowVisual(p);

      content = coverWords(ctx, p, {
        x: 113, width: 793, centerY: 450,
        size: 94, marker: 'square'
      });
    }
  }

  return canvas(
    p.bg,
    structure +
    translate(990, 211, visual) +
    content
  );
}

// -----------------------------------------------------------------------------
// 封面二：粉笔黑板、复古报刊、节气、咖啡
// -----------------------------------------------------------------------------

function chalkVisual(p) {
  const chalk = p.ink;
  const gold = readable(p.bg, '#E8C378', 3);
  const faint = mix(p.bg, chalk, 0.4);

  return (
    group(
      repeat(7, i =>
        line(57 + i * 58, 54, 57 + i * 58, 421, faint, 0.8)
      ) +
      repeat(7, i =>
        line(48, 63 + i * 56, 434, 63 + i * 56, faint, 0.8)
      ),
      '',
      0.32
    ) +
    arrow(39, 354, 449, 354, chalk, 2, 13) +
    arrow(117, 426, 117, 43, chalk, 2, 13) +
    repeat(6, i =>
      line(156 + i * 46, 348, 156 + i * 46, 360, chalk, 1.5)
    ) +
    repeat(5, i =>
      line(111, 79 + i * 54, 123, 79 + i * 54, chalk, 1.5)
    ) +
    path(
      'M53 109 Q146 438 239 283 T425 104',
      gold, 4, NONE,
      'stroke-linecap="round"'
    ) +
    path(
      'M54 111 Q148 436 240 285 T426 106',
      gold, 1.2, NONE,
      'opacity="0.5"'
    ) +
    circle(270, 231, 134, NONE, chalk, 2.1, 'stroke-dasharray="8 5"') +
    ellipse(269, 232, 136, 133, NONE, chalk, 1, 'opacity="0.55"') +
    line(269, 103, 192, 346, chalk, 5, 'stroke-linecap="round"') +
    line(269, 103, 356, 346, chalk, 5, 'stroke-linecap="round"') +
    line(192, 346, 183, 370, chalk, 2.5) +
    polygon([[350, 342], [362, 339], [367, 370]], gold, chalk, 1) +
    line(218, 254, 325, 254, chalk, 2.5) +
    circle(269, 103, 16, p.bg, chalk, 3) +
    circle(269, 103, 5, gold) +
    rect(263, 64, 12, 22, NONE, chalk, 2.5, 3) +
    arc(270, 231, 154, 13, 86, gold, 2.3) +
    cross(269, 231, 8, chalk, 1.7) +
    circle(400, 77, 13, NONE, gold, 2.5) +
    cross(413, 399, 12, chalk, 2)
  );
}

function cornerRosette(x, y, p) {
  const red = readable(p.bg, '#B32C36', 3);

  return translate(
    x, y,
    circle(0, 0, 22, p.bg, p.ink, 2) +
    circle(0, 0, 17, red, p.ink, 1) +
    repeat(8, i => {
      const [cx, cy] = polar(0, 0, 10, i * 45);
      return circle(cx, cy, 2.4, p.bg);
    }) +
    diamond(0, 0, 5, p.bg)
  );
}

function newspaperVisual(p) {
  const navy = readable(p.bg, p.primary, 4.5);
  const red = readable(p.bg, '#B62F38', 3);

  return (
    rect(43, 28, 393, 421, NONE, navy, 2.5) +
    rect(53, 38, 373, 401, NONE, navy, 1) +
    horizontalRule(78, 75, 322, navy, 5, 2, 0.8) +
    horizontalRule(78, 391, 322, navy, 5, 0.8, 2) +
    circle(239, 228, 139, NONE, navy, 2) +
    circle(239, 228, 130, NONE, navy, 1.2) +
    circle(239, 228, 112, NONE, navy, 1, 'stroke-dasharray="2 5"') +
    repeat(40, i => {
      const a = polar(239, 228, 118, i * 9);
      const b = polar(239, 228, 126, i * 9);

      return line(a[0], a[1], b[0], b[1], navy, 1);
    }) +
    polygon([
      [143, 196], [239, 136], [335, 196]
    ], NONE, navy, 3) +
    polygon([
      [165, 188], [239, 150], [313, 188]
    ], NONE, navy, 1.5) +
    circle(239, 174, 8, red) +
    rect(144, 198, 190, 10, NONE, navy, 2) +
    repeat(5, i => {
      const x = 158 + i * 36;

      return (
        rect(x, 213, 17, 72, NONE, navy, 1.8) +
        line(x + 5, 216, x + 5, 282, navy, 0.8) +
        line(x + 12, 216, x + 12, 282, navy, 0.8) +
        rect(x - 3, 209, 23, 5, navy) +
        rect(x - 3, 284, 23, 5, navy)
      );
    }) +
    rect(144, 292, 190, 8, navy) +
    rect(132, 304, 214, 6, navy) +
    circle(239, 352, 18, red, navy, 1.5) +
    diamond(239, 352, 8, p.bg) +
    repeat(4, i =>
      cornerRosette(
        i % 2 ? 431 : 48,
        i < 2 ? 33 : 444,
        p
      )
    )
  );
}

function wheatStem(x, y, length, angle, ink, fill) {
  const content =
    path(
      `M0 0 Q-9 ${-length * 0.49} 0 ${-length}`,
      ink, 2.3, NONE,
      'stroke-linecap="round"'
    ) +
    repeat(7, i => {
      const yy = -length + 17 + i * 15;
      const side = i % 2 ? 1 : -1;

      return (
        path(
          `M0 ${yy + 10} ` +
          `Q${side * 28} ${yy + 2} ${side * 27} ${yy - 22} ` +
          `Q${side * 4} ${yy - 17} 0 ${yy + 10}Z`,
          ink, 1.3, fill
        ) +
        line(
          side * 20, yy - 10,
          side * 33, yy - 35,
          ink, 1
        )
      );
    }) +
    path(
      `M-4 ${-length + 9} Q-13 ${-length - 18} 0 ${-length - 34} ` +
      `Q12 ${-length - 12} -4 ${-length + 9}Z`,
      ink, 1.3, fill
    );

  return group(content, `translate(${x} ${y}) rotate(${angle})`);
}

function autumnVisual(p) {
  const gold = readable(p.bg, '#B37932', 3);
  const rust = readable(p.bg, '#AD5026', 3);
  const pale = mix(p.bg, gold, 0.22);

  return (
    circle(240, 233, 202, pale) +
    circle(240, 233, 202, NONE, gold, 2.2) +
    circle(240, 233, 189, NONE, gold, 0.9) +
    circle(287, 154, 78, mix(p.bg, rust, 0.67)) +
    line(108, 332, 366, 332, gold, 1.2) +
    line(133, 344, 341, 344, gold, 0.8) +
    path(
      'M69 282 Q135 221 193 270 T313 267 T414 265',
      gold, 1.5
    ) +
    path(
      'M86 301 Q160 243 221 293 T390 290',
      gold, 1
    ) +
    wheatStem(190, 413, 244, -19, gold, mix(p.bg, gold, 0.45)) +
    wheatStem(226, 426, 286, -5, rust, mix(p.bg, rust, 0.32)) +
    wheatStem(272, 417, 231, 19, gold, mix(p.bg, gold, 0.5)) +
    arc(240, 233, 214, 211, 299, rust, 2.8) +
    circle(385, 80, 5, rust) +
    diamond(423, 154, 6, gold)
  );
}

function latteVisual(p) {
  const coffee = readable(p.bg, p.primary, 4);
  const caramel = readable(p.bg, p.accent, 3);
  const cream = mix(p.bg, WHITE, 0.42);
  const tint = mix(p.bg, caramel, 0.15);

  return (
    path(
      'M66 435 V210 A174 174 0 0 1 414 210 V435 Z',
      coffee, 3, tint
    ) +
    path(
      'M81 420 V210 A159 159 0 0 1 399 210 V420 Z',
      caramel, 1.5
    ) +
    line(240, 37, 240, 150, caramel, 1.2) +
    line(100, 173, 380, 173, caramel, 1.2) +
    circle(240, 173, 5, coffee) +
    ellipse(240, 363, 137, 27, cream, coffee, 2.5) +
    ellipse(240, 357, 111, 16, NONE, caramel, 1.3) +
    path(
      'M136 243 Q141 335 202 345 H269 Q329 334 332 243 Z',
      coffee, 3.8, cream,
      'stroke-linejoin="round"'
    ) +
    path(
      'M332 256 Q397 240 377 292 Q365 319 321 309',
      coffee, 5, NONE, 'stroke-linecap="round"'
    ) +
    ellipse(234, 243, 98, 24, cream, coffee, 3.5) +
    ellipse(234, 244, 83, 16, caramel) +
    path(
      'M204 245 C214 225 228 243 234 244 C246 226 270 237 263 246 ' +
      'Q249 256 234 257 Q218 255 204 245Z',
      NONE, 0, cream
    ) +
    repeat(3, i => {
      const x = 199 + i * 35;

      return path(
        `M${x} 207 C${x - 27} 190 ${x + 22} 170 ${x} 147`,
        coffee, 2.7, NONE,
        'stroke-linecap="round"'
      );
    }) +
    line(66, 435, 414, 435, coffee, 5) +
    circle(100, 78, 8, caramel) +
    circle(377, 82, 4, coffee)
  );
}

function chalkboardFrame(ctx) {
  const p = palette(ctx, true);

  let structure = '';
  let visual = '';
  let words = '';

  switch (ctx.styleKey) {
    case 'edu-chalkboard-classic': {
      structure =
        chalkTexture(p, true) +
        rect(
          41, 42, 1518, 816,
          NONE, p.ink, 2.4, 3,
          'stroke-dasharray="15 7" opacity="0.82"'
        ) +
        rect(
          53, 54, 1494, 792,
          NONE, p.ink, 1.2, 3,
          'stroke-dasharray="4 7" opacity="0.62"'
        ) +
        path(
          'M91 771 Q229 764 371 773',
          p.ink, 2, NONE,
          'opacity="0.4" stroke-linecap="round"'
        ) +
        group(
          rect(1320, 794, 97, 11, p.ink, NONE, 0, 4) +
          rect(1432, 794, 54, 11, p.alt, NONE, 0, 4),
          'rotate(-3 1400 800)'
        );

      visual = chalkVisual(p);

      words = coverWords(ctx, p, {
        x: 117, width: 797, centerY: 451,
        size: 90, weight: 700, marker: 'line'
      });

      break;
    }

    case 'retro-newspaper-navy': {
      structure =
        newspaperTexture(p, false) +
        doubleFrame(p, 35, 11, 3.5, 1.3) +
        horizontalRule(82, 99, 1436, p.ink, 8, 2.5, 1) +
        horizontalRule(82, 783, 1436, p.ink, 8, 1, 2.5) +
        line(961, 141, 961, 750, p.rule, 1) +
        line(969, 141, 969, 750, p.rule, 0.8) +
        repeat(4, i =>
          cornerRosette(
            i % 2 ? 1559 : 41,
            i < 2 ? 41 : 859,
            p
          )
        ) +
        diamond(800, 103, 12, p.bg, p.ink, 1.5) +
        diamond(800, 103, 5, p.alt);

      visual = newspaperVisual(p);

      words = coverWords(ctx, p, {
        x: 115, width: 787, centerY: 448,
        size: 88, weight: 800, marker: 'diamond'
      });

      break;
    }

    case 'culture-solar-autumn': {
      structure =
        rect(46, 46, 1508, 808, NONE, p.key, 1.5) +
        rect(58, 58, 1484, 784, NONE, p.rule, 0.7) +
        repeat(4, i => {
          const x = i % 2 ? 1503 : 97;
          const y = i < 2 ? 97 : 803;

          return (
            circle(x, y, 13, NONE, p.alt, 1.4) +
            diamond(x, y, 5, p.alt)
          );
        }) +
        line(940, 174, 940, 726, p.rule, 0.8);

      visual = autumnVisual(p);

      words = coverWords(ctx, p, {
        x: 131, width: 750, centerY: 450,
        size: 90, weight: 700, marker: 'diamond'
      });

      break;
    }

    default: {
      const wood = readable(p.bg, p.primary, 3);
      const caramel = mix(p.bg, p.accent, 0.7);

      structure =
        rect(0, 0, W, 15, wood) +
        rect(0, 15, W, 6, caramel) +
        rect(0, 830, W, 70, wood) +
        rect(0, 807, W, 23, caramel) +
        rect(53, 59, 1494, 704, NONE, p.rule, 1.2) +
        line(947, 150, 947, 677, p.rule, 1) +
        repeat(3, i =>
          circle(108 + i * 21, 107, 4.5, i === 1 ? p.alt : p.key)
        );

      visual = latteVisual(p);

      words = coverWords(ctx, p, {
        x: 117, width: 778, centerY: 414,
        size: 88, weight: 700, marker: 'line'
      });
    }
  }

  const visualY = ctx.styleKey === 'lifestyle-cafe-latte' ? 171 : 210;

  return canvas(
    p.bg,
    structure +
    translate(993, visualY, visual) +
    words
  );
}

// -----------------------------------------------------------------------------
// 封面三：杂志报头、建筑、法务、品牌、ESG
// -----------------------------------------------------------------------------

function espressoVisual(p) {
  const brown = p.key;
  const gold = p.alt;
  const cream = mix(p.bg, brown, 0.12);

  return (
    circle(239, 214, 183, cream) +
    circle(239, 214, 183, NONE, brown, 1.7) +
    circle(179, 260, 125, NONE, brown, 2) +
    circle(298, 159, 106, NONE, gold, 2.2) +
    circle(298, 159, 84, mix(p.bg, gold, 0.26)) +
    circle(298, 159, 66, NONE, gold, 1) +
    path(
      'M46 394 H123 V335 H205 V276 H284 V217 H365 V158 H431',
      brown, 4, NONE,
      'stroke-linejoin="miter"'
    ) +
    path(
      'M46 408 H137 V349 H219 V290 H298 V231 H379 V172 H431',
      gold, 1.5
    ) +
    repeat(5, i =>
      circle(123 + i * 60, 335 - i * 44, 3.5, brown)
    ) +
    line(46, 430, 437, 430, brown, 1.6) +
    line(46, 438, 437, 438, gold, 0.9) +
    diamond(69, 87, 10, gold)
  );
}

function botanicalVisual(p) {
  const green = p.key;
  const leaf = p.alt;
  const pale = mix(p.bg, green, 0.12);

  const leftLeaf =
    path(
      'M235 329 C118 319 70 211 101 108 ' +
      'C206 115 258 213 235 329Z',
      green, 3, pale
    ) +
    path(
      'M235 329 Q183 198 101 108',
      green, 2.7
    ) +
    repeat(5, i => {
      const x = 134 + i * 18;
      const y = 157 + i * 29;

      return (
        line(x, y, x - 30, y + 3, green, 1.25) +
        line(x, y, x + 6, y - 34, green, 1.25)
      );
    });

  return (
    circle(240, 237, 205, NONE, green, 2) +
    circle(240, 237, 192, NONE, green, 1, 'stroke-dasharray="2 8"') +
    arc(240, 237, 217, 196, 310, leaf, 5) +
    arc(240, 237, 217, 16, 130, leaf, 5) +
    leftLeaf +
    group(leftLeaf, 'translate(480 0) scale(-1 1)') +
    path(
      'M240 378 V241',
      green, 4, NONE, 'stroke-linecap="round"'
    ) +
    circle(240, 119, 22, leaf) +
    circle(240, 119, 34, NONE, leaf, 1.2) +
    path(
      'M173 379 Q240 350 307 379',
      green, 2
    ) +
    circle(240, 442, 5, green) +
    circle(240, 32, 5, green)
  );
}

function legalVisual(p) {
  const bronze = readable(p.bg, p.primary, 4.5);
  const bright = readable(p.bg, p.accent, 4.5);

  function pan(cx) {
    return (
      line(cx, 155, cx - 73, 284, bronze, 1.8) +
      line(cx, 155, cx + 73, 284, bronze, 1.8) +
      line(cx, 155, cx, 284, bronze, 1, 'opacity="0.6"') +
      path(
        `M${cx - 73} 284 Q${cx} 375 ${cx + 73} 284Z`,
        bronze, 2.7, mix(p.bg, bronze, 0.09)
      ) +
      line(cx - 81, 284, cx + 81, 284, bright, 3) +
      circle(cx, 155, 5, bright)
    );
  }

  return (
    circle(240, 235, 209, NONE, bronze, 1.2, 'opacity="0.45"') +
    circle(240, 235, 196, NONE, bronze, 0.7, 'opacity="0.3"') +
    line(240, 60, 240, 381, bronze, 5) +
    line(231, 175, 231, 370, bronze, 1) +
    line(249, 175, 249, 370, bronze, 1) +
    diamond(240, 70, 20, NONE, bright, 2.5) +
    circle(240, 132, 22, p.bg, bright, 3) +
    circle(240, 132, 6, bright) +
    path(
      'M77 149 Q157 126 218 132 M262 132 Q323 126 403 149',
      bronze, 3.5
    ) +
    line(82, 155, 398, 155, bronze, 1.5) +
    pan(111) +
    pan(369) +
    path(
      'M240 340 Q230 379 185 387 H295 Q250 379 240 340Z',
      bronze, 2.4, mix(p.bg, bronze, 0.13)
    ) +
    rect(158, 388, 164, 13, NONE, bronze, 2.2) +
    line(137, 410, 343, 410, bright, 2.5) +
    cross(240, 33, 6, bright, 1.5)
  );
}

function tangerineVisual(p) {
  const orange = color(p.primary, '#F45B16');
  const ink = p.ink;

  return (
    rect(40, 40, 400, 400, NONE, p.rule, 0.9) +
    line(240, 16, 240, 464, p.rule, 1, 'stroke-dasharray="5 8"') +
    line(16, 240, 464, 240, p.rule, 1, 'stroke-dasharray="5 8"') +
    circle(240, 240, 177, NONE, orange, 68) +
    circle(240, 240, 212, NONE, ink, 1.4) +
    circle(240, 240, 142, NONE, ink, 1.1) +
    circle(240, 240, 10, orange) +
    cross(240, 240, 26, ink, 2.5) +
    repeat(4, i => {
      const x = i % 2 ? 440 : 40;
      const y = i < 2 ? 40 : 440;

      return cross(x, y, 17, ink, 2.3);
    }) +
    repeat(4, i => {
      const [x, y] = polar(240, 240, 222, i * 90);
      return circle(x, y, 4.5, ink);
    }) +
    line(301, 177, 431, 47, ink, 2) +
    rect(425, 41, 12, 12, ink)
  );
}

function architectureVisual(p) {
  const ink = p.ink;
  const detail = p.key;
  const warm = p.alt;

  const axes =
    repeat(5, i => {
      const x = 69 + i * 84;

      return (
        line(x, 27, x, 433, p.rule, 0.9, 'stroke-dasharray="9 6"') +
        circle(x, 27, 7, p.bg, detail, 1.2)
      );
    }) +
    repeat(5, i => {
      const y = 60 + i * 82;

      return (
        line(30, y, 449, y, p.rule, 0.9, 'stroke-dasharray="9 6"') +
        circle(449, y, 7, p.bg, detail, 1.2)
      );
    });

  const plan =
    path(
      'M69 60H321V142H405V388H69Z',
      ink, 5, mix(p.bg, detail, 0.055)
    ) +
    path(
      'M80 71H310V153H394V377H80Z',
      ink, 1.5
    ) +
    path(
      'M153 71V142H237 M237 71V204 M237 246V377 ' +
      'M80 224H153 M195 224H310 M352 224H394 ' +
      'M153 224V306H237 M321 224V377',
      ink, 3.7
    ) +
    path(
      'M153 224V182 A42 42 0 0 1 195 224',
      detail, 1.3
    ) +
    path(
      'M237 204H279 A42 42 0 0 1 237 246',
      detail, 1.3
    ) +
    path(
      'M310 224V182 A42 42 0 0 1 352 224',
      detail, 1.3
    ) +
    repeat(6, i =>
      line(253, 284 + i * 13, 305, 284 + i * 13, detail, 1.4)
    ) +
    rect(253, 271, 52, 91, NONE, detail, 1.5) +
    arrow(279, 350, 279, 278, detail, 1.2, 7) +
    rect(96, 90, 41, 74, NONE, warm, 1.5) +
    rect(96, 248, 41, 42, NONE, warm, 1.5) +
    rect(337, 245, 42, 110, NONE, warm, 1.5) +
    line(69, 409, 405, 409, ink, 1.2) +
    repeat(5, i => {
      const x = 69 + i * 84;

      return line(x - 5, 415, x + 5, 403, ink, 1.5);
    });

  const scale =
    repeat(8, i =>
      rect(
        69 + i * 28, 439,
        28, 10,
        i % 2 ? p.bg : ink,
        ink, 1
      )
    ) +
    line(350, 446, 406, 446, ink, 1.5) +
    diamond(378, 446, 7, warm);

  return axes + plan + scale;
}

function editorialMasthead(ctx) {
  const p = palette(ctx, true);

  let visual;
  let titleWeight = 700;
  let titleSize = 90;
  let marker = 'diamond';

  switch (ctx.styleKey) {
    case 'esg-botanical-green':
      visual = botanicalVisual(p);
      break;

    case 'legal-bronze-charcoal':
      visual = legalVisual(p);
      titleSize = 88;
      break;

    case 'editorial-tangerine-mag':
      visual = tangerineVisual(p);
      titleWeight = 800;
      titleSize = 96;
      marker = 'line';
      break;

    case 'arch-sandstone-portfolio':
      visual = architectureVisual(p);
      titleWeight = 600;
      titleSize = 88;
      marker = 'none';
      break;

    default:
      visual = espressoVisual(p);
  }

  if (ctx.styleKey === 'bp-warm-espresso') {
    const structureLeftVisual =
      horizontalRule(88, 78, 1424, p.ink, 9, 2.2, 0.9) +
      rect(1450, 68, 62, 10, p.key) +
      diamond(96, 82.5, 6, p.alt) +
      line(640, 151, 640, 749, p.rule, 0.9) +
      line(88, 808, 1512, 808, p.rule, 1) +
      line(1378, 808, 1512, 808, p.key, 3.5);

    const rightWords = coverWords(ctx, p, {
      x: 696,
      width: 790,
      centerY: 450,
      size: titleSize,
      weight: titleWeight,
      marker
    });

    return canvas(
      p.bg,
      structureLeftVisual +
      translate(106, 207, visual) +
      rightWords
    );
  }

  const structure =
    horizontalRule(88, 78, 1424, p.ink, 9, 2.2, 0.9) +
    rect(88, 68, 62, 10, p.key) +
    diamond(1504, 82.5, 6, p.alt) +
    line(953, 151, 953, 749, p.rule, 0.9) +
    line(88, 808, 1512, 808, p.rule, 1) +
    line(88, 808, 222, 808, p.key, 3.5);

  const words = coverWords(ctx, p, {
    x: 103,
    width: 790,
    centerY: 450,
    size: titleSize,
    weight: titleWeight,
    marker
  });

  return canvas(
    p.bg,
    structure +
    translate(994, 207, visual) +
    words
  );
}

// -----------------------------------------------------------------------------
// 封面四：智驾仪表、酸性赛博、融资增长
// -----------------------------------------------------------------------------

function hudRings(p) {
  const dim = mix(p.bg, p.key, 0.33);
  const mid = mix(p.bg, p.key, 0.65);

  return (
    circle(240, 240, 215, NONE, dim, 1) +
    circle(240, 240, 206, NONE, dim, 1, 'stroke-dasharray="2 7"') +
    arc(240, 240, 190, 132, 408, dim, 12) +
    arc(240, 240, 190, 132, 332, p.key, 9) +
    arc(240, 240, 190, 339, 371, p.alt, 9) +
    arc(240, 240, 174, 132, 408, mid, 1.4) +
    ticks(240, 240, 166, 132, 408, 61, p.key, {
      majorEvery: 5,
      majorLength: 22,
      minorLength: 8,
      majorWidth: 2.8,
      minorWidth: 1.25
    }) +
    arc(240, 240, 135, 142, 395, dim, 1.2) +
    arc(240, 240, 122, 150, 380, mid, 1.4, 'stroke-dasharray="4 6"') +
    repeat(8, i => {
      const [x, y] = polar(240, 240, 215, i * 45);

      return circle(x, y, 3.5, i % 2 ? p.key : p.alt);
    })
  );
}

function evVisual(p) {
  const thin = mix(p.bg, p.key, 0.47);

  const scan =
    repeat(13, i => {
      const [x, y] = polar(240, 240, 115, 274 + i * 4.5);

      return line(
        240, 240, x, y,
        p.key, 2.2,
        `opacity="${round(0.05 + i * 0.035)}"`
      );
    }) +
    polygon([
      [240, 240], [250, 126], [322, 158]
    ], p.key, NONE, 0, 'opacity="0.10"');

  return (
    hudRings(p) +
    circle(240, 240, 96, NONE, thin, 1) +
    circle(240, 240, 63, NONE, thin, 1) +
    circle(240, 240, 31, NONE, thin, 1) +
    line(120, 240, 360, 240, thin, 1) +
    line(240, 120, 240, 360, thin, 1) +
    scan +
    line(240, 240, 325, 157, p.key, 2.5) +
    line(240, 240, 373, 161, p.key, 8, 'opacity="0.13"') +
    polygon([
      [231, 230], [375, 158], [248, 250]
    ], p.alt) +
    circle(240, 240, 19, p.bg, p.key, 3) +
    circle(240, 240, 7, p.key) +
    circle(290, 209, 5, p.alt) +
    circle(290, 209, 12, NONE, p.alt, 1.5) +
    circle(191, 266, 4, p.key) +
    circle(191, 266, 10, NONE, p.key, 1.2) +
    repeat(11, i =>
      polygon([
        [132 + i * 20, 387],
        [140 + i * 20, 372],
        [152 + i * 20, 372],
        [144 + i * 20, 387]
      ], i < 8 ? p.key : thin)
    ) +
    line(158, 403, 322, 403, thin, 1.5)
  );
}

function sinePath(x, y, width, amplitude, cycles, phase = 0) {
  const segments = 180;

  return repeat(segments + 1, i => {
    const t = i / segments;
    const xx = round(x + t * width);
    const yy = round(y + Math.sin(t * Math.PI * 2 * cycles + phase) * amplitude);

    return `${i === 0 ? 'M' : 'L'}${xx} ${yy}`;
  });
}

function acidVisual(p) {
  const neon = readable(p.bg, p.primary, 4.5);
  const lime = readable(p.bg, p.accent, 4.5);
  const dim = mix(p.bg, neon, 0.34);

  const wave = sinePath(48, 242, 384, 59, 3.35, 0.25);
  const second = sinePath(48, 242, 384, 35, 3.35, 1.1);

  return (
    rect(24, 41, 432, 398, NONE, dim, 1.5) +
    circle(240, 240, 193, NONE, dim, 1.5) +
    circle(240, 240, 150, NONE, dim, 1.5, 'stroke-dasharray="4 8"') +
    arc(240, 240, 181, 185, 308, neon, 6) +
    arc(240, 240, 181, 321, 388, lime, 6) +
    arc(240, 240, 181, 42, 152, neon, 2) +
    ticks(240, 240, 165, 0, 355, 72, neon, {
      majorEvery: 6,
      majorLength: 14,
      minorLength: 4,
      majorWidth: 2,
      minorWidth: 1
    }) +
    group(
      repeat(13, i =>
        line(48 + i * 32, 151, 48 + i * 32, 329, dim, 0.8)
      ) +
      repeat(6, i =>
        line(48, 160 + i * 32, 432, 160 + i * 32, dim, 0.8)
      ),
      '',
      0.6
    ) +
    line(43, 242, 437, 242, neon, 1.2, 'stroke-dasharray="6 6"') +
    path(second, lime, 1.8, NONE, 'opacity="0.65"') +
    path(wave, neon, 13, NONE, 'opacity="0.11"') +
    path(wave, neon, 7, NONE, 'opacity="0.18"') +
    path(wave, neon, 3.6, NONE, 'stroke-linecap="round"') +
    repeat(31, i => {
      const h = i % 5 === 0 ? 22 : i % 2 ? 8 : 13;
      const x = 60 + i * 12;

      return rect(x, 403 - h, 4, h, i < 23 ? neon : dim);
    }) +
    repeat(4, i =>
      cross(i % 2 ? 456 : 24, i < 2 ? 41 : 439, 10, neon, 2)
    ) +
    repeat(4, i =>
      chevron(39 + i * 20, 57, 18, 24, 6, neon)
    ) +
    dots(384, 61, 5, 3, 11, 10, 2.3, lime)
  );
}

function ventureVisual(p) {
  const orange = readable(p.bg, p.primary, 4.5);
  const gold = readable(p.bg, p.accent, 4.5);
  const dim = mix(p.bg, orange, 0.34);

  const curvePoint = t => [
    round(54 + 368 * t),
    round(384 - 302 * t * t)
  ];

  const curve = repeat(91, i => {
    const [x, y] = curvePoint(i / 90);
    return `${i ? 'L' : 'M'}${x} ${y}`;
  });

  const milestones = [0.16, 0.38, 0.60, 0.80, 0.95];
  const pillarHeights = [82, 134, 198, 272, 354];

  return (
    rect(26, 36, 434, 412, mix(p.bg, orange, 0.035), dim, 1.4) +
    repeat(5, i =>
      line(46, 98 + i * 72, 444, 98 + i * 72, dim, 1, 'stroke-dasharray="4 7"')
    ) +
    pillarHeights.map((h, i) => {
      const px = 64 + i * 74;
      const py = 408 - h;
      const fill = mix(p.bg, i === 4 ? gold : orange, 0.14 + i * 0.065);
      const cap = i >= 3 ? gold : orange;

      return (
        rect(px, py, 52, h, fill, cap, 1.8) +
        rect(px, py, 52, 9, cap) +
        line(px + 26, py + 22, px + 26, 396, cap, 1, 'opacity="0.35"')
      );
    }).join('') +
    arrow(42, 408, 448, 408, orange, 2.2, 11) +
    arrow(42, 418, 42, 62, dim, 1.8, 10) +
    path(curve, orange, 16, NONE, 'opacity="0.14"') +
    path(curve, orange, 8, NONE, 'opacity="0.25"') +
    path(curve, gold, 4.2, NONE, 'stroke-linecap="round"') +
    milestones.map((t, i) => {
      const [x, y] = curvePoint(t);

      return (
        diamond(x, y, 13, p.bg, i > 2 ? gold : orange, 2.4) +
        diamond(x, y, 5.5, i > 2 ? gold : orange)
      );
    }).join('') +
    polygon([
      [432, 62], [420, 100], [401, 86]
    ], gold) +
    repeat(6, i =>
      rect(276 + i * 26, 428, 18, 5, i < 5 ? orange : dim)
    )
  );
}

function acidPanoramicStage(p) {
  const neon = readable(p.bg, p.primary, 4.5);
  const lime = readable(p.bg, p.accent, 4.5);
  const dim = mix(p.bg, neon, 0.32);

  const waveMain = sinePath(122, 626, 1356, 82, 5.5, 0.25);
  const waveSub = sinePath(122, 626, 1356, 46, 5.5, 1.35);
  const waveHarmonic = sinePath(122, 626, 1356, 22, 11, 0.7);

  return (
    rect(96, 474, 1408, 304, mix(p.bg, neon, 0.04), dim, 1.6) +
    repeat(21, i =>
      line(122 + i * 67.8, 492, 122 + i * 67.8, 756, dim, 0.8, 'opacity="0.55"')
    ) +
    repeat(5, i =>
      line(122, 514 + i * 56, 1478, 514 + i * 56, dim, 0.8, 'opacity="0.55"')
    ) +
    line(110, 626, 1490, 626, neon, 1.3, 'stroke-dasharray="8 7"') +
    path(waveHarmonic, dim, 1.4, NONE, 'opacity="0.7"') +
    path(waveSub, lime, 2.2, NONE, 'opacity="0.72"') +
    path(waveMain, neon, 15, NONE, 'opacity="0.12"') +
    path(waveMain, neon, 7.5, NONE, 'opacity="0.22"') +
    path(waveMain, neon, 3.8, NONE, 'stroke-linecap="round"') +
    repeat(68, i => {
      const h = i % 7 === 0 ? 34 : i % 3 === 0 ? 20 : 10;
      const x = 122 + i * 20;

      return rect(x, 766 - h, 7, h, i % 5 === 0 ? lime : i < 52 ? neon : dim);
    }) +
    repeat(4, i =>
      cross(i % 2 ? 1504 : 96, i < 2 ? 474 : 778, 12, neon, 2.2)
    ) +
    repeat(5, i =>
      chevron(116 + i * 24, 492, 18, 22, 5.5, neon)
    ) +
    dots(1384, 494, 6, 3, 14, 11, 2.4, lime)
  );
}

function speedArcHud(ctx) {
  const p = palette(ctx, true);
  const dim = mix(p.bg, p.key, 0.42);

  if (ctx.styleKey === 'creative-acid-cyber') {
    const acidStructure =
      cyberTexture(p) +
      line(96, 86, 1504, 86, p.key, 3) +
      line(96, 98, 1504, 98, dim, 1) +
      repeat(8, i => rect(96 + i * 22, 62, i < 5 ? 14 : 8, 8, i < 5 ? p.key : p.alt)) +
      repeat(5, i => chevron(1372 + i * 24, 58, 18, 20, 5, p.alt)) +
      acidPanoramicStage(p) +
      line(96, 816, 1504, 816, dim, 1.4) +
      line(96, 816, 468, 816, p.key, 4);

    const acidWords = coverWords(ctx, p, {
      x: 150,
      width: 1300,
      centerY: 284,
      maxHeight: 280,
      size: 90,
      weight: 800,
      align: 'center',
      marker: 'none'
    });

    return canvas(p.bg, acidStructure + acidWords);
  }

  if (ctx.styleKey === 'bp-venture-obsidian') {
    const ventureStructure =
      cyberTexture(p) +
      rect(0, 0, 22, H, p.key) +
      rect(22, 0, 7, H, p.alt) +
      line(84, 82, 1516, 82, dim, 1.4) +
      line(84, 82, 340, 82, p.key, 4) +
      line(84, 818, 1516, 818, dim, 1.4) +
      line(1240, 818, 1516, 818, p.alt, 4) +
      repeat(5, i => chevron(1364 + i * 26, 62, 18, 20, 5.5, p.key)) +
      line(946, 148, 946, 752, dim, 1.2);

    const ventureWords = coverWords(ctx, p, {
      x: 108,
      width: 790,
      centerY: 452,
      size: 92,
      weight: 800,
      marker: 'square'
    });

    return canvas(
      p.bg,
      ventureStructure +
      translate(988, 206, ventureVisual(p)) +
      ventureWords
    );
  }

  const visual = evVisual(p);

  const structure =
    cyberTexture(p) +
    rect(78, 81, 1444, 738, NONE, dim, 1) +
    path(
      'M78 155V81H238 M1362 81H1522V155 ' +
      'M78 745V819H238 M1362 819H1522V745',
      p.key, 3
    ) +
    line(946, 156, 946, 744, dim, 1, 'stroke-dasharray="8 8"') +
    repeat(6, i =>
      rect(114 + i * 20, 120, i < 4 ? 13 : 7, 4, p.key)
    ) +
    repeat(4, i =>
      chevron(1388 + i * 23, 764, 20, 24, 6, p.key)
    ) +
    line(114, 774, 626, 774, dim, 1.5) +
    line(114, 774, 263, 774, p.key, 4);

  const words = coverWords(ctx, p, {
    x: 120,
    width: 778,
    centerY: 453,
    size: 92,
    weight: 800,
    marker: 'hud'
  });

  return canvas(
    p.bg,
    structure +
    translate(990, 210, visual) +
    words
  );
}

export const COVER_RENDERERS_V8 = {
  'brutalist-poster': brutalistPoster,
  'chalkboard-frame': chalkboardFrame,
  'editorial-masthead': editorialMasthead,
  'speed-arc-hud': speedArcHud
};

// -----------------------------------------------------------------------------
// 目录一：错位硬阴影横条
// -----------------------------------------------------------------------------

function brutalistStackedBlocks(ctx) {
  const p = palette(ctx);

  const edge = p.ink;
  const titleColor = readable(p.bg, p.ink, 7);

  const title =
    line(92, 131, 351, 131, edge, 3) +
    line(92, 762, 351, 762, edge, 3) +
    rect(104, 159, 36, 12, p.key) +
    rect(150, 159, 16, 12, p.alt) +
    `<text x="223" y="451" fill="${titleColor}" ` +
    `font-family="${fontFamily(ctx, 'title')}" ` +
    'font-size="108px" font-weight="900" text-anchor="middle" ' +
    'writing-mode="vertical-rl" style="text-orientation:upright;">目录</text>' +
    repeat(3, i => chevron(153 + i * 46, 661, 40, 46, 12, edge));

  const rows = repeat(4, i => {
    const x = 419 + (i % 2 ? 54 : 0);
    const y = 122 + i * 165;
    const w = 1031;
    const h = 123;

    const fill = i % 2
      ? color(ctx.colors?.cardBg, p.card, p.bg)
      : mix(p.bg, WHITE, p.dark ? 0.08 : 0.83);

    const tagFill = i % 2 ? p.accent : p.primary;
    const tagInk = readable(tagFill, p.bg, 4.5);
    const itemInk = readable(fill, p.ink, 4.5);

    return (
      hardCard(x, y, w, h, fill, edge, 8, 3) +
      rect(x, y, 158, h, tagFill, edge, 3) +
      numberBox(ctx, serial(i), x + 8, y + 7, 142, 106, 52, tagInk, 44) +
      tocItem(ctx, i, x + 190, y + 15, w - 310, 93, itemInk, {
        size: 32,
        weight: 800
      }) +
      line(x + w - 97, y + 24, x + w - 97, y + h - 24, itemInk, 1.4) +
      arrow(
        x + w - 73, y + h / 2,
        x + w - 30, y + h / 2,
        itemInk, 3.2, 14
      )
    );
  });

  return page(ctx, p, title + rows, { frame: false });
}

// -----------------------------------------------------------------------------
// 目录二：连续波浪彩带与四列卡片
// -----------------------------------------------------------------------------

function wavyRibbon4Col(ctx) {
  const p = palette(ctx);

  const centers = [260, 620, 980, 1340];

  function waveY(x) {
    return 345 - 61 * Math.cos((x - 260) * Math.PI / 360);
  }

  const ribbon = repeat(241, i => {
    const x = -20 + i * 1640 / 240;
    return `${i ? 'L' : 'M'}${round(x)} ${round(waveY(x))}`;
  });

  const heading =
    tocHeading(ctx, p, 550, 64, 500, 105, 'center', 72) +
    line(478, 117, 661, 117, p.rule, 1.5) +
    line(939, 117, 1122, 117, p.rule, 1.5) +
    circle(478, 117, 5, p.key) +
    circle(1122, 117, 5, p.alt);

  const cards = centers.map((cx, i) => {
    const cy = waveY(cx);
    const x = cx - 150;
    const y = cy + 31;
    const h = 781 - y;

    const fill = i % 2
      ? mix(p.bg, p.accent, 0.085)
      : mix(p.bg, p.primary, 0.085);

    const outline = readable(fill, i % 2 ? p.accent : p.primary, 3);
    const itemInk = readable(fill, p.ink, 4.5);

    return (
      rect(x, y, 300, h, fill, outline, 1.8, 18) +
      line(x + 32, y + 86, x + 268, y + 86, outline, 1.2) +
      tocItem(
        ctx, i,
        x + 22, y + 107, 256, h - 183,
        itemInk,
        {
          align: 'center',
          wrap: true,
          size: 30,
          weight: 700
        }
      ) +
      line(cx - 28, 735, cx + 28, 735, outline, 2.5) +
      circle(cx, 735, 4, outline)
    );
  }).join('');

  const wave =
    path(ribbon, p.bg, 39, NONE, 'stroke-linecap="round"') +
    path(ribbon, p.key, 25, NONE, 'stroke-linecap="round"') +
    path(ribbon, p.alt, 7, NONE, 'stroke-linecap="round"');

  const badges = centers.map((cx, i) => {
    const cy = waveY(cx);
    const fill = i % 2 ? p.accent : p.primary;
    const numberInk = readable(fill, p.bg, 4.5);

    return (
      circle(cx, cy, 68, p.bg) +
      circle(cx, cy, 60, fill, p.ink, 2.8) +
      circle(cx, cy, 52, NONE, numberInk, 1, 'opacity="0.55"') +
      numberBox(
        ctx, serial(i),
        cx - 50, cy - 40, 100, 80,
        42, numberInk, 36
      )
    );
  }).join('');

  return page(
    ctx, p,
    heading + cards + wave + badges,
    { frame: false }
  );
}

// -----------------------------------------------------------------------------
// 目录三：双栏报刊索引
// -----------------------------------------------------------------------------

function mastheadIndexRows(ctx) {
  const p = palette(ctx);
  const surface = defaultSurface(ctx);

  const heading =
    horizontalRule(101, 73, 1398, p.ink, 7, 2.2, 0.9) +
    tocHeading(ctx, p, 104, 100, 540, 110, 'left', 72) +
    diamond(1480, 158, 13, p.key) +
    line(800, 253, 800, 793, p.rule, 1.1);

  const blocks = repeat(4, i => {
    const col = i % 2;
    const row = Math.floor(i / 2);

    const x = 106 + col * 727;
    const y = 252 + row * 281;
    const w = 661;
    const h = 230;

    const numberColor = readable(p.bg, i % 2 ? p.accent : p.primary, 4.5);

    return (
      line(x, y, x + w, y, p.ink, 1.7) +
      line(x, y + 7, x + w, y + 7, p.rule, 0.8) +
      line(x, y + h, x + w, y + h, p.rule, 1) +
      numberBox(
        ctx, serial(i),
        x + 2, y + 34, 164, 157,
        100, numberColor, 84
      ) +
      line(x + 184, y + 53, x + 184, y + 177, p.rule, 1.2) +
      tocItem(
        ctx, i,
        x + 209, y + 42, 362, 143,
        p.ink,
        {
          size: 30,
          weight: 700,
          wrap: true
        }
      ) +
      circle(x + w - 35, y + 115, 27, NONE, p.rule, 1.3) +
      arrow(
        x + w - 49, y + 115,
        x + w - 21, y + 115,
        p.ink, 2, 9
      )
    );
  });

  return page(
    ctx, p,
    heading + blocks,
    { surface, frame: surface === 'newspaper' }
  );
}

// -----------------------------------------------------------------------------
// 目录四：粉笔虚线流程方格
// -----------------------------------------------------------------------------

function chalkboardDashedGrid(ctx) {
  const p = palette(ctx);

  const fill = mix(p.bg, p.ink, 0.035);
  const ink = readable(fill, p.ink, 4.5);
  const outline = readable(fill, p.edge, 3);
  const accent = readable(p.bg, p.accent, 3);

  const heading =
    tocHeading(ctx, p, 111, 66, 367, 104, 'left', 70) +
    path(
      'M116 174 Q218 166 349 175',
      accent, 3.2, NONE,
      'stroke-linecap="round"'
    ) +
    line(406, 122, 1485, 122, p.rule, 1.2, 'stroke-dasharray="7 8"');

  const cards = repeat(4, i => {
    const col = i % 2;
    const row = Math.floor(i / 2);

    const x = 112 + col * 745;
    const y = 224 + row * 309;
    const w = 631;
    const h = 236;

    const badge = i % 2 ? p.accent : p.primary;
    const badgeInk = readable(badge, p.bg);

    return (
      rect(
        x, y, w, h,
        fill, outline, 2.2, 7,
        'stroke-dasharray="12 7"'
      ) +
      path(
        `M${x + 14} ${y + 51}V${y + 14}H${x + 51} ` +
        `M${x + w - 51} ${y + h - 14}H${x + w - 14}V${y + h - 51}`,
        accent, 2
      ) +
      circle(x + 79, y + 76, 45, badge, outline, 1.8) +
      circle(
        x + 79, y + 76, 36,
        NONE, badgeInk, 1,
        'stroke-dasharray="4 4" opacity="0.7"'
      ) +
      numberBox(
        ctx, serial(i),
        x + 43, y + 48, 72, 55,
        31, badgeInk, 28
      ) +
      tocItem(
        ctx, i,
        x + 152, y + 58, 438, 122,
        ink,
        {
          size: 31,
          weight: 700,
          wrap: true
        }
      ) +
      line(
        x + 153, y + 192,
        x + w - 47, y + 192,
        outline, 1,
        'stroke-dasharray="3 6" opacity="0.6"'
      )
    );
  });

  const links =
    arrow(758, 342, 842, 342, accent, 2.5, 13, 'stroke-dasharray="8 6"') +
    arrow(758, 651, 842, 651, accent, 2.5, 13, 'stroke-dasharray="8 6"') +
    path(
      'M1172 470V496H428V512',
      accent, 2, NONE,
      'stroke-dasharray="8 7" stroke-linejoin="round"'
    ) +
    arrow(428, 505, 428, 523, accent, 2.5, 12);

  return page(
    ctx, p,
    heading + links + cards,
    { surface: defaultSurface(ctx), frame: false }
  );
}

export const TOC_RENDERERS_V8 = {
  'brutalist-stacked-blocks': brutalistStackedBlocks,
  'wavy-ribbon-4col': wavyRibbon4Col,
  'masthead-index-rows': mastheadIndexRows,
  'chalkboard-dashed-grid': chalkboardDashedGrid
};

// -----------------------------------------------------------------------------
// 章节页一：八锚点矢量选框
// -----------------------------------------------------------------------------

function selectionBoxFocus(ctx) {
  const p = palette(ctx);

  const pillX = 131;
  const pillY = 152;
  const pillW = 300;
  const pillH = 596;

  const boxX = 523;
  const boxY = 240;
  const boxW = 945;
  const boxH = 420;

  const pillFill = mix(p.bg, p.ink, 0.035);
  const numberInk = readable(pillFill, p.primary, 4.5);

  const structure =
    line(82, 86, 1518, 86, p.rule, 1) +
    cross(99, 86, 10, p.ink, 1.6) +
    repeat(3, i => line(1461, 75 + i * 10, 1500, 75 + i * 10, p.ink, 1.8)) +
    rect(
      pillX, pillY, pillW, pillH,
      pillFill, p.ink, 2.2, pillW / 2
    ) +
    circle(281, 290, 86, p.ink) +
    arrow(246, 255, 316, 325, p.bg, 4.5, 24) +
    line(222, 407, 340, 407, p.rule, 1.4) +
    numberBox(
      ctx, ctx.copy?.dividerNum,
      150, 436, 262, 184,
      166, numberInk, 140
    ) +
    repeat(3, i =>
      chevron(246 + i * 24, 650, 22, 28, 6, p.rule)
    ) +
    selectionBox(boxX, boxY, boxW, boxH, p.ink, p.bg, 15, 2.1) +
    arrow(boxX + 65, 619, boxX + boxW - 65, 619, p.rule, 1.5, 13) +
    cursor(1116, 683, 0.94, p.ink, p.bg) +
    dots(1200, 780, 15, 3, 17, 13, 1.8, p.rule) +
    circle(101, 808, 5, p.ink);

  const title = chapterTitle(
    ctx,
    boxX + 53, boxY + 44,
    boxW - 106, 293,
    p.ink,
    { size: 68, align: 'center', weight: 800 }
  );

  return page(
    ctx, p,
    structure + title,
    { frame: false }
  );
}

// -----------------------------------------------------------------------------
// 章节页二：38:62 硬分割
// -----------------------------------------------------------------------------

function brutalistSplitSlab(ctx) {
  const p = palette(ctx);

  const seam = 608;
  const edge = p.ink;
  const leftFill = contrast(p.bg, p.primary) >= 2.3
    ? p.primary
    : p.ink;

  const leftInk = readable(leftFill, p.bg, 4.5);
  const numberFill = p.accent;
  const numberInk = readable(numberFill, p.bg, 4.5);

  const cardFill = p.dark
    ? mix(p.bg, WHITE, 0.075)
    : '#FFFFFF';

  const cardInk = readable(cardFill, p.ink, 7);
  const cardEdge = readable(cardFill, p.ink, 4.5);

  const structure =
    rect(0, 0, seam, H, leftFill) +
    line(seam, 0, seam, H, edge, 5) +
    stripes(76, 89, 8, 38, 10, 12, leftInk) +
    dots(431, 105, 5, 4, 19, 18, 3.5, leftInk) +
    rect(112, 292, 410, 337, leftInk) +
    rect(96, 275, 410, 337, numberFill, leftInk, 4) +
    rect(113, 292, 376, 303, NONE, numberInk, 1.6) +
    numberBox(
      ctx, ctx.copy?.dividerNum,
      127, 312, 348, 260,
      206, numberInk, 140
    ) +
    repeat(5, i => chevron(147 + i * 63, 732, 48, 57, 15, leftInk)) +
    rect(729, 217, 779, 507, edge) +
    rect(710, 198, 779, 507, cardFill, cardEdge, 4) +
    rect(737, 225, 725, 453, NONE, cardEdge, 1.3) +
    rect(758, 250, 102, 13, p.primary) +
    rect(872, 250, 46, 13, p.accent) +
    line(758, 634, 1437, 634, cardEdge, 1.6) +
    repeat(3, i =>
      chevron(1344 + i * 31, 649, 24, 20, 7, cardEdge)
    ) +
    polygon([
      [1424, 198], [1489, 198], [1489, 263]
    ], p.accent, cardEdge, 3);

  const title = chapterTitle(
    ctx,
    764, 283, 670, 323,
    cardInk,
    { size: 68, align: 'center', weight: 800 }
  );

  return canvas(p.bg, structure + title);
}

// -----------------------------------------------------------------------------
// 章节页三：同心印章与双线外框
// -----------------------------------------------------------------------------

function concentricSealRing(ctx) {
  const p = palette(ctx);

  const cx = 800;
  const cy = 271;

  const seal = contrast(p.bg, p.primary) >= 2.5
    ? p.primary
    : p.ink;

  const sealInk = readable(seal, p.bg, 4.5);
  const ornament = readable(p.bg, p.accent, 3);

  const outer =
    doubleFrame(p, 35, 10, 2.4, 1) +
    repeat(4, i => {
      const x = i % 2 ? 1559 : 41;
      const y = i < 2 ? 41 : 859;

      if (ctx.styleKey === 'retro-newspaper-navy') {
        return cornerRosette(x, y, p);
      }

      return (
        circle(x, y, 13, p.bg, p.key, 1.5) +
        diamond(x, y, 6, ornament)
      );
    });

  const ring =
    line(136, cy, 557, cy, p.rule, 1.4) +
    line(1043, cy, 1464, cy, p.rule, 1.4) +
    line(164, cy + 9, 529, cy + 9, p.rule, 0.8) +
    line(1071, cy + 9, 1436, cy + 9, p.rule, 0.8) +
    diamond(563, cy, 9, ornament) +
    diamond(1037, cy, 9, ornament) +
    circle(cx, cy, 193, NONE, p.key, 1.7) +
    circle(cx, cy, 182, NONE, p.key, 1.8, 'stroke-dasharray="8 7"') +
    circle(cx, cy, 169, NONE, p.rule, 1) +
    circle(cx, cy, 153, seal, p.key, 2) +
    circle(cx, cy, 143, NONE, sealInk, 1.4, 'opacity="0.7"') +
    circle(cx, cy, 134, NONE, sealInk, 0.9, 'stroke-dasharray="2 8" opacity="0.65"') +
    repeat(12, i => {
      const [x, y] = polar(cx, cy, 182, i * 30);

      return i % 3 === 0
        ? diamond(x, y, 7, ornament)
        : circle(x, y, 2.7, p.key);
    }) +
    numberBox(
      ctx, ctx.copy?.dividerNum,
      cx - 130, cy - 101,
      260, 202,
      164, sealInk, 140
    );

  const title = chapterTitle(
    ctx,
    164, 507, 1272, 238,
    p.ink,
    { size: 72, align: 'center', weight: 800 }
  );

  const underline =
    line(638, 788, 768, 788, p.rule, 1.4) +
    diamond(800, 788, 9, ornament) +
    line(832, 788, 962, 788, p.rule, 1.4);

  return page(
    ctx, p,
    outer + ring + title + underline,
    { frame: false }
  );
}

// -----------------------------------------------------------------------------
// 章节页四：精密标尺与折带箭头
// -----------------------------------------------------------------------------

function rulerTicks(y, direction, p) {
  const start = 72;
  const spacing = 13;
  const count = 113;

  return repeat(count, i => {
    const major = i % 8 === 0;
    const medium = i % 4 === 0;

    const height = major ? 37 : medium ? 23 : 11;
    const x = start + i * spacing;

    return line(
      x, y,
      x, y + direction * height,
      major ? p.key : p.rule,
      major ? 2.5 : medium ? 1.7 : 1
    );
  });
}

function rulerChevronBand(ctx) {
  const p = palette(ctx);

  const upper = 276;
  const lower = 624;
  const band = mix(p.bg, p.primary, p.dark ? 0.075 : 0.055);

  const bandInk = readable(band, p.ink, 7);
  const numInk = readable(band, p.primary, 4.5);
  const accent = readable(band, p.accent, 3);

  const structure =
    rect(0, upper, W, lower - upper, band) +
    line(0, upper, W, upper, p.key, 2.4) +
    line(0, lower, W, lower, p.key, 2.4) +
    line(0, upper - 51, W, upper - 51, p.rule, 0.8) +
    line(0, lower + 51, W, lower + 51, p.rule, 0.8) +
    rulerTicks(upper - 5, -1, p) +
    rulerTicks(lower + 5, 1, p) +
    repeat(4, i =>
      chevron(
        70 + i * 42, 388,
        53, 124, 16,
        i < 3 ? numInk : accent
      )
    ) +
    line(271, 338, 271, 562, p.rule, 1.1) +
    numberBox(
      ctx, ctx.copy?.dividerNum,
      291, 317, 285, 266,
      190, numInk, 140
    ) +
    line(605, 328, 605, 572, p.rule, 1.5) +
    rect(598, 328, 14, 14, accent) +
    rect(598, 558, 14, 14, accent) +
    repeat(7, i =>
      rect(
        660 + i * 21, 320,
        i < 5 ? 14 : 8, 5,
        i < 5 ? numInk : p.rule
      )
    ) +
    line(660, 576, 1472, 576, p.rule, 1.2) +
    polygon([
      [1472, 569], [1493, 576], [1472, 583]
    ], accent) +
    repeat(4, i => {
      const x = i % 2 ? 1518 : 82;
      const y = i < 2 ? 134 : 766;

      return (
        cross(x, y, 12, p.key, 1.5) +
        circle(x, y, 4, p.bg, p.key, 1.3)
      );
    });

  const title = chapterTitle(
    ctx,
    654, 346, 831, 207,
    bandInk,
    { size: 66, align: 'left', weight: 800 }
  );

  return page(
    ctx, p,
    structure + title,
    { frame: false }
  );
}

export const DIVIDER_RENDERERS_V8 = {
  'selection-box-focus': selectionBoxFocus,
  'brutalist-split-slab': brutalistSplitSlab,
  'concentric-seal-ring': concentricSealRing,
  'ruler-chevron-band': rulerChevronBand
};

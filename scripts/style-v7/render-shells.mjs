const WIDTH = 1600;
const HEIGHT = 900;
const WHITE = '#FFFFFF';
const BLACK = '#000000';

export function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function clamp(value, minimum, maximum) {
  return Math.max(minimum, Math.min(maximum, value));
}

function round(value) {
  return Math.round(value * 100) / 100;
}

function repeat(count, renderer) {
  return Array.from({ length: count }, (_, index) => renderer(index)).join('');
}

function colorChannels(value) {
  const source = String(value).trim().toLowerCase();

  if (source === 'white') return [255, 255, 255, 1];
  if (source === 'black') return [0, 0, 0, 1];
  if (source === 'transparent') return [0, 0, 0, 0];

  if (/^#(?:[\da-f]{3}|[\da-f]{4}|[\da-f]{6}|[\da-f]{8})$/i.test(source)) {
    let hex = source.slice(1);

    if (hex.length === 3 || hex.length === 4) {
      hex = [...hex].map(character => character + character).join('');
    }

    return [
      parseInt(hex.slice(0, 2), 16),
      parseInt(hex.slice(2, 4), 16),
      parseInt(hex.slice(4, 6), 16),
      hex.length === 8 ? parseInt(hex.slice(6, 8), 16) / 255 : 1
    ];
  }

  const functional = source.match(/^(rgba?|hsla?)\(([^()]*)\)$/);

  if (functional) {
    const components = functional[2]
      .trim()
      .split(/[\s,/]+/)
      .filter(Boolean);

    if (components.length !== 3 && components.length !== 4) {
      throw new TypeError(`Invalid color: ${value}`);
    }

    const component = (token, scale) => {
      const number = Number(token.replace(/%$/, ''));

      if (!Number.isFinite(number)) {
        throw new TypeError(`Invalid color component: ${token}`);
      }

      return token.endsWith('%') ? number * scale / 100 : number;
    };

    const alpha = components.length === 4
      ? clamp(component(components[3], 1), 0, 1)
      : 1;

    if (functional[1].startsWith('rgb')) {
      return [
        clamp(component(components[0], 255), 0, 255),
        clamp(component(components[1], 255), 0, 255),
        clamp(component(components[2], 255), 0, 255),
        alpha
      ];
    }

    const hue = Number(components[0].replace(/deg$/, ''));

    if (!Number.isFinite(hue)) {
      throw new TypeError(`Invalid hue: ${components[0]}`);
    }

    const saturation = clamp(component(components[1], 1), 0, 1);
    const lightness = clamp(component(components[2], 1), 0, 1);
    const normalizedHue = ((hue % 360) + 360) % 360;
    const amplitude = saturation * Math.min(lightness, 1 - lightness);

    const channel = offset => {
      const phase = (offset + normalizedHue / 30) % 12;

      return 255 * (
        lightness -
        amplitude * Math.max(-1, Math.min(phase - 3, 9 - phase, 1))
      );
    };

    return [channel(0), channel(8), channel(4), alpha];
  }

  throw new TypeError(`Unsupported color: ${value}`);
}

function toHex(channels) {
  return '#' + channels
    .slice(0, 3)
    .map(channel => Math.round(clamp(channel, 0, 255))
      .toString(16)
      .padStart(2, '0'))
    .join('')
    .toUpperCase();
}

function opaque(value, background = WHITE) {
  const foreground = colorChannels(value);

  if (foreground[3] === 1) {
    return toHex(foreground);
  }

  const base = colorChannels(background);
  const alpha = foreground[3];

  return toHex(foreground.slice(0, 3).map(
    (channel, index) => channel * alpha + base[index] * (1 - alpha)
  ));
}

function mix(first, second, amount) {
  const left = colorChannels(first);
  const right = colorChannels(second);
  const ratio = clamp(amount, 0, 1);

  return toHex(left.slice(0, 3).map(
    (channel, index) => channel + (right[index] - channel) * ratio
  ));
}

function rgba(value, alpha) {
  const channels = colorChannels(value)
    .slice(0, 3)
    .map(channel => Math.round(channel));

  return `rgba(${channels.join(',')},${round(clamp(alpha, 0, 1))})`;
}

function luminance(value) {
  const channels = colorChannels(value).slice(0, 3).map(channel => {
    const normalized = channel / 255;

    return normalized <= 0.04045
      ? normalized / 12.92
      : ((normalized + 0.055) / 1.055) ** 2.4;
  });

  return channels[0] * 0.2126 +
    channels[1] * 0.7152 +
    channels[2] * 0.0722;
}

function contrast(first, second) {
  const left = luminance(first);
  const right = luminance(second);

  return (Math.max(left, right) + 0.05) /
    (Math.min(left, right) + 0.05);
}

function readable(foreground, background, minimum = 4.5) {
  const requested = opaque(foreground, background);

  if (contrast(requested, background) >= minimum) {
    return requested;
  }

  const target = contrast(WHITE, background) >= contrast(BLACK, background)
    ? WHITE
    : BLACK;

  if (contrast(target, background) < minimum) {
    return target;
  }

  let lower = 0;
  let upper = 1;

  for (let step = 0; step < 12; step += 1) {
    const midpoint = (lower + upper) / 2;
    const candidate = mix(requested, target, midpoint);

    if (contrast(candidate, background) >= minimum) {
      upper = midpoint;
    } else {
      lower = midpoint;
    }
  }

  return mix(requested, target, upper);
}

function inkOn(background) {
  return contrast(WHITE, background) >= contrast(BLACK, background)
    ? WHITE
    : BLACK;
}

function fontFamily(ctx, role) {
  const requested = String(ctx.fonts[role] ?? '').trim();

  if (/[;{}<>\\@]/.test(requested) || /(?:url|expression)\s*\(/i.test(requested)) {
    throw new TypeError(`Invalid font family: ${requested}`);
  }

  const fallback = '"Microsoft YaHei","PingFang SC","Noto Sans CJK SC",sans-serif';

  return requested ? `${requested},${fallback}` : fallback;
}

function svgId(ctx, suffix) {
  if (!/^[A-Za-z0-9_]+$/.test(ctx.uid)) {
    throw new TypeError(`Invalid SVG uid: ${ctx.uid}`);
  }

  return `${ctx.uid}_${suffix}`;
}

function theme(ctx, zone = 'content') {
  const colors = ctx.colors;
  const cover = zone === 'cover';
  const spotlight = zone === 'divider' &&
    ctx.dna.divider === 'dark-ring-spotlight';

  const pageBase = opaque(
    cover ? colors.coverBg1 : colors.pageBg,
    ctx.isDark ? '#101827' : WHITE
  );

  const primaryBase = opaque(colors.primary, pageBase);
  const accentBase = opaque(colors.accent, pageBase);

  let background = pageBase;

  if (spotlight && luminance(background) > 0.12) {
    background = mix('#080D17', primaryBase, 0.13);
  }

  const dark = luminance(background) < 0.23;
  const strongNeutral = dark ? WHITE : '#142033';

  const requestedEnd = cover
    ? opaque(colors.coverBg2, background)
    : mix(background, primaryBase, dark ? 0.12 : 0.045);

  let end = requestedEnd;

  if ((luminance(end) < 0.23) !== dark) {
    end = mix(background, requestedEnd, 0.18);
  }

  const requestedInk = cover
    ? colors.coverText
    : spotlight
      ? WHITE
      : colors.textMain;

  const requestedMuted = cover
    ? colors.coverSubText
    : spotlight
      ? '#D5DEEC'
      : colors.textMuted;

  let ink = readable(requestedInk, background, 7);
  let muted = readable(requestedMuted, background, 4.8);

  for (let step = 0; step < 8; step += 1) {
    if (contrast(ink, end) >= 4.5 && contrast(muted, end) >= 4.5) {
      break;
    }

    end = mix(end, background, 0.28);
  }

  ink = readable(ink, end, 4.5);
  muted = readable(muted, end, 4.5);

  const primary = readable(primaryBase, background, 3.4);
  const accent = readable(accentBase, background, 3.2);

  let card = opaque(colors.cardBg, background);

  if ((luminance(card) < 0.23) !== dark) {
    card = mix(background, strongNeutral, dark ? 0.075 : 0.025);
  }

  const primarySoft = opaque(colors.primarySoft, background);
  const accentSoft = opaque(colors.accentSoft, background);

  const cardMuted = mix(
    card,
    primarySoft,
    dark ? 0.12 : 0.32
  );

  const requestedBorder = opaque(colors.border, background);

  const border = contrast(requestedBorder, background) >= 1.25
    ? requestedBorder
    : mix(background, ink, dark ? 0.24 : 0.17);

  return {
    bg: background,
    end,
    dark,
    ink,
    muted,
    primary,
    accent,
    primaryBase,
    accentBase,
    primarySoft,
    accentSoft,
    card,
    cardMuted,
    cardInk: readable(ink, card, 6),
    cardMutedInk: readable(muted, card, 4.5),
    border,
    hair: mix(background, ink, dark ? 0.21 : 0.16),
    wash: mix(background, primary, dark ? 0.13 : 0.075),
    washAccent: mix(background, accent, dark ? 0.12 : 0.07),
    solid: primaryBase,
    solidInk: inkOn(primaryBase),
    mark: accentBase,
    markInk: inkOn(accentBase)
  };
}

function position(x, y, width, height) {
  return `position:absolute;left:${round(x)}px;top:${round(y)}px;` +
    `width:${round(width)}px;height:${round(height)}px;box-sizing:border-box;`;
}

function box(x, y, width, height, style = '', children = '') {
  return `<div style="${escapeHtml(position(x, y, width, height) + style)}">${children}</div>`;
}

function pageBox(backgroundStyle, children) {
  return box(
    0,
    0,
    WIDTH,
    HEIGHT,
    `overflow:hidden;isolation:isolate;${backgroundStyle}`,
    children
  );
}

function svg(
  x,
  y,
  width,
  height,
  children,
  viewWidth = width,
  viewHeight = height,
  extraStyle = ''
) {
  const style = position(x, y, width, height) +
    `display:block;overflow:hidden;pointer-events:none;${extraStyle}`;

  return `<svg aria-hidden="true" width="${round(width)}" height="${round(height)}" ` +
    `viewBox="0 0 ${round(viewWidth)} ${round(viewHeight)}" ` +
    `preserveAspectRatio="none" style="${escapeHtml(style)}">${children}</svg>`;
}

function fullSvg(children, extraStyle = '') {
  return svg(0, 0, WIDTH, HEIGHT, children, WIDTH, HEIGHT, extraStyle);
}

function rect(
  x,
  y,
  width,
  height,
  fill = 'none',
  stroke = 'none',
  strokeWidth = 0,
  radius = 0,
  opacity = 1
) {
  return `<rect x="${round(x)}" y="${round(y)}" width="${round(width)}" ` +
    `height="${round(height)}" rx="${round(radius)}" fill="${fill}" ` +
    `stroke="${stroke}" stroke-width="${strokeWidth}" opacity="${opacity}"/>`;
}

function circle(
  centerX,
  centerY,
  radius,
  fill = 'none',
  stroke = 'none',
  strokeWidth = 0,
  opacity = 1
) {
  return `<circle cx="${round(centerX)}" cy="${round(centerY)}" r="${round(radius)}" ` +
    `fill="${fill}" stroke="${stroke}" stroke-width="${strokeWidth}" opacity="${opacity}"/>`;
}

function ellipse(
  centerX,
  centerY,
  radiusX,
  radiusY,
  fill = 'none',
  stroke = 'none',
  strokeWidth = 0,
  opacity = 1
) {
  return `<ellipse cx="${round(centerX)}" cy="${round(centerY)}" ` +
    `rx="${round(radiusX)}" ry="${round(radiusY)}" fill="${fill}" stroke="${stroke}" ` +
    `stroke-width="${strokeWidth}" opacity="${opacity}"/>`;
}

function line(
  x1,
  y1,
  x2,
  y2,
  stroke,
  strokeWidth = 1,
  opacity = 1,
  dash = ''
) {
  const dashed = dash ? ` stroke-dasharray="${dash}"` : '';

  return `<line x1="${round(x1)}" y1="${round(y1)}" x2="${round(x2)}" ` +
    `y2="${round(y2)}" stroke="${stroke}" stroke-width="${strokeWidth}" ` +
    `opacity="${opacity}" stroke-linecap="round"${dashed}/>`;
}

function path(
  data,
  fill = 'none',
  stroke = 'none',
  strokeWidth = 0,
  opacity = 1,
  dash = ''
) {
  const dashed = dash ? ` stroke-dasharray="${dash}"` : '';

  return `<path d="${data}" fill="${fill}" stroke="${stroke}" ` +
    `stroke-width="${strokeWidth}" opacity="${opacity}" ` +
    `stroke-linecap="round" stroke-linejoin="round"${dashed}/>`;
}

function polygon(
  points,
  fill = 'none',
  stroke = 'none',
  strokeWidth = 0,
  opacity = 1
) {
  const serialized = Array.isArray(points)
    ? points.map(point => `${round(point[0])},${round(point[1])}`).join(' ')
    : points;

  return `<polygon points="${serialized}" fill="${fill}" stroke="${stroke}" ` +
    `stroke-width="${strokeWidth}" stroke-linejoin="round" opacity="${opacity}"/>`;
}

function group(children, opacity = 1, transform = '') {
  const transformation = transform
    ? ` transform="${escapeHtml(transform)}"`
    : '';

  return `<g opacity="${opacity}"${transformation}>${children}</g>`;
}

function linearGradient(id, stops, x1 = 0, y1 = 0, x2 = 1, y2 = 0) {
  const body = stops.map(([offset, color, opacity = 1]) =>
    `<stop offset="${offset}%" stop-color="${color}" stop-opacity="${opacity}"/>`
  ).join('');

  return `<linearGradient id="${id}" x1="${x1}" y1="${y1}" ` +
    `x2="${x2}" y2="${y2}">${body}</linearGradient>`;
}

function radialGradient(id, stops) {
  const body = stops.map(([offset, color, opacity = 1]) =>
    `<stop offset="${offset}%" stop-color="${color}" stop-opacity="${opacity}"/>`
  ).join('');

  return `<radialGradient id="${id}" cx="50%" cy="50%" r="50%">${body}</radialGradient>`;
}

function definition(body) {
  return `<defs>${body}</defs>`;
}

function localPaint(id) {
  return `url(#${id})`;
}

function regularPolygon(centerX, centerY, radius, sides, angle = -90) {
  return Array.from({ length: sides }, (_, index) => {
    const radians = (angle + index * 360 / sides) * Math.PI / 180;

    return [
      centerX + radius * Math.cos(radians),
      centerY + radius * Math.sin(radians)
    ];
  });
}

function chamferPoints(x, y, width, height, cut) {
  return [
    [x + cut, y],
    [x + width, y],
    [x + width, y + height - cut],
    [x + width - cut, y + height],
    [x, y + height],
    [x, y + cut]
  ];
}

function characterUnits(character) {
  if (/\s/u.test(character)) return 0.34;
  if (/[0-9]/u.test(character)) return 0.65;
  if (/[MW@%]/u.test(character)) return 0.96;
  if (/[A-Z]/u.test(character)) return 0.77;
  if (/[a-z]/u.test(character)) return 0.61;
  if (/[.,:;!'"|]/u.test(character)) return 0.36;
  if (/[-_+()/&]/u.test(character)) return 0.61;

  return 1;
}

function textUnits(value) {
  return [...String(value)].reduce(
    (total, character) => total + characterUnits(character),
    0
  );
}

function balancedSplit(value, capacity = Infinity) {
  const characters = [...String(value).trim()];

  if (characters.length < 2) {
    return [characters.join('')];
  }

  let best = null;
  let bestScore = Infinity;

  for (let index = 1; index < characters.length; index += 1) {
    const first = characters.slice(0, index).join('').trim();
    const second = characters.slice(index).join('').trim();

    if (!first || !second) continue;

    const firstWidth = textUnits(first);
    const secondWidth = textUnits(second);

    if (firstWidth > capacity || secondWidth > capacity) {
      continue;
    }

    const trailingOpen = /[（《【“‘(]$/u.test(first);
    const leadingClose = /^[，。！？：；、）》】”’)]/u.test(second);
    const wordBreak = /[A-Za-z0-9]$/u.test(first) &&
      /^[A-Za-z0-9]/u.test(second);
    const naturalBreak = /[·：，、]$/u.test(first) || /^[与及和向从在以]/u.test(second);
    const afterDe = /的$/u.test(first);

    const penalty = (trailingOpen || leadingClose ? 10 : 0) +
      (wordBreak ? 4 : 0) -
      (naturalBreak ? 2.4 : 0) -
      (afterDe ? 1.2 : 0);

    const score = Math.abs(firstWidth - secondWidth) + penalty;

    if (score < bestScore) {
      bestScore = score;
      best = [first, second];
    }
  }

  return best;
}

function fitText(
  value,
  width,
  height,
  preferredSize,
  minimumSize,
  maxLines
) {
  const source = String(value ?? '').trim();

  if (!source) {
    return { lines: [], size: preferredSize, lineHeight: preferredSize };
  }

  const explicit = source.split(/\r?\n/).map(part => part.trim());

  if (explicit.length > maxLines) {
    throw new RangeError(`Too many text lines: ${source}`);
  }

  for (let size = preferredSize; size >= minimumSize; size -= 1) {
    const capacity = width / size;
    let lines = explicit;

    if (explicit.length === 1 && textUnits(source) > capacity) {
      if (maxLines < 2) continue;

      lines = balancedSplit(source, capacity);

      if (!lines) continue;
    }

    if (lines.some(part => textUnits(part) > capacity)) continue;
    if (lines.length * size > height) continue;

    const lineHeight = Math.min(
      Math.floor(height / lines.length),
      Math.round(size * 1.2)
    );

    return { lines, size, lineHeight };
  }

  throw new RangeError(
    `Text exceeds ${width}x${height}px at ${minimumSize}px: ${source}`
  );
}

function text(ctx, value, bounds, size, color, options = {}) {
  const [x, y, width, height] = bounds;

  const {
    role = 'title',
    weight = 700,
    align = 'left',
    minimum = size,
    rows = 1,
    opacity = 1,
    letterSpacing = 0
  } = options;

  if (minimum < 18) {
    throw new RangeError(`Text below 18px: ${value}`);
  }

  const content = String(value ?? '').trim();

  if (!content) return '';

  const spacingWidth = Math.max(0, [...content].length - 1) *
    Math.max(0, letterSpacing);

  const fitted = fitText(
    content,
    width - spacingWidth,
    height,
    size,
    minimum,
    rows
  );

  const style =
    `z-index:2;display:flex;flex-direction:column;justify-content:center;` +
    `font-family:${fontFamily(ctx, role)};font-size:${fitted.size}px;` +
    `font-weight:${weight};color:${color};text-align:${align};` +
    `line-height:${fitted.lineHeight}px;letter-spacing:${letterSpacing}px;` +
    `white-space:nowrap;opacity:${opacity};margin:0;padding:0;`;

  const body = fitted.lines.map(part =>
    `<div style="width:100%;margin:0;padding:0;white-space:nowrap;">${escapeHtml(part)}</div>`
  ).join('');

  return box(x, y, width, height, style, body);
}

function numberText(ctx, value, bounds, size, color, options = {}) {
  return text(ctx, value, bounds, size, color, {
    role: 'num',
    weight: 750,
    align: 'center',
    ...options
  });
}

function verticalText(ctx, value, bounds, size, color, options = {}) {
  const [x, y, width, height] = bounds;

  const {
    maxColumns = 1,
    gap = 6,
    columnGap = 18,
    weight = 700,
    role = 'title'
  } = options;

  const source = String(value ?? '').trim();

  if (!source) return '';

  const paragraphs = source.split(/\r?\n/).map(part =>
    [...part].filter(character => !/\s/u.test(character))
  );

  const capacity = Math.floor((height + gap) / (size + gap));

  if (capacity < 1) {
    throw new RangeError(`Invalid vertical text region: ${source}`);
  }

  let columns;

  if (paragraphs.length > 1) {
    columns = paragraphs;
  } else {
    const characters = paragraphs[0];
    const count = Math.ceil(characters.length / capacity);

    if (count > maxColumns) {
      throw new RangeError(`Vertical text exceeds ${maxColumns} columns: ${source}`);
    }

    const perColumn = Math.ceil(characters.length / Math.max(1, count));

    columns = Array.from({ length: count }, (_, index) =>
      characters.slice(index * perColumn, (index + 1) * perColumn)
    );
  }

  if (
    columns.length > maxColumns ||
    columns.some(column => column.length > capacity)
  ) {
    throw new RangeError(`Vertical text exceeds its region: ${source}`);
  }

  const totalWidth = columns.length * size +
    Math.max(0, columns.length - 1) * columnGap;

  if (totalWidth > width) {
    throw new RangeError(`Vertical text is too wide: ${source}`);
  }

  const firstX = x + (width + totalWidth) / 2 - size;

  return columns.map((column, columnIndex) => {
    const columnX = firstX - columnIndex * (size + columnGap);
    const totalHeight = column.length * size +
      Math.max(0, column.length - 1) * gap;

    const startY = y + (height - totalHeight) / 2;

    return column.map((character, characterIndex) => {
      const characterY = startY + characterIndex * (size + gap);

      return text(
        ctx,
        character,
        [columnX, characterY, size, size],
        size,
        color,
        { align: 'center', weight, role }
      );
    }).join('');
  }).join('');
}

function tocEntries(ctx) {
  const items = ctx.copy.tocItems;

  if (!Array.isArray(items) || items.length !== 4) {
    throw new RangeError(`${ctx.styleKey} requires exactly four TOC items`);
  }

  return items.map((item, index) => ({
    title: String(item).trim(),
    number: String(index + 1).padStart(2, '0')
  }));
}

function surfaceTokens(
  palette,
  background,
  illustration,
  card,
  mutedCard,
  border,
  radius,
  shadow = 'none'
) {
  const common = `box-sizing:border-box;border:1px solid ${border};` +
    `border-radius:${radius}px;box-shadow:${shadow};`;

  return {
    bgStyle: `background:${background};color:${palette.ink};`,
    bgSvg: illustration,
    cardStyle: `${common}background:${card};color:${palette.cardInk};`,
    cardMutedStyle: `${common}background:${mutedCard};` +
      `color:${readable(palette.ink, palette.cardMuted, 4.5)};`
  };
}

export const SURFACE_RENDERERS = Object.freeze({
  flat(ctx, zone = 'content') {
    const palette = theme(ctx, zone);

    return surfaceTokens(
      palette,
      palette.bg,
      '',
      palette.card,
      palette.cardMuted,
      palette.border,
      0
    );
  },

  paper(ctx, zone = 'content') {
    const palette = theme(ctx, zone);
    const warm = mix(palette.bg, '#B19B79', palette.dark ? 0.045 : 0.022);

    const fibers = repeat(15, index => {
      const startX = 42 + (index * 239) % 1410;
      const startY = 34 + (index * 137) % 820;
      const length = 30 + (index * 17) % 76;

      return path(
        `M${startX} ${startY} q${length / 2} -2 ${length} 1`,
        'none',
        palette.ink,
        0.8,
        0.035
      );
    });

    const background =
      `linear-gradient(145deg,${palette.bg} 0%,${warm} 100%)`;

    return surfaceTokens(
      palette,
      background,
      fullSvg(fibers),
      mix(palette.card, warm, 0.18),
      palette.cardMuted,
      palette.border,
      2
    );
  },

  glass(ctx, zone = 'content') {
    const palette = theme(ctx, zone);
    const first = mix(palette.bg, palette.primaryBase, palette.dark ? 0.11 : 0.035);
    const second = mix(palette.bg, palette.accentBase, palette.dark ? 0.075 : 0.025);

    const background =
      `radial-gradient(ellipse at 88% 12%,${first} 0%,${palette.bg} 54%),` +
      `linear-gradient(145deg,${palette.bg},${second})`;

    const transparency = palette.dark ? 0.88 : 0.85;

    const panelFill = `linear-gradient(140deg,` +
      `${rgba(palette.card, transparency + 0.1)} 0%,` +
      `${rgba(palette.card, transparency)} 100%)`;

    const panelMuted = `linear-gradient(140deg,` +
      `${rgba(palette.cardMuted, 0.96)},${rgba(palette.card, 0.88)})`;

    const illustration = fullSvg(
      path(
        'M0 755 C360 647 660 838 1050 713 S1470 640 1600 668 L1600 900 L0 900 Z',
        palette.primaryBase,
        'none',
        0,
        palette.dark ? 0.045 : 0.026
      ) +
      path(
        'M0 800 C435 672 720 868 1110 746 S1450 708 1600 710',
        'none',
        palette.ink,
        1.5,
        0.052
      ) +
      path(
        'M1030 0 L1600 0 L1600 244 Q1320 214 1030 0 Z',
        palette.accentBase,
        'none',
        0,
        0.034
      )
    );

    return surfaceTokens(
      palette,
      background,
      illustration,
      panelFill,
      panelMuted,
      mix(palette.border, palette.card, 0.32),
      16,
      `0 10px 26px ${rgba(BLACK, palette.dark ? 0.17 : 0.055)}`
    );
  },

  gradient(ctx, zone = 'content') {
    const palette = theme(ctx, zone);

    const middle = mix(palette.bg, palette.end, 0.48);
    const background =
      `linear-gradient(128deg,${palette.bg} 0%,${middle} 53%,${palette.end} 100%)`;

    const illustration = fullSvg(
      path(
        'M1090 0 L1600 0 L1600 436 Z',
        palette.primaryBase,
        'none',
        0,
        0.035
      ) +
      path(
        'M1254 0 L1600 0 L1600 290 Z',
        palette.accentBase,
        'none',
        0,
        0.038
      )
    );

    return surfaceTokens(
      palette,
      background,
      illustration,
      palette.card,
      palette.cardMuted,
      palette.border,
      10,
      `0 6px 18px ${rgba(BLACK, palette.dark ? 0.13 : 0.035)}`
    );
  },

  night(ctx, zone = 'content') {
    const palette = theme(ctx, zone);
    const center = mix(palette.bg, palette.primaryBase, palette.dark ? 0.18 : 0.055);
    const edge = mix(palette.bg, palette.dark ? BLACK : WHITE, 0.12);

    const background =
      `radial-gradient(ellipse at 72% 40%,${center} 0%,` +
      `${palette.bg} 56%,${edge} 100%)`;

    const illustration = fullSvg(
      repeat(28, index => {
        const centerX = 36 + (index * 271) % 1528;
        const centerY = 28 + (index * 193) % 842;
        const radius = index % 5 === 0 ? 2.1 : 1.1;

        return circle(
          centerX,
          centerY,
          radius,
          palette.accent,
          'none',
          0,
          index % 4 === 0 ? 0.17 : 0.075
        );
      })
    );

    return surfaceTokens(
      palette,
      background,
      illustration,
      palette.card,
      palette.cardMuted,
      mix(palette.border, palette.primary, 0.18),
      12,
      `0 8px 24px ${rgba(BLACK, palette.dark ? 0.22 : 0.045)}`
    );
  },

  hud(ctx, zone = 'content') {
    const palette = theme(ctx, zone);
    const lineColor = palette.primary;

    const grid =
      repeat(40, index =>
        line(index * 40, 0, index * 40, 900, lineColor, 1, 0.038)
      ) +
      repeat(23, index =>
        line(0, index * 40, 1600, index * 40, lineColor, 1, 0.038)
      );

    const markers = [
      [56, 56, 1, 1],
      [1544, 56, -1, 1],
      [56, 844, 1, -1],
      [1544, 844, -1, -1]
    ].map(([x, y, directionX, directionY]) =>
      path(
        `M${x + 24 * directionX} ${y} H${x} V${y + 24 * directionY}`,
        'none',
        lineColor,
        2,
        0.3
      )
    ).join('');

    return surfaceTokens(
      palette,
      `linear-gradient(135deg,${palette.bg},${palette.end})`,
      fullSvg(grid + markers),
      palette.card,
      palette.cardMuted,
      mix(palette.border, palette.primary, 0.24),
      0
    );
  },

  silk(ctx, zone = 'content') {
    const palette = theme(ctx, zone);
    const warm = mix(palette.bg, '#C9B692', palette.dark ? 0.035 : 0.027);

    const thread = repeat(12, index => {
      const centerX = 85 + index * 130;

      return path(
        `M${centerX} 0 Q${centerX + 12} 445 ${centerX - 3} 900`,
        'none',
        palette.ink,
        0.7,
        0.022
      );
    });

    const cloud = path(
      'M0 730 C250 674 445 810 755 762 S1195 665 1600 750 L1600 900 L0 900 Z',
      palette.primaryBase,
      'none',
      0,
      0.024
    );

    return surfaceTokens(
      palette,
      `linear-gradient(112deg,${palette.bg} 0%,${warm} 60%,${palette.bg} 100%)`,
      fullSvg(thread + cloud),
      mix(palette.card, warm, 0.28),
      mix(palette.cardMuted, warm, 0.18),
      palette.border,
      3
    );
  },

  champagne(ctx, zone = 'content') {
    const palette = theme(ctx, zone);
    const gold = mix(palette.accentBase, '#C59A50', 0.36);
    const light = mix(palette.bg, gold, palette.dark ? 0.09 : 0.04);
    const middle = mix(palette.bg, gold, palette.dark ? 0.045 : 0.018);

    const background =
      `linear-gradient(112deg,${palette.bg} 0%,${middle} 45%,` +
      `${light} 76%,${palette.end} 100%)`;

    const decoration = fullSvg(
      path(
        'M1120 0 C1330 80 1510 188 1600 355',
        'none',
        gold,
        1.5,
        0.14
      ) +
      path(
        'M1160 0 C1360 76 1520 176 1600 310',
        'none',
        gold,
        0.8,
        0.17
      )
    );

    return surfaceTokens(
      palette,
      background,
      decoration,
      palette.card,
      mix(palette.cardMuted, gold, 0.035),
      mix(palette.border, gold, 0.24),
      8,
      `0 5px 16px ${rgba(BLACK, palette.dark ? 0.13 : 0.035)}`
    );
  }
});

function surfaceFor(ctx, zone) {
  const renderer = SURFACE_RENDERERS[ctx.dna.surface];

  if (!renderer) {
    throw new RangeError(`Unknown surface: ${ctx.dna.surface}`);
  }

  return renderer(ctx, zone);
}

const MOTIF_ZONES = Object.freeze({
  cover: {
    bounds: [640, 360, 960, 540],
    opacity: 0.26
  },
  toc: {
    bounds: [1120, 0, 480, 270],
    opacity: 0.105
  },
  divider: {
    bounds: [800, 225, 800, 450],
    opacity: 0.17
  },
  content: {
    bounds: [1280, 0, 320, 180],
    opacity: 0.075
  }
});

function motifPlacement(ctx, zone) {
  const preset = MOTIF_ZONES[zone];

  if (!preset) {
    throw new RangeError(`Unknown motif zone: ${zone}`);
  }

  let bounds = preset.bounds;
  let opacity = preset.opacity;

  if (zone === 'cover') {
    switch (ctx.dna.cover) {
      case 'horizon-glow':
        bounds = [280, 560, 1040, 330];
        opacity = 0.2;
        break;

      case 'editorial-split-stripe':
        bounds = [1100, 120, 460, 360];
        opacity = 0.04;
        break;

      case 'swiss-overlapping-rings':
        bounds = [800, 225, 800, 450];
        opacity = 0.075;
        break;

      case 'arch-bleed-band':
        bounds = [920, 380, 580, 420];
        opacity = 0.07;
        break;

      case 'oriental-scroll-seal':
        bounds = [40, 220, 760, 520];
        opacity = ctx.dna.motif === 'lotus' ? 0.22 : 0.14;
        break;

      case 'hud-corner-monolith':
        bounds = [860, 220, 680, 440];
        opacity = 0.09;
        break;

      case 'academic-double-frame':
        bounds = [400, 224, 800, 450];
        opacity = 0.045;
        break;

      case 'magazine-giant-type':
        bounds = [790, 460, 760, 420];
        opacity = 0.13;
        break;
    }
  }

  if (zone === 'toc') {
    switch (ctx.dna.toc) {
      case 'vertical-rl-scroll':
        bounds = [0, 600, 480, 270];
        opacity = 0.15;
        break;

      case 'ring-dotted-rail':
        bounds = [1120, 0, 480, 270];
        opacity = 0.065;
        break;

      case 'editorial-offset-list':
        bounds = [0, 570, 480, 270];
        opacity = 0.14;
        break;

      case 'hex-medallion-4col':
        bounds = [1120, 628, 480, 270];
        opacity = 0.09;
        break;
    }
  }

  if (zone === 'divider') {
    switch (ctx.dna.divider) {
      case 'vertical-seal-plaque':
        bounds = [0, 315, 800, 450];
        opacity = 0.18;
        break;

      case 'bare-giant-gradient-num':
      case 'ceremonial-double-rule':
        bounds = [400, 225, 800, 450];
        opacity = 0.055;
        break;

      case 'double-frame-card':
        bounds = [0, 0, 800, 450];
        opacity = 0.11;
        break;

      case 'dark-ring-spotlight':
        bounds = [400, 225, 800, 450];
        opacity = 0.12;
        break;

      case 'left-bleed-monolith':
        bounds = [0, 225, 800, 450];
        opacity = 0.14;
        break;
    }
  }

  return { bounds, opacity };
}

function motifSvg(ctx, zone, draw) {
  const palette = theme(ctx, zone);
  const placement = motifPlacement(ctx, zone);
  const [x, y, width, height] = placement.bounds;

  const illustration = draw(
    palette.primary,
    palette.accent,
    palette.ink,
    palette
  );

  return svg(
    x,
    y,
    width,
    height,
    group(illustration, placement.opacity),
    800,
    450,
    'z-index:0;'
  );
}

function motifFor(ctx, zone) {
  const renderer = MOTIF_RENDERERS[ctx.dna.motif];

  if (!renderer) {
    throw new RangeError(`Unknown motif: ${ctx.dna.motif}`);
  }

  return renderer(ctx, zone);
}

export const MOTIF_RENDERERS = Object.freeze({
  rays(ctx, zone) {
    return motifSvg(ctx, zone, (primary, accent) => {
      const originX = 462;
      const originY = 310;

      return repeat(18, index => {
        const angle = (195 + index * 8.8) * Math.PI / 180;
        const inner = 45 + (index % 3) * 8;
        const outer = 248 + (index % 4) * 22;

        return line(
          originX + Math.cos(angle) * inner,
          originY + Math.sin(angle) * inner,
          originX + Math.cos(angle) * outer,
          originY + Math.sin(angle) * outer,
          index % 4 === 0 ? accent : primary,
          index % 4 === 0 ? 3 : 1.2,
          index % 2 === 0 ? 0.9 : 0.5
        );
      }) +
      circle(originX, originY, 30, 'none', accent, 2, 0.85) +
      circle(originX, originY, 10, accent, 'none', 0, 0.7);
    });
  },

  sketch(ctx, zone) {
    return motifSvg(ctx, zone, (primary, accent) =>
      path(
        'M115 126 Q285 44 486 93 Q653 126 678 264 Q637 375 408 362 Q190 376 115 260 Q78 186 115 126 Z',
        'none',
        primary,
        3
      ) +
      path(
        'M108 139 Q293 48 489 103 Q663 140 669 260 Q610 383 413 353 Q202 370 104 253',
        'none',
        primary,
        1.4,
        0.62
      ) +
      path('M205 306 Q405 276 588 295', 'none', accent, 5) +
      path('M205 317 Q403 285 585 305', 'none', accent, 1.8) +
      path('M568 70 q22 18 4 42 M616 58 l-13 46 M655 84 l-33 24', 'none', accent, 3) +
      path('M185 217 Q308 148 515 191 L485 161 M515 191 L465 211', 'none', primary, 3)
    );
  },

  rings(ctx, zone) {
    return motifSvg(ctx, zone, (primary, accent) =>
      circle(338, 223, 125, primary, 'none', 0, 0.25) +
      circle(490, 221, 174, 'none', accent, 3) +
      circle(490, 221, 155, 'none', accent, 1, 0.45) +
      circle(618, 104, 12, accent, 'none', 0, 0.72) +
      line(165, 389, 620, 389, primary, 1, 0.4)
    );
  },

  pulse(ctx, zone) {
    return motifSvg(ctx, zone, (primary, accent) =>
      path(
        'M35 237 H185 L226 182 L272 298 L336 75 L406 370 L465 198 L498 237 H765',
        'none',
        primary,
        5
      ) +
      path('M35 253 H765', 'none', primary, 1, 0.3, '5 10') +
      circle(336, 75, 11, accent) +
      circle(406, 370, 9, accent) +
      circle(628, 121, 56, 'none', accent, 2, 0.7) +
      circle(628, 121, 32, accent, 'none', 0, 0.17) +
      circle(682, 340, 30, 'none', primary, 2, 0.55)
    );
  },

  orbit(ctx, zone) {
    return motifSvg(ctx, zone, (primary, accent) =>
      group(
        ellipse(400, 224, 296, 92, 'none', primary, 2.6),
        1,
        'rotate(-24 400 224)'
      ) +
      group(
        ellipse(400, 224, 290, 105, 'none', accent, 1.8),
        0.8,
        'rotate(24 400 224)'
      ) +
      circle(400, 224, 88, primary, 'none', 0, 0.17) +
      circle(400, 224, 72, 'none', primary, 2) +
      circle(145, 323, 13, accent) +
      circle(658, 332, 10, primary) +
      circle(558, 101, 8, accent)
    );
  },

  leaf(ctx, zone) {
    return motifSvg(ctx, zone, (primary, accent) =>
      path('M176 397 Q382 330 632 51', 'none', primary, 4) +
      path(
        'M280 353 C142 318 112 194 128 132 C265 135 344 219 280 353 Z',
        primary,
        primary,
        2,
        0.7
      ) +
      path(
        'M370 279 C327 146 396 63 509 35 C531 139 476 243 370 279 Z',
        primary,
        primary,
        2,
        0.62
      ) +
      path(
        'M421 229 C547 181 676 211 714 278 C612 373 480 335 421 229 Z',
        accent,
        accent,
        2,
        0.65
      ) +
      path(
        'M520 145 C565 42 676 38 732 60 C706 151 624 181 520 145 Z',
        primary,
        primary,
        2,
        0.66
      ) +
      path(
        'M278 350 Q230 233 149 161 M371 274 Q428 176 489 62 ' +
        'M430 233 Q573 281 687 279 M534 143 Q611 103 709 64',
        'none',
        accent,
        2,
        0.9
      )
    );
  },

  contour(ctx, zone) {
    return motifSvg(ctx, zone, (primary, accent) =>
      repeat(8, index => {
        const inset = index * 16;

        return path(
          `M${66 + inset} ${245 - index * 3} ` +
          `C${57 + inset} ${70 + inset} ${287 + inset} ${17 + inset} ` +
          `${435 + index * 4} ${92 + inset} ` +
          `S${718 - inset} ${76 + inset} ${742 - inset} ${207 + index * 5} ` +
          `Q${736 - inset} ${366 - inset} ${530 - index * 4} ${376 - inset} ` +
          `Q${282 + index * 5} ${442 - inset} ${126 + inset} ${329 - index * 7} Z`,
          'none',
          index % 3 === 0 ? accent : primary,
          index % 3 === 0 ? 2.4 : 1.2,
          0.9 - index * 0.045
        );
      })
    );
  },

  skyline(ctx, zone) {
    return motifSvg(ctx, zone, (primary, accent) => {
      const heights = [82, 153, 116, 219, 143, 255, 176, 312, 184, 131, 237, 152, 96];

      const skyline = heights.map((height, index) => {
        const x = 14 + index * 59;
        const y = 414 - height;

        return rect(
          x,
          y,
          50,
          height,
          index % 3 === 0 ? accent : primary,
          'none',
          0,
          0,
          0.28 + index % 3 * 0.12
        ) +
        line(x, y, x + 50, y, primary, 2, 0.8) +
        repeat(Math.floor(height / 30), row =>
          line(x + 9, y + 14 + row * 27, x + 39, y + 14 + row * 27, primary, 1.6, 0.65)
        );
      }).join('');

      return skyline +
        line(0, 415, 800, 415, primary, 3) +
        line(452, 102, 452, 37, accent, 3);
    });
  },

  ribbon(ctx, zone) {
    return motifSvg(ctx, zone, (primary, accent) =>
      path(
        'M-20 300 C204 30 396 422 818 78 L818 148 C389 490 220 125 -20 365 Z',
        primary,
        'none',
        0,
        0.65
      ) +
      path(
        'M-20 394 C240 108 434 459 820 176 L820 216 C452 490 245 153 -20 426 Z',
        accent,
        'none',
        0,
        0.72
      ) +
      path(
        'M-20 268 C225 -12 421 378 825 34',
        'none',
        primary,
        2.6,
        0.85
      )
    );
  },

  'double-rule'(ctx, zone) {
    return motifSvg(ctx, zone, (primary, accent) =>
      line(62, 212, 330, 212, primary, 2.4) +
      line(470, 212, 738, 212, primary, 2.4) +
      line(62, 232, 330, 232, primary, 1.2) +
      line(470, 232, 738, 232, primary, 1.2) +
      polygon([[400, 166], [456, 222], [400, 278], [344, 222]], 'none', accent, 2.4) +
      polygon([[400, 194], [428, 222], [400, 250], [372, 222]], accent) +
      circle(62, 222, 5, primary) +
      circle(738, 222, 5, primary)
    );
  },

  grid(ctx, zone) {
    return motifSvg(ctx, zone, (primary, accent) =>
      repeat(17, index =>
        line(40 + index * 45, 25, 40 + index * 45, 425, primary, 1, 0.55)
      ) +
      repeat(10, index =>
        line(40, 25 + index * 44, 760, 25 + index * 44, primary, 1, 0.55)
      ) +
      repeat(5, index => {
        const x = 130 + index * 135;
        const y = 69 + (index * 3 % 8) * 44;

        return line(x - 9, y, x + 9, y, accent, 2.4) +
          line(x, y - 9, x, y + 9, accent, 2.4);
      })
    );
  },

  seal(ctx, zone) {
    return motifSvg(ctx, zone, (primary, accent) =>
      group(
        rect(249, 66, 302, 302, 'none', accent, 8, 12) +
        rect(264, 81, 272, 272, 'none', accent, 2.5, 8) +
        path(
          'M298 118 H376 V183 H313 V237 H377 V315 H297 ' +
          'M420 116 H503 V176 H443 V235 H502 V315 H422 Z ' +
          'M396 106 V330 M292 213 H511',
          'none',
          accent,
          12,
          0.85
        ),
        1,
        'rotate(-5 400 217)'
      ) +
      path('M94 393 Q306 357 694 391', 'none', primary, 1.8, 0.6)
    );
  },

  mountain(ctx, zone) {
    return motifSvg(ctx, zone, (primary, accent) =>
      path(
        'M0 318 Q69 302 137 214 Q190 152 226 204 Q263 249 303 192 ' +
        'Q363 83 403 111 Q439 133 477 202 Q497 233 542 166 ' +
        'Q610 45 661 131 Q691 191 800 258 V450 H0 Z',
        primary,
        'none',
        0,
        0.35
      ) +
      path(
        'M0 356 Q141 306 205 244 Q281 165 339 261 Q389 332 479 242 ' +
        'Q547 166 622 237 Q685 299 800 253 V450 H0 Z',
        primary,
        'none',
        0,
        0.55
      ) +
      path(
        'M0 395 Q123 375 225 321 Q359 251 450 345 Q571 243 800 366 V450 H0 Z',
        accent,
        'none',
        0,
        0.48
      ) +
      path('M62 352 Q226 332 365 357 T712 343', 'none', primary, 1.8, 0.65) +
      circle(570, 93, 41, accent, 'none', 0, 0.4)
    );
  },

  lotus(ctx, zone) {
    return motifSvg(ctx, zone, (primary, accent) =>
      repeat(12, index =>
        group(
          path(
            'M400 225 C356 177 345 91 400 31 C455 91 444 177 400 225 Z',
            index % 2 === 0 ? primary : accent,
            index % 2 === 0 ? accent : primary,
            1.6,
            0.46
          ),
          1,
          `rotate(${index * 30} 400 225)`
        )
      ) +
      circle(400, 225, 65, 'none', primary, 3) +
      circle(400, 225, 45, accent, 'none', 0, 0.5) +
      circle(400, 225, 204, 'none', primary, 1.4, 0.8)
    );
  },

  network(ctx, zone) {
    return motifSvg(ctx, zone, (primary, accent) => {
      const nodes = [
        [60, 222], [144, 92], [177, 307], [246, 182],
        [298, 378], [324, 58], [374, 253], [433, 139],
        [480, 335], [537, 53], [568, 207], [624, 363],
        [686, 128], [731, 262], [408, 413], [219, 56]
      ];

      const edges = [
        [0, 1], [0, 2], [0, 3], [1, 3], [1, 15], [2, 3],
        [2, 4], [3, 5], [3, 6], [4, 6], [4, 14], [5, 7],
        [5, 15], [6, 7], [6, 8], [6, 10], [7, 9], [7, 10],
        [8, 10], [8, 11], [8, 14], [9, 12], [10, 12],
        [10, 13], [11, 13], [12, 13]
      ];

      return edges.map(([from, to], index) =>
        line(
          nodes[from][0],
          nodes[from][1],
          nodes[to][0],
          nodes[to][1],
          index % 4 === 0 ? accent : primary,
          index % 3 === 0 ? 2.2 : 1.3,
          0.7
        )
      ).join('') +
      nodes.map(([x, y], index) =>
        circle(x, y, index % 4 === 0 ? 8 : 5, index % 3 === 0 ? accent : primary) +
        (index % 4 === 0 ? circle(x, y, 15, 'none', accent, 1, 0.65) : '')
      ).join('');
    });
  },

  circuit(ctx, zone) {
    return motifSvg(ctx, zone, (primary, accent) => {
      const tracks = [
        ['M30 96 H190 L228 134 H368 V198', 30, 96, 368, 198],
        ['M38 163 H137 L213 239 H321', 38, 163, 321, 239],
        ['M48 312 H180 L215 277 H318', 48, 312, 318, 277],
        ['M112 396 H269 L353 312', 112, 396, 353, 312],
        ['M432 138 V76 H579 L624 121 H770', 432, 138, 770, 121],
        ['M478 203 H620 L655 168 H752', 478, 203, 752, 168],
        ['M477 266 H564 L651 353 H746', 477, 266, 746, 353],
        ['M436 314 V382 H568', 436, 314, 568, 382]
      ];

      return rect(324, 145, 152, 166, 'none', primary, 3, 8) +
        rect(345, 166, 110, 124, primary, accent, 1.5, 3, 0.2) +
        tracks.map(([data, x1, y1, x2, y2], index) => {
          const color = index % 3 === 0 ? accent : primary;

          return path(data, 'none', color, 2.6) +
            circle(x1, y1, 6, 'none', color, 2) +
            circle(x2, y2, 4, color);
        }).join('') +
        repeat(5, index =>
          line(346 + index * 26, 132, 346 + index * 26, 145, primary, 3) +
          line(346 + index * 26, 311, 346 + index * 26, 324, primary, 3)
        );
    });
  },

  prism(ctx, zone) {
    return motifSvg(ctx, zone, (primary, accent) =>
      polygon([[176, 143], [403, 36], [628, 144], [400, 247]], primary, 'none', 0, 0.38) +
      polygon([[176, 143], [400, 247], [398, 410], [176, 291]], primary, 'none', 0, 0.74) +
      polygon([[400, 247], [628, 144], [628, 293], [398, 410]], accent, 'none', 0, 0.58) +
      polygon([[403, 36], [400, 247], [628, 144]], accent, 'none', 0, 0.25) +
      path(
        'M176 143 L403 36 L628 144 V293 L398 410 L176 291 Z M176 143 L400 247 L628 144 M400 247 V410',
        'none',
        primary,
        2.2,
        0.95
      )
    );
  },

  bars(ctx, zone) {
    return motifSvg(ctx, zone, (primary, accent) => {
      const values = [95, 176, 145, 238, 206, 298, 364];

      return values.map((height, index) => {
        const x = 82 + index * 94;

        return rect(
          x,
          405 - height,
          58,
          height,
          index === values.length - 1 ? accent : primary,
          'none',
          0,
          2,
          0.28 + index * 0.085
        );
      }).join('') +
      path(
        'M110 292 L204 210 L298 240 L392 149 L486 181 L580 88 L674 24',
        'none',
        accent,
        3.5
      ) +
      line(60, 405, 742, 405, primary, 1.6, 0.7);
    });
  },

  brackets(ctx, zone) {
    return motifSvg(ctx, zone, (primary, accent) =>
      path(
        'M213 61 H76 V176 M587 61 H724 V176 M76 274 V389 H213 M724 274 V389 H587',
        'none',
        primary,
        5
      ) +
      path(
        'M222 77 H94 V187 M578 77 H706 V187 M94 263 V373 H222 M706 263 V373 H578',
        'none',
        accent,
        1.8,
        0.8
      ) +
      line(400, 118, 400, 332, primary, 1.2, 0.5, '6 8') +
      line(276, 225, 524, 225, primary, 1.2, 0.5, '6 8') +
      circle(400, 225, 50, 'none', accent, 2) +
      circle(400, 225, 5, primary)
    );
  },

  waves(ctx, zone) {
    return motifSvg(ctx, zone, (primary, accent) =>
      repeat(5, index => {
        const offset = index * 30;

        return path(
          `M-20 ${230 + offset} C125 ${20 + offset} 242 ${60 + offset} ` +
          `385 ${200 + offset} S660 ${335 + offset} 820 ${72 + offset}`,
          'none',
          index % 2 === 0 ? primary : accent,
          index === 0 ? 4 : 1.8,
          1 - index * 0.12
        );
      })
    );
  }
});

export const HEADER_RENDERERS = Object.freeze({
  'accent-bar'(ctx, titleText) {
    const palette = theme(ctx);

    return fullSvg(
      rect(88, 75, 9, 50, palette.primary)
    ) +
    text(
      ctx,
      titleText,
      [122, 65, 1360, 74],
      46,
      palette.ink,
      { minimum: 44 }
    );
  },

  'bottom-gradient-rule'(ctx, titleText) {
    const palette = theme(ctx);
    const gradientId = svgId(ctx, 'header_rule');

    return svg(
      88,
      142,
      620,
      5,
      definition(
        linearGradient(gradientId, [
          [0, palette.primary, 1],
          [56, palette.accent, 0.82],
          [100, palette.accent, 0]
        ])
      ) +
      rect(0, 0, 620, 5, localPaint(gradientId))
    ) +
    text(
      ctx,
      titleText,
      [88, 56, 1424, 72],
      46,
      palette.ink,
      { minimum: 44 }
    );
  },

  'double-vertical-bars'(ctx, titleText) {
    const palette = theme(ctx);

    return svg(
      88,
      70,
      17,
      56,
      rect(0, 0, 6, 56, palette.primary) +
      rect(13, 8, 4, 40, palette.accent)
    ) +
    text(
      ctx,
      titleText,
      [130, 60, 1382, 76],
      46,
      palette.ink,
      { minimum: 44 }
    );
  },

  'num-pill-inline'(ctx, titleText, modNum) {
    const palette = theme(ctx);
    const moduleNumber = String(modNum ?? '').trim();

    const marker = moduleNumber
      ? numberText(
          ctx,
          moduleNumber,
          [88, 68, 102, 58],
          26,
          palette.solidInk,
          { weight: 700 }
        )
      : svg(
          88,
          68,
          102,
          58,
          polygon(
            [[38, 29], [51, 16], [64, 29], [51, 42]],
            'none',
            palette.solidInk,
            2.5
          ) +
          circle(51, 29, 4, palette.solidInk)
        );

    return svg(
      88,
      68,
      102,
      58,
      rect(0, 0, 102, 58, palette.solid, 'none', 0, 29)
    ) +
    marker +
    text(
      ctx,
      titleText,
      [216, 60, 1296, 76],
      44,
      palette.ink
    );
  },

  'hairline-full-underline'(ctx, titleText) {
    const palette = theme(ctx);

    return svg(
      88,
      143,
      1424,
      6,
      line(0, 3, 1424, 3, palette.border, 1.2) +
      line(0, 3, 96, 3, palette.primary, 4)
    ) +
    text(
      ctx,
      titleText,
      [88, 56, 1424, 77],
      46,
      palette.ink,
      { minimum: 44 }
    );
  },

  'hud-bracket-tag'(ctx, titleText) {
    const palette = theme(ctx);
    const labelWidth = Math.min(
      1424,
      Math.max(210, Math.ceil(textUnits(titleText) * 46) + 64)
    );

    const right = labelWidth - 2;

    return svg(
      88,
      65,
      labelWidth,
      70,
      path(
        `M24 2 H2 V68 H24 M${right - 22} 2 H${right} V68 H${right - 22}`,
        'none',
        palette.primary,
        3
      ) +
      line(8, 10, 8, 29, palette.accent, 2) +
      line(right - 6, 41, right - 6, 60, palette.accent, 2)
    ) +
    text(
      ctx,
      titleText,
      [112, 65, labelWidth - 48, 70],
      46,
      palette.ink,
      { minimum: 44 }
    );
  }
});

function coverSubtitle(ctx, bounds, size, color, align = 'left') {
  return text(
    ctx,
    ctx.copy.coverSubtitle,
    bounds,
    size,
    color,
    {
      role: 'body',
      weight: 400,
      align,
      minimum: 28,
      rows: bounds[3] >= 64 ? 2 : 1
    }
  );
}

function coverScenery(ctx, palette) {
  if (ctx.dna.motif === 'skyline' || ctx.dna.motif === 'bars') {
    const heights = [
      100, 148, 88, 162, 190, 124, 218, 142,
      168, 236, 156, 198, 132, 222, 178, 256,
      188, 154, 208, 138, 176, 158, 120, 150
    ];

    return heights.map((height, index) => {
      const x = index * 68 - 10;
      const y = 900 - height;

      return rect(x, y, 63, height, palette.primary, 'none', 0, 0, 0.14) +
        line(x, y, x + 63, y, palette.primary, 1.2, 0.42) +
        repeat(Math.floor(height / 36), row =>
          line(x + 12, y + 16 + row * 32, x + 48, y + 16 + row * 32, palette.accent, 1.1, 0.22)
        );
    }).join('');
  }

  if (ctx.dna.motif === 'pulse') {
    return path(
      'M0 755 C320 690 640 790 960 725 S1360 680 1600 740 V900 H0 Z',
      palette.primary,
      'none',
      0,
      0.11
    ) +
    path(
      'M0 822 C380 765 720 855 1120 792 S1440 770 1600 818 V900 H0 Z',
      palette.accent,
      'none',
      0,
      0.1
    ) +
    path(
      'M80 688 H560 L608 688 L636 624 L668 742 L704 596 L738 712 L766 688 H1520',
      'none',
      palette.primary,
      2.6,
      0.56
    ) +
    circle(704, 596, 6, palette.accent, 'none', 0, 0.85);
  }

  if (ctx.dna.motif === 'network') {
    const nodes = [
      [1040, 740], [1160, 648], [1285, 725], [1410, 628],
      [1495, 750], [1220, 815], [1375, 800], [920, 795]
    ];
    const edges = [
      [0, 1], [1, 2], [2, 3], [3, 4], [0, 5], [2, 5], [2, 6], [4, 6], [0, 7], [5, 7]
    ];
    return path(
      'M0 786 Q440 710 880 768 T1600 726 V900 H0 Z',
      palette.primary,
      'none',
      0,
      0.1
    ) +
    edges.map(([a, b]) =>
      line(nodes[a][0], nodes[a][1], nodes[b][0], nodes[b][1], palette.primary, 1.5, 0.34)
    ).join('') +
    nodes.map(([nx, ny], idx) =>
      circle(nx, ny, idx % 3 === 0 ? 7 : 4.5, idx % 2 === 0 ? palette.accent : palette.primary, 'none', 0, 0.72)
    ).join('');
  }

  if (ctx.dna.motif === 'waves') {
    return path(
      'M0 776 C360 722 680 824 1080 762 S1420 730 1600 770 V900 H0 Z',
      palette.primary,
      'none',
      0,
      0.1
    ) +
    path(
      'M0 834 C420 792 840 868 1260 812 S1480 800 1600 832 V900 H0 Z',
      palette.accent,
      'none',
      0,
      0.11
    ) +
    path(
      'M0 738 C380 684 740 774 1140 718 S1440 694 1600 732',
      'none',
      palette.primary,
      2.2,
      0.46
    ) +
    path(
      'M0 768 C400 718 760 806 1160 752 S1450 728 1600 762',
      'none',
      palette.accent,
      1.6,
      0.4
    );
  }

  if (ctx.dna.motif === 'mountain' || ctx.dna.motif === 'leaf') {
    return path(
      'M0 742 Q180 658 340 704 Q520 756 680 652 Q860 580 1040 688 Q1320 600 1600 725 V900 H0 Z',
      palette.primary,
      'none',
      0,
      0.13
    ) +
    path(
      'M0 826 Q320 742 580 796 Q840 838 1120 734 Q1360 662 1600 802 V900 H0 Z',
      palette.accent,
      'none',
      0,
      0.11
    );
  }

  return path(
    'M0 738 C306 626 558 738 826 724 C1092 704 1320 622 1600 696 V900 H0 Z',
    palette.primary,
    'none',
    0,
    0.12
  ) +
  path(
    'M0 804 C360 694 642 854 955 764 S1405 676 1600 770 V900 H0 Z',
    palette.accent,
    'none',
    0,
    0.1
  ) +
  path(
    'M0 858 C303 772 590 906 953 814 Q1300 722 1600 832 V900 H0 Z',
    palette.primary,
    'none',
    0,
    0.12
  ) +
  path(
    'M0 764 C415 654 678 796 1007 716 S1400 660 1600 724',
    'none',
    palette.primary,
    2,
    0.42
  );
}

function editorialRightArt(ctx, palette) {
  switch (ctx.dna.motif) {
    case 'grid':
      return svg(
        1130,
        150,
        390,
        600,
        repeat(6, i => line(36 + i * 64, 52, 36 + i * 64, 548, palette.primary, 1, 0.24)) +
        repeat(8, j => line(36, 52 + j * 70, 356, 52 + j * 70, palette.primary, 1, 0.22)) +
        path('M36 472 L100 332 L164 402 L228 262 L292 192 L356 122', 'none', palette.primary, 3, 0.78) +
        [[36, 472], [100, 332], [164, 402], [228, 262], [292, 192], [356, 122]].map(([nx, ny], idx) =>
          circle(nx, ny, idx === 5 ? 10 : 6.5, idx === 5 ? palette.accent : palette.bg, palette.primary, 2.5)
        ).join('') +
        rect(228, 122, 128, 70, palette.primary, 'none', 0, 4, 0.14) +
        rect(100, 262, 128, 70, palette.accent, 'none', 0, 4, 0.16)
      );

    case 'prism':
      return svg(
        1130,
        150,
        390,
        600,
        polygon([[56, 468], [195, 290], [334, 468]], palette.primary, 'none', 0, 0.18) +
        polygon([[96, 366], [235, 188], [344, 366]], palette.accent, 'none', 0, 0.22) +
        polygon([[46, 264], [185, 86], [308, 264]], 'none', palette.primary, 2.2, 0.72) +
        line(195, 64, 195, 536, palette.primary, 1.2, 0.34, '6 8') +
        circle(185, 86, 7, palette.accent) +
        circle(235, 188, 7, palette.primary) +
        circle(195, 290, 7, palette.accent)
      );

    case 'leaf':
      return svg(
        1130,
        150,
        390,
        600,
        path('M195 524 C78 430 62 248 195 78 C328 248 312 430 195 524 Z', palette.primary, palette.primary, 2, 0.14) +
        path('M195 524 C108 424 102 276 195 138 C288 276 282 424 195 524 Z', 'none', palette.primary, 1.8, 0.62) +
        line(195, 96, 195, 548, palette.primary, 2.2, 0.68) +
        path('M195 232 Q146 212 114 176 M195 314 Q248 290 278 252 M195 396 Q142 374 114 338', 'none', palette.accent, 1.8, 0.64) +
        path('M36 490 H136 L154 456 L176 516 L195 436 L214 504 L236 490 H354', 'none', palette.accent, 2.4, 0.72)
      );

    case 'contour':
      return svg(
        1130,
        150,
        390,
        600,
        repeat(6, idx => {
          const s = idx * 24;
          return path(
            `M${44 + s * 0.45} ${498 - s * 0.35} C${36 + s * 0.5} ${280 - s * 0.25} ${128 + s * 0.2} ${96 + s * 0.7} ${212} ${118 + s * 0.55} ` +
            `C${312 - s * 0.4} ${142 + s * 0.5} ${352 - s * 0.5} ${340 - s * 0.2} ${312 - s * 0.45} ${472 - s * 0.45} ` +
            `C${256 - s * 0.2} ${548 - s * 0.6} ${112 + s * 0.35} ${552 - s * 0.5} ${44 + s * 0.45} ${498 - s * 0.35} Z`,
            'none',
            idx % 2 === 0 ? palette.primary : palette.accent,
            idx === 0 ? 2.2 : 1.3,
            0.66 - idx * 0.08
          );
        }) +
        line(40, 530, 350, 530, palette.primary, 1.3, 0.38)
      );

    default:
      // mckinsey-consulting-noimg & double-rule: ultra-clean architectural proportion frame, zero decorative fluff
      return svg(
        1130,
        150,
        390,
        600,
        rect(38, 60, 314, 480, 'none', palette.primary, 1.4, 0, 0.45) +
        rect(56, 78, 278, 444, 'none', palette.primary, 0.9, 0, 0.24) +
        line(38, 232, 352, 232, palette.accent, 2.5, 0.72) +
        line(195, 232, 195, 540, palette.primary, 1.2, 0.34) +
        rect(56, 252, 122, 130, palette.primary, 'none', 0, 0, 0.14) +
        rect(212, 396, 122, 126, palette.accent, 'none', 0, 0, 0.18)
      );
  }
}

function archInteriorArt(ctx, palette) {
  switch (ctx.dna.motif) {
    case 'rays':
      return repeat(9, i => {
        const angle = (-150 + i * 15) * Math.PI / 180;
        return line(1211, 790, 1211 + Math.cos(angle) * 340, 790 + Math.sin(angle) * 340, i % 2 === 0 ? palette.accent : palette.primary, i === 4 ? 2.6 : 1.3, 0.52);
      }) + circle(1211, 790, 26, palette.accent, 'none', 0, 0.72);

    case 'orbit':
      return ellipse(1211, 560, 188, 72, 'none', palette.accent, 2.2, 0.74) +
        ellipse(1211, 560, 78, 196, 'none', palette.primary, 1.6, 0.56) +
        circle(1211, 560, 18, palette.accent, 'none', 0, 0.85) +
        circle(1386, 542, 8, palette.primary, 'none', 0, 0.85) +
        circle(1162, 386, 7, palette.accent, 'none', 0, 0.85);

    case 'skyline':
      return [
        [1020, 250, 62], [1096, 345, 70], [1182, 412, 68], [1266, 310, 64], [1346, 224, 58]
      ].map(([x, h, w], idx) =>
        rect(x, 900 - h, w, h, idx === 2 ? palette.accent : palette.primary, 'none', 0, 2, 0.18 + idx * 0.03) +
        line(x, 900 - h, x + w, 900 - h, palette.accent, 2.2, 0.72)
      ).join('');

    case 'double-rule':
      return line(1042, 468, 1380, 468, palette.accent, 2.2, 0.76) +
        line(1042, 478, 1380, 478, palette.primary, 1.2, 0.52) +
        polygon([[1211, 456], [1228, 473], [1211, 490], [1194, 473]], palette.accent, 'none', 0, 0.88) +
        repeat(4, idx => line(1070 + idx * 94, 532, 1070 + idx * 94, 868, palette.primary, 1.4, 0.34));

    default:
      // bars (finance-navy-champagne)
      return repeat(5, index => {
        const x = 1004 + index * 83;
        const height = 115 + index * 70;
        return rect(x, 900 - height, 61, height, index === 4 ? palette.accent : palette.primary, 'none', 0, 0, 0.14 + index * 0.038);
      }) + path('M1004 784 H1087 V714 H1170 V644 H1253 V574 H1336 V504 H1397', 'none', palette.accent, 2.5, 0.76);
  }
}

function hudHeroArt(ctx, palette) {
  const gridLines = repeat(13, index => line(10 + index * 40, 0, 10 + index * 40, 650, palette.primary, 1, 0.09)) +
    repeat(16, index => line(0, 16 + index * 40, 500, 16 + index * 40, palette.primary, 1, 0.09));

  if (ctx.styleKey === 'stategrid-particle-noimg') {
    // High-voltage transmission tower & load dispatch network
    return gridLines +
      path('M250 76 L170 540 M250 76 L330 540 M154 206 H346 M126 312 H374 M176 426 H324 M192 206 L310 312 M308 206 L190 312 M186 312 L318 426 M314 312 L182 426', 'none', palette.primary, 2.3, 0.78) +
      path('M48 232 Q102 256 154 206 M346 206 Q398 256 452 232 M36 346 Q82 370 126 312 M374 312 Q418 370 464 346', 'none', palette.accent, 2, 0.74, '6 6') +
      [[250, 76], [154, 206], [346, 206], [126, 312], [374, 312], [250, 260]].map(([x, y], i) =>
        circle(x, y, i === 0 || i === 5 ? 9 : 6, palette.bg, palette.accent, 2.6)
      ).join('');
  }

  if (ctx.styleKey === 'industrial-deep-blue') {
    // Precision industrial gantry / equipment cross-section schematic
    return gridLines +
      rect(64, 118, 372, 412, palette.primary, palette.primary, 2.2, 4, 0.1) +
      rect(64, 118, 372, 412, 'none', palette.primary, 2.2, 4, 0.76) +
      rect(112, 168, 276, 146, 'none', palette.accent, 2, 2, 0.84) +
      rect(112, 344, 126, 138, palette.primary, palette.primary, 1.6, 2, 0.2) +
      rect(262, 344, 126, 138, 'none', palette.primary, 1.6, 2, 0.65) +
      circle(250, 241, 46, 'none', palette.accent, 2.6, 0.9) +
      circle(250, 241, 14, palette.accent) +
      line(34, 241, 466, 241, palette.accent, 1.2, 0.45, '8 6') +
      line(250, 72, 250, 568, palette.accent, 1.2, 0.45, '8 6');
  }

  if (ctx.styleKey === 'industrial-schneider-green') {
    // Smart energy distribution bus & green circuit nodes
    return gridLines +
      rect(176, 212, 148, 148, palette.primary, palette.primary, 2.4, 10, 0.14) +
      rect(176, 212, 148, 148, 'none', palette.primary, 2.4, 10, 0.85) +
      path('M250 74 V212 M250 360 V548 M64 286 H176 M324 286 H436 M176 244 H104 V142 H176 M324 328 H396 V456 H324', 'none', palette.primary, 2.4, 0.76) +
      path('M228 292 L254 246 L250 282 L274 282 L246 330 L250 292 Z', palette.accent, 'none', 0, 0.92) +
      [[250, 74], [250, 548], [64, 286], [436, 286], [104, 142], [396, 456]].map(([x, y]) =>
        circle(x, y, 8, palette.bg, palette.accent, 2.6)
      ).join('');
  }

  if (ctx.styleKey === 'tech-siemens-precision') {
    // Precision orthogonal CAD coordinate crosshair & concentric caliper
    return gridLines +
      circle(250, 310, 186, 'none', palette.primary, 1.6, 0.45) +
      circle(250, 310, 128, 'none', palette.accent, 2.2, 0.82, '14 8') +
      circle(250, 310, 62, palette.primary, palette.primary, 1.6, 0.14) +
      line(34, 310, 466, 310, palette.primary, 1.5, 0.65) +
      line(250, 86, 250, 534, palette.primary, 1.5, 0.65) +
      rect(96, 156, 308, 308, 'none', palette.primary, 1.3, 0, 0.42) +
      repeat(12, i => {
        const angle = i * Math.PI / 6;
        return line(250 + Math.cos(angle) * 168, 310 + Math.sin(angle) * 168, 250 + Math.cos(angle) * 186, 310 + Math.sin(angle) * 186, palette.accent, 2.2, 0.8);
      }) +
      circle(250, 310, 9, palette.accent);
  }

  // Default tech-indigo-nebula: hexagonal crystal + orbital arcs
  return gridLines +
    polygon([[250, 57], [424, 160], [424, 425], [250, 566], [76, 425], [76, 160]], palette.primary, palette.primary, 2.5, 0.13) +
    polygon([[250, 57], [424, 160], [424, 425], [250, 566], [76, 425], [76, 160]], 'none', palette.primary, 2.3, 0.75) +
    path('M250 57 V566 M76 160 L250 278 L424 160 M76 425 L250 278 L424 425 M76 160 L424 425 M424 160 L76 425', 'none', palette.primary, 1.6, 0.62) +
    polygon([[250, 155], [345, 214], [345, 379], [250, 460], [155, 379], [155, 214]], 'none', palette.accent, 2, 0.85) +
    circle(250, 278, 41, 'none', palette.accent, 3, 0.9) +
    circle(250, 278, 12, palette.accent) +
    [[250, 57], [424, 160], [424, 425], [250, 566], [76, 425], [76, 160]].map(([x, y]) =>
      circle(x, y, 7, palette.bg, palette.accent, 2.5)
    ).join('') +
    line(250, 0, 250, 645, palette.accent, 1.1, 0.42, '6 9') +
    line(20, 278, 480, 278, palette.accent, 1.1, 0.42, '6 9');
}

function academicTopEmblem(ctx, palette) {
  switch (ctx.dna.motif) {
    case 'skyline':
      // Symmetrical civic architectural columns (gov-blue-gold)
      return path('M14 78 H116 M22 36 L65 12 L108 36 Z', 'none', palette.primary, 2.8) +
        [32, 54, 76, 98].map(x => line(x, 38, x, 76, palette.primary, 3.2)).join('') +
        circle(65, 26, 4, palette.accent);

    case 'ribbon':
      // Ceremonial radiating diamond emblem (gov-red-gold)
      return polygon([[65, 10], [88, 46], [65, 82], [42, 46]], 'none', palette.accent, 2.8) +
        polygon([[65, 26], [77, 46], [65, 66], [53, 46]], palette.accent, 'none', 0, 0.85) +
        line(12, 46, 36, 46, palette.primary, 2.2) +
        line(94, 46, 118, 46, palette.primary, 2.2) +
        line(24, 34, 42, 40, palette.accent, 1.6, 0.7) +
        line(106, 34, 88, 40, palette.accent, 1.6, 0.7);

    case 'bars':
      // Executive ascending bars & trend arrow (business-navy-gold)
      return rect(24, 54, 16, 26, palette.primary, 'none', 0, 2, 0.65) +
        rect(48, 40, 16, 40, palette.primary, 'none', 0, 2, 0.85) +
        rect(72, 26, 16, 54, palette.accent, 'none', 0, 2, 0.92) +
        rect(96, 14, 16, 66, palette.accent, 'none', 0, 2, 1) +
        line(16, 82, 118, 82, palette.primary, 2);

    case 'prism':
      // Precision flagship silicon chip / crystal (tech-obsidian-gold)
      return rect(39, 20, 52, 52, 'none', palette.accent, 2.8, 4) +
        rect(51, 32, 28, 28, palette.accent, 'none', 0, 2, 0.35) +
        [49, 65, 81].map(x => line(x, 8, x, 20, palette.primary, 2.4) + line(x, 72, x, 84, palette.primary, 2.4)).join('') +
        [30, 46, 62].map(y => line(27, y, 39, y, palette.primary, 2.4) + line(91, y, 103, y, palette.primary, 2.4)).join('');

    default:
      // Academic open book (academic-blue-white)
      return path('M10 16 Q35 7 65 25 Q95 7 120 16 V73 Q95 64 65 82 Q35 64 10 73 Z', 'none', palette.primary, 3) +
        path('M65 25 V82 M22 30 Q40 25 54 37 M22 44 Q40 39 54 51 M76 37 Q92 25 108 30 M76 51 Q92 39 108 44', 'none', palette.primary, 2.1, 0.8) +
        path('M47 8 L65 2 L83 8', 'none', palette.accent, 2.6);
  }
}

export const COVER_RENDERERS = Object.freeze({
  'horizon-glow'(ctx) {
    const palette = theme(ctx, 'cover');
    const surface = surfaceFor(ctx, 'cover');
    const glowId = svgId(ctx, 'cover_horizon_glow');

    const graphic = fullSvg(
      definition(
        radialGradient(glowId, [
          [0, palette.accentBase, palette.dark ? 0.28 : 0.15],
          [52, palette.primaryBase, palette.dark ? 0.12 : 0.065],
          [100, palette.primaryBase, 0]
        ])
      ) +
      circle(800, 700, 470, localPaint(glowId)) +
      coverScenery(ctx, palette) +
      line(0, 652, 1600, 652, palette.primary, 1.5, 0.28) +
      line(574, 652, 1026, 652, palette.accent, 2.5, 0.55)
    );

    const showMotif = !['pulse', 'network', 'waves'].includes(ctx.dna.motif);

    return pageBox(
      `background:linear-gradient(180deg,${palette.bg},${palette.end});color:${palette.ink};`,
      surface.bgSvg +
      (showMotif ? motifFor(ctx, 'cover') : '') +
      graphic +
      text(
        ctx,
        ctx.copy.coverTitle,
        [120, 224, 1360, 210],
        88,
        palette.ink,
        { align: 'center', minimum: 76, rows: 2, weight: 750 }
      ) +
      coverSubtitle(
        ctx,
        [230, 466, 1140, 56],
        30,
        palette.muted,
        'center'
      )
    );
  },

  'editorial-split-stripe'(ctx) {
    const palette = theme(ctx, 'cover');
    const surface = surfaceFor(ctx, 'cover');

    const rightBackground = mix(
      palette.end,
      palette.primaryBase,
      palette.dark ? 0.24 : 0.13
    );

    const architecture = fullSvg(
      rect(1080, 0, 520, 900, rightBackground) +
      rect(1048, 0, 12, 900, palette.primaryBase) +
      line(1098, 86, 1098, 814, palette.primary, 1, 0.33) +
      line(1130, 150, 1520, 150, palette.primary, 1.2, 0.42) +
      line(1130, 750, 1520, 750, palette.primary, 1.2, 0.42) +
      path(
        'M1130 202 V150 H1182 M1468 750 H1520 V698',
        'none',
        palette.accent,
        3,
        0.7
      )
    );

    const illustration = editorialRightArt(ctx, palette);

    return pageBox(
      surface.bgStyle,
      surface.bgSvg +
      architecture +
      motifFor(ctx, 'cover') +
      illustration +
      text(
        ctx,
        ctx.copy.coverTitle,
        [112, 245, 860, 235],
        82,
        palette.ink,
        { minimum: 76, rows: 2, weight: 750 }
      ) +
      coverSubtitle(ctx, [116, 524, 820, 72], 28, palette.muted)
    );
  },

  'swiss-overlapping-rings'(ctx) {
    const palette = theme(ctx, 'cover');
    const surface = surfaceFor(ctx, 'cover');

    const geometry = fullSvg(
      circle(1125, 440, 132, palette.accentBase, 'none', 0, 0.95) +
      circle(1300, 440, 210, 'none', palette.ink, 3) +
      line(1390, 110, 1390, 205, palette.ink, 1.4, 0.34) +
      rect(116, 548, 142, 5, palette.accentBase)
    );

    return pageBox(
      surface.bgStyle,
      surface.bgSvg +
      motifFor(ctx, 'cover') +
      geometry +
      text(
        ctx,
        ctx.copy.coverTitle,
        [112, 296, 910, 210],
        90,
        palette.ink,
        { minimum: 76, rows: 2, weight: 800 }
      ) +
      coverSubtitle(ctx, [116, 582, 780, 50], 28, palette.muted)
    );
  },

  'arch-bleed-band'(ctx) {
    const palette = theme(ctx, 'cover');
    const surface = surfaceFor(ctx, 'cover');
    const archId = svgId(ctx, 'cover_arch');

    const arch = fullSvg(
      definition(
        linearGradient(
          archId,
          [
            [0, palette.primaryBase, 0.22],
            [48, palette.accentBase, 0.12],
            [100, palette.primaryBase, 0.28]
          ],
          0,
          0,
          1,
          1
        )
      ) +
      path(
        'M906 900 V381 A305 305 0 0 1 1516 381 V900 Z',
        localPaint(archId)
      ) +
      path(
        'M906 900 V381 A305 305 0 0 1 1516 381 V900',
        'none',
        palette.accent,
        5,
        0.82
      ) +
      path(
        'M966 900 V381 A245 245 0 0 1 1456 381 V900',
        'none',
        palette.primary,
        2,
        0.8
      ) +
      archInteriorArt(ctx, palette) +
      line(112, 492, 260, 492, palette.accent, 3.5, 0.95)
    );

    return pageBox(
      surface.bgStyle,
      surface.bgSvg +
      arch +
      motifFor(ctx, 'cover') +
      text(
        ctx,
        ctx.copy.coverTitle,
        [110, 246, 790, 230],
        80,
        palette.ink,
        { minimum: 76, rows: 2, weight: 750 }
      ) +
      coverSubtitle(ctx, [114, 516, 730, 70], 28, palette.muted)
    );
  },

  'oriental-scroll-seal'(ctx) {
    const palette = theme(ctx, 'cover');
    const surface = surfaceFor(ctx, 'cover');
    const sealColor = readable(palette.accentBase, palette.bg, 3.5);
    const subColor = mix(palette.ink, palette.muted, 0.35);
    const fade1 = svgId(ctx, 'oriental_m1');
    const fade2 = svgId(ctx, 'oriental_m2');
    const fade3 = svgId(ctx, 'oriental_m3');

    // P1-03: Bleed smoothly to y=900 with horizontal ink-wash fade on right edge; Dunhuang uses serene dune ribbons + lotus
    const mountains = ctx.dna.motif === 'lotus'
      ? svg(
          0,
          360,
          1080,
          540,
          definition(
            linearGradient(fade1, [[0, palette.primaryBase, 0.14], [72, palette.primaryBase, 0.09], [100, palette.primaryBase, 0]]) +
            linearGradient(fade2, [[0, palette.accentBase, 0.13], [68, palette.accentBase, 0.08], [100, palette.accentBase, 0]])
          ) +
          path('M0 370 Q240 278 520 338 T1080 392 V540 H0 Z', localPaint(fade1)) +
          path('M0 434 Q280 356 610 416 T1080 462 V540 H0 Z', localPaint(fade2)) +
          path('M64 388 Q280 318 560 368 T960 402', 'none', palette.accent, 1.8, 0.48)
        )
      : svg(
          0,
          340,
          1120,
          560,
          definition(
            linearGradient(fade1, [[0, palette.primaryBase, 0.12], [70, palette.primaryBase, 0.09], [100, palette.primaryBase, 0]]) +
            linearGradient(fade2, [[0, palette.primaryBase, 0.16], [74, palette.primaryBase, 0.11], [100, palette.primaryBase, 0]]) +
            linearGradient(fade3, [[0, palette.accentBase, 0.1], [72, palette.accentBase, 0.07], [100, palette.accentBase, 0]])
          ) +
          path(
            'M0 358 Q116 292 184 198 Q248 102 320 192 Q374 248 456 164 ' +
            'Q518 112 586 154 Q662 214 756 268 Q890 334 1120 388 V560 H0 Z',
            localPaint(fade1)
          ) +
          path(
            'M0 412 Q108 358 198 278 Q288 206 386 286 Q468 344 568 272 ' +
            'Q672 224 786 322 Q934 398 1120 442 V560 H0 Z',
            localPaint(fade2)
          ) +
          path(
            'M0 462 Q216 376 410 426 Q624 476 838 408 Q980 390 1120 472 V560 H0 Z',
            localPaint(fade3)
          ) +
          path(
            'M86 436 Q268 412 430 434 T790 428',
            'none',
            palette.primary,
            1.3,
            0.36
          )
        );

    const details = fullSvg(
      rect(1375, 132, 3, 500, palette.primary, 'none', 0, 0, 0.75) +
      rect(1330, 652, 82, 82, 'none', sealColor, 3, 2) +
      rect(1337, 659, 68, 68, 'none', sealColor, 1.4, 1) +
      path(
        'M1348 672 H1365 V691 H1348 V713 H1365 ' +
        'M1376 672 H1394 V689 H1378 V713 H1394 ' +
        'M1371 670 V715',
        'none',
        sealColor,
        3.2,
        0.9
      )
    );

    return pageBox(
      surface.bgStyle,
      surface.bgSvg +
      (ctx.dna.motif === 'mountain' ? '' : motifFor(ctx, 'cover')) +
      mountains +
      details +
      verticalText(
        ctx,
        ctx.copy.coverTitle,
        [1020, 120, 310, 590],
        76,
        palette.ink,
        { maxColumns: 2, gap: 6, columnGap: 32, weight: 700 }
      ) +
      verticalText(
        ctx,
        ctx.copy.coverSubtitle,
        [862, 143, 124, 536],
        28,
        subColor,
        {
          maxColumns: 3,
          gap: 4,
          columnGap: 12,
          weight: 500,
          role: 'body'
        }
      )
    );
  },

  'hud-corner-monolith'(ctx) {
    const palette = theme(ctx, 'cover');
    const surface = surfaceFor(ctx, 'cover');

    const corners = [
      [64, 58, 1, 1],
      [1536, 58, -1, 1],
      [64, 842, 1, -1],
      [1536, 842, -1, -1]
    ].map(([x, y, horizontal, vertical]) =>
      path(
        `M${x + horizontal * 58} ${y} H${x} V${y + vertical * 58}`,
        'none',
        palette.primary,
        3.5
      ) +
      path(
        `M${x + horizontal * 34} ${y + vertical * 10} ` +
        `H${x + horizontal * 10} V${y + vertical * 34}`,
        'none',
        palette.accent,
        1.3,
        0.7
      )
    ).join('');

    const technical = svg(
      980,
      120,
      500,
      650,
      hudHeroArt(ctx, palette)
    );

    return pageBox(
      surface.bgStyle,
      surface.bgSvg +
      motifFor(ctx, 'cover') +
      fullSvg(corners) +
      technical +
      fullSvg(
        path('M116 243 H261 L284 220 H386', 'none', palette.accent, 3, 0.85) +
        circle(116, 243, 5, palette.accent)
      ) +
      text(
        ctx,
        ctx.copy.coverTitle,
        [116, 278, 850, 200],
        78,
        palette.ink,
        { minimum: 76, rows: 2, weight: 800 }
      ) +
      coverSubtitle(ctx, [120, 512, 780, 64], 28, palette.muted)
    );
  },

  'academic-double-frame'(ctx) {
    const palette = theme(ctx, 'cover');
    const surface = surfaceFor(ctx, 'cover');

    const outline = fullSvg(
      rect(54, 48, 1492, 804, 'none', palette.primary, 4) +
      rect(72, 66, 1456, 768, 'none', palette.primary, 1, 0, 0.78) +
      line(470, 518, 765, 518, palette.primary, 2, 0.72) +
      line(835, 518, 1130, 518, palette.primary, 2, 0.72) +
      polygon(
        [[800, 508], [810, 518], [800, 528], [790, 518]],
        palette.accent
      ) +
      [
        [72, 66], [1528, 66], [72, 834], [1528, 834]
      ].map(([x, y]) =>
        polygon(
          [[x, y - 7], [x + 7, y], [x, y + 7], [x - 7, y]],
          palette.accent
        )
      ).join('')
    );

    const symbol = svg(
      735,
      156,
      130,
      94,
      academicTopEmblem(ctx, palette)
    );

    return pageBox(
      surface.bgStyle,
      surface.bgSvg +
      motifFor(ctx, 'cover') +
      outline +
      symbol +
      text(
        ctx,
        ctx.copy.coverTitle,
        [180, 292, 1240, 190],
        78,
        palette.ink,
        { align: 'center', minimum: 76, rows: 2, weight: 750 }
      ) +
      coverSubtitle(
        ctx,
        [250, 555, 1100, 68],
        28,
        palette.muted,
        'center'
      )
    );
  },

  'magazine-giant-type'(ctx) {
    const palette = theme(ctx, 'cover');
    const surface = surfaceFor(ctx, 'cover');
    const title = String(ctx.copy.coverTitle).trim();

    const explicit = title.split(/\r?\n/).map(part => part.trim());

    if (explicit.length > 2) {
      throw new RangeError(`Magazine cover requires at most two lines: ${title}`);
    }

    const lines = explicit.length === 2
      ? explicit
      : balancedSplit(title, 1240 / 76);

    if (!lines) {
      throw new RangeError(`Magazine title exceeds two lines: ${title}`);
    }

    let size = 108;

    while (
      size > 76 &&
      (
        textUnits(lines[0]) * size > 1410 ||
        textUnits(lines[1] ?? '') * size > 1240
      )
    ) {
      size -= 1;
    }

    const detail = fullSvg(
      rect(90, 536, 126, 8, palette.accentBase) +
      line(1295, 694, 1478, 694, palette.primary, 1.5, 0.6) +
      line(1478, 622, 1478, 694, palette.primary, 1.5, 0.6) +
      circle(1478, 694, 5, palette.accent)
    );

    return pageBox(
      surface.bgStyle,
      surface.bgSvg +
      motifFor(ctx, 'cover') +
      detail +
      text(
        ctx,
        lines[0],
        [88, 160, 1410, 164],
        size,
        palette.ink,
        { weight: 800 }
      ) +
      text(
        ctx,
        lines[1] ?? '',
        [260, 345, 1240, 164],
        size,
        readable(palette.primaryBase, palette.bg, 4.5),
        { weight: 800 }
      ) +
      coverSubtitle(ctx, [266, 570, 1020, 84], 30, palette.muted)
    );
  }
});

function medallionIcon(index, color) {
  switch (index) {
    case 0:
      return path(
        'M16 48 V23 L32 13 L48 23 V48 M11 48 H53 M25 48 V36 H39 V48',
        'none',
        color,
        2.5
      ) +
      line(24, 27, 27, 27, color, 2.5) +
      line(37, 27, 40, 27, color, 2.5);

    case 1:
      return rect(10, 13, 44, 35, 'none', color, 2.5, 3) +
        path(
          'M17 39 L26 30 L34 35 L47 22 M40 22 H47 V29',
          'none',
          color,
          2.5
        ) +
        line(25, 54, 39, 54, color, 2.5);

    case 2:
      return path(
        'M32 9 L54 21 L32 33 L10 21 Z M10 31 L32 43 L54 31 M10 41 L32 53 L54 41',
        'none',
        color,
        2.5
      );

    case 3:
      return path(
        'M19 12 H45 V23 Q45 36 32 40 Q19 36 19 23 Z ' +
        'M19 17 H10 V23 Q10 32 21 33 M45 17 H54 V23 Q54 32 43 33 ' +
        'M32 40 V49 M22 52 H42',
        'none',
        color,
        2.5
      );

    default:
      throw new RangeError(`Unknown medallion icon: ${index}`);
  }
}

export const TOC_RENDERERS = Object.freeze({
  'vertical-rl-scroll'(ctx) {
    const palette = theme(ctx, 'toc');
    const surface = surfaceFor(ctx, 'toc');
    const entries = tocEntries(ctx);
    const positions = [1050, 790, 530, 270];

    const rail = fullSvg(
      line(210, 140, 1285, 140, palette.primary, 1.5, 0.52) +
      line(210, 750, 1285, 750, palette.primary, 1.5, 0.52) +
      line(1285, 140, 1285, 750, palette.primary, 1.1, 0.34) +
      circle(210, 140, 4, palette.accent) +
      circle(210, 750, 4, palette.accent) +
      rect(1360, 510, 52, 52, 'none', palette.accent, 2.3, 1) +
      rect(1366, 516, 40, 40, 'none', palette.accent, 1.1, 1) +
      path(
        'M1376 525 H1397 V535 H1376 V546 H1397',
        'none',
        palette.accent,
        2.2
      )
    );

    const scrolls = entries.map(({ title, number }, index) => {
      const x = positions[index];

      const decoration = svg(
        x,
        180,
        180,
        530,
        rect(12, 8, 156, 514, palette.wash, 'none', 0, 1, 0.58) +
        line(20, 8, 20, 522, palette.primary, 1.1, 0.46) +
        line(160, 8, 160, 522, palette.primary, 1.1, 0.46) +
        line(50, 100, 130, 100, palette.accent, 1.5, 0.8) +
        rect(4, 3, 172, 9, palette.primary, 'none', 0, 4, 0.6) +
        rect(4, 518, 172, 9, palette.primary, 'none', 0, 4, 0.6) +
        circle(90, 483, 4, palette.accent)
      );

      return decoration +
        numberText(
          ctx,
          number,
          [x + 14, 200, 152, 66],
          54,
          palette.primary,
          { weight: 500 }
        ) +
        verticalText(
          ctx,
          title,
          [x + 25, 300, 130, 344],
          34,
          palette.ink,
          { maxColumns: 2, gap: 6, columnGap: 16, weight: 650 }
        );
    }).join('');

    return box(
      0,
      0,
      1600,
      900,
      `overflow:hidden;isolation:isolate;${surface.bgStyle}`,
      surface.bgSvg +
      motifFor(ctx, 'toc') +
      rail +
      verticalText(
        ctx,
        '目录',
        [1330, 150, 110, 320],
        72,
        palette.ink,
        { gap: 24, weight: 750 }
      ) +
      scrolls
    );
  },

  'hex-medallion-4col'(ctx) {
    const palette = theme(ctx, 'toc');
    const surface = surfaceFor(ctx, 'toc');
    const entries = tocEntries(ctx);
    const positions = [104, 460, 816, 1172];

    const columns = entries.map(({ title, number }, index) => {
      const x = positions[index];
      const badgeColor = index % 2 === 0
        ? palette.primaryBase
        : mix(palette.primaryBase, palette.accentBase, 0.18);

      const badgeInk = luminance(badgeColor) < 0.34 ? WHITE : inkOn(badgeColor);
      const badgeId = svgId(ctx, `toc_hex_${index}`);
      const badgeEnd = mix(badgeColor, badgeInk, 0.09);

      const panel = box(
        x,
        238,
        324,
        455,
        `${surface.cardStyle}border-radius:${ctx.dna.surface === 'hud' ? 2 : 12}px;`
      );

      const badge = svg(
        x + 86,
        278,
        152,
        152,
        definition(
          linearGradient(
            badgeId,
            [[0, badgeColor], [100, badgeEnd]],
            0,
            0,
            1,
            1
          )
        ) +
        polygon(
          regularPolygon(76, 76, 73, 6),
          'none',
          badgeColor,
          1.3,
          0.26
        ) +
        polygon(
          regularPolygon(76, 76, 66, 6),
          localPaint(badgeId)
        ) +
        group(medallionIcon(index, badgeInk), 1, 'translate(44 44)')
      );

      const marker = svg(
        x + 112,
        553,
        100,
        4,
        line(4, 2, 96, 2, palette.border, 1.5)
      );

      return panel +
        badge +
        marker +
        text(
          ctx,
          title,
          [x + 18, 450, 288, 88],
          32,
          palette.cardInk,
          { minimum: 24, rows: 2, align: 'center', weight: 700 }
        ) +
        numberText(
          ctx,
          number,
          [x + 26, 572, 272, 69],
          40,
          readable(palette.primaryBase, palette.card, 4.5),
          { weight: 600 }
        );
    }).join('');

    return box(
      0,
      0,
      1600,
      900,
      `overflow:hidden;isolation:isolate;${surface.bgStyle}`,
      surface.bgSvg +
      motifFor(ctx, 'toc') +
      text(
        ctx,
        '目录',
        [90, 78, 1420, 90],
        64,
        palette.ink,
        { align: 'center', weight: 750 }
      ) +
      fullSvg(
        line(630, 123, 699, 123, palette.primary, 1.5, 0.55) +
        line(901, 123, 970, 123, palette.primary, 1.5, 0.55)
      ) +
      columns
    );
  },

  'chamfer-hud-2x2'(ctx) {
    const palette = theme(ctx, 'toc');
    const surface = surfaceFor(ctx, 'toc');
    const entries = tocEntries(ctx);

    const tiles = entries.map(({ title, number }, index) => {
      const x = index % 2 === 0 ? 110 : 822;
      const y = index < 2 ? 230 : 492;
      const panelColor = mix(palette.card, palette.primaryBase, palette.dark ? 0.075 : 0.035);
      const titleInk = readable(palette.ink, panelColor, 6);
      const numberInk = readable(palette.accentBase, panelColor, 4.5);

      const outline = svg(
        x,
        y,
        668,
        220,
        polygon(
          chamferPoints(2, 2, 664, 216, 26),
          panelColor,
          palette.primary,
          1.8,
          1
        ) +
        path(
          'M2 52 V28 L28 2 H132 M536 218 H640 L666 192 V170',
          'none',
          palette.accent,
          3.2
        ) +
        line(168, 42, 168, 178, palette.border, 1.5) +
        path('M590 19 H638 L650 31', 'none', palette.primary, 1.5, 0.65) +
        repeat(3, marker =>
          polygon(
            [
              [34 + marker * 15, 195],
              [42 + marker * 15, 195],
              [48 + marker * 15, 185],
              [40 + marker * 15, 185]
            ],
            palette.primary,
            'none',
            0,
            0.52
          )
        )
      );

      return outline +
        numberText(
          ctx,
          number,
          [x + 15, y + 54, 145, 112],
          70,
          numberInk,
          { weight: 650 }
        ) +
        text(
          ctx,
          title,
          [x + 192, y + 39, 444, 142],
          36,
          titleInk,
          { minimum: 24, rows: 2 }
        );
    }).join('');

    const headingDetail = svg(
      105,
      179,
      1390,
      20,
      line(0, 8, 262, 8, palette.primary, 3) +
      path('M262 8 H334 L347 2 H1390', 'none', palette.primary, 1.2, 0.45) +
      repeat(8, index =>
        path(
          `M${384 + index * 18} 15 l8 -12`,
          'none',
          palette.accent,
          3,
          0.6
        )
      )
    );

    return box(
      0,
      0,
      1600,
      900,
      `overflow:hidden;isolation:isolate;${surface.bgStyle}`,
      surface.bgSvg +
      motifFor(ctx, 'toc') +
      text(ctx, '目录', [105, 78, 900, 90], 66, palette.ink) +
      headingDetail +
      tiles
    );
  },

  'capsule-hairline-4col'(ctx) {
    const palette = theme(ctx, 'toc');
    const surface = surfaceFor(ctx, 'toc');
    const entries = tocEntries(ctx);
    const positions = [100, 454, 808, 1162];
    const ultraMinimal = ctx.styleKey === 'minimal-white' || ctx.styleKey === 'tech-apple-clean';

    const separators = fullSvg(
      [432, 786, 1140].map(x =>
        line(x, 278, x, 622, palette.hair, 1.4) +
        circle(x, 278, 3.5, palette.primary, 'none', 0, 0.6)
      ).join('')
    );

    const lists = entries.map(({ title, number }, index) => {
      const x = positions[index];
      const fill = index === 0 ? palette.primaryBase : palette.wash;
      const foreground = index === 0
        ? (luminance(fill) < 0.34 ? WHITE : inkOn(fill))
        : readable(palette.ink, ultraMinimal ? palette.bg : fill, 5);

      const headerShape = ultraMinimal && index > 0
        ? svg(
            x,
            300,
            310,
            70,
            line(24, 64, 286, 64, palette.border, 1.5) +
            line(24, 64, 92, 64, palette.accent, 3)
          )
        : svg(
            x,
            300,
            310,
            70,
            rect(
              1,
              1,
              308,
              68,
              fill,
              index === 0 ? fill : palette.border,
              1.2,
              34
            )
          );

      return headerShape +
        text(
          ctx,
          title,
          [x + 12, 300, 286, 70],
          30,
          foreground,
          { minimum: 24, align: 'center', weight: 650 }
        ) +
        numberText(
          ctx,
          number,
          [x, 412, 310, 132],
          106,
          palette.primary,
          { weight: 500 }
        ) +
        svg(
          x + 106,
          580,
          98,
          12,
          line(0, 6, 38, 6, palette.hair, 1.4) +
          circle(49, 6, 4, palette.accent) +
          line(60, 6, 98, 6, palette.hair, 1.4)
        );
    }).join('');

    return box(
      0,
      0,
      1600,
      900,
      `overflow:hidden;isolation:isolate;${surface.bgStyle}`,
      surface.bgSvg +
      motifFor(ctx, 'toc') +
      text(
        ctx,
        '目录',
        [100, 100, 1400, 90],
        64,
        palette.ink,
        { weight: 700 }
      ) +
      fullSvg(rect(104, 213, 90, 4, palette.accentBase)) +
      separators +
      lists
    );
  },

  'ring-dotted-rail'(ctx) {
    const palette = theme(ctx, 'toc');
    const surface = surfaceFor(ctx, 'toc');
    const entries = tocEntries(ctx);
    const centers = [230, 376, 522, 668];

    const ring = fullSvg(
      circle(390, 450, 232, 'none', palette.primary, 1.8, 0.62) +
      circle(390, 450, 199, 'none', palette.primary, 1, 0.25) +
      circle(390, 450, 154, palette.wash, 'none', 0, 0.78) +
      path(
        'M390 218 A232 232 0 0 1 622 450',
        'none',
        palette.accent,
        5,
        0.85
      ) +
      circle(390, 218, 7, palette.accent) +
      circle(622, 450, 7, palette.accent) +
      repeat(24, index => {
        const angle = index * Math.PI / 12;

        return line(
          390 + Math.cos(angle) * 207,
          450 + Math.sin(angle) * 207,
          390 + Math.cos(angle) * 215,
          450 + Math.sin(angle) * 215,
          palette.primary,
          1.2,
          0.45
        );
      })
    );

    const routes = entries.map(({ title, number }, index) => {
      const centerY = centers[index];
      const delta = centerY - 450;
      const startX = 390 + Math.sqrt(232 ** 2 - delta ** 2);

      return fullSvg(
        line(startX, centerY, 757, centerY, palette.primary, 1.5, 0.68, '4 8') +
        circle(startX, centerY, 5, palette.primary) +
        circle(780, centerY, 17, palette.wash, palette.primary, 1.8) +
        circle(780, centerY, 6, palette.accent) +
        line(985, centerY + 51, 1475, centerY + 51, palette.hair, 1.1)
      ) +
      numberText(
        ctx,
        number,
        [820, centerY - 44, 124, 88],
        56,
        palette.primary,
        { align: 'left', weight: 600 }
      ) +
      text(
        ctx,
        title,
        [985, centerY - 43, 510, 86],
        34,
        palette.ink,
        { minimum: 24, rows: 2, weight: 650 }
      );
    }).join('');

    return box(
      0,
      0,
      1600,
      900,
      `overflow:hidden;isolation:isolate;${surface.bgStyle}`,
      surface.bgSvg +
      motifFor(ctx, 'toc') +
      ring +
      text(
        ctx,
        '目录',
        [220, 395, 340, 110],
        64,
        palette.ink,
        { align: 'center', weight: 750 }
      ) +
      routes
    );
  },

  'academic-grid-cards'(ctx) {
    const palette = theme(ctx, 'toc');
    const surface = surfaceFor(ctx, 'toc');
    const entries = tocEntries(ctx);

    const sections = entries.map(({ title, number }, index) => {
      const x = index % 2 === 0 ? 96 : 812;
      const y = index < 2 ? 222 : 478;

      const geometry = svg(
        x,
        y,
        692,
        214,
        rect(1, 1, 690, 212, palette.card, palette.border, 1.5, 1) +
        rect(1, 1, 124, 5, palette.primary) +
        line(134, 45, 134, 169, palette.border, 1.2) +
        line(161, 151, 623, 151, palette.border, 1.1) +
        circle(643, 151, 4, palette.accent)
      );

      return geometry +
        numberText(
          ctx,
          number,
          [x + 15, y + 28, 104, 94],
          54,
          readable(palette.primaryBase, palette.card, 4.5),
          { weight: 700 }
        ) +
        text(
          ctx,
          title,
          [x + 164, y + 44, 486, 96],
          32,
          palette.cardInk,
          { minimum: 24, rows: 2, weight: 700 }
        );
    }).join('');

    const academicRule = fullSvg(
      line(96, 184, 1504, 184, palette.primary, 1.6, 0.7) +
      line(96, 190, 1504, 190, palette.primary, 0.8, 0.32) +
      polygon(
        [[1504, 177], [1511, 184], [1504, 191], [1497, 184]],
        palette.accent
      )
    );

    return box(
      0,
      0,
      1600,
      900,
      `overflow:hidden;isolation:isolate;${surface.bgStyle}`,
      surface.bgSvg +
      motifFor(ctx, 'toc') +
      text(
        ctx,
        '目录',
        [96, 76, 1408, 92],
        62,
        palette.ink,
        { weight: 750 }
      ) +
      academicRule +
      sections
    );
  },

  'slanted-parallelogram'(ctx) {
    const palette = theme(ctx, 'toc');
    const surface = surfaceFor(ctx, 'toc');
    const entries = tocEntries(ctx);
    const positions = [94, 450, 806, 1162];
    const staggered = ctx.styleKey === 'edu-fresh-mint' || ctx.styleKey === 'business-orange-white';
    const wireframe = ctx.styleKey === 'industrial-deep-blue';

    const slants = entries.map(({ title, number }, index) => {
      const x = positions[index];
      const yOff = staggered ? index * 24 : 0;
      const cardH = staggered ? 396 : 430;
      const topY = (staggered ? 226 : 246) + yOff;
      const solidFirst = !wireframe && index === 0;

      const fill = wireframe
        ? palette.card
        : solidFirst
          ? palette.primaryBase
          : mix(palette.card, palette.primaryBase, 0.035 + index * 0.028);

      const foreground = solidFirst
        ? (luminance(fill) < 0.34 ? WHITE : inkOn(fill))
        : readable(palette.ink, fill, 6);
      const numberColor = solidFirst
        ? (luminance(fill) < 0.34 ? WHITE : inkOn(fill))
        : readable(palette.primaryBase, fill, 4.5);

      const structure = svg(
        x,
        topY,
        336,
        cardH,
        polygon(
          [[41, 1], [335, 1], [295, cardH - 1], [1, cardH - 1]],
          fill,
          wireframe ? palette.primary : (solidFirst ? fill : palette.border),
          wireframe ? 2 : 1.5
        ) +
        path(
          'M41 2 H335 L332 28',
          'none',
          solidFirst ? palette.accentBase : (wireframe ? palette.accent : palette.primary),
          wireframe ? 4 : 3,
          0.9
        ) +
        line(64, Math.round(cardH * 0.47), 267, Math.round(cardH * 0.47), numberColor, 1.4, 0.45) +
        polygon(
          [[60, cardH - 63], [73, cardH - 63], [85, cardH - 77], [72, cardH - 77]],
          wireframe ? palette.accent : numberColor,
          'none',
          0,
          0.75
        )
      );

      return structure +
        numberText(
          ctx,
          number,
          [x + 44, topY + Math.round(cardH * 0.17), 250, 102],
          76,
          numberColor,
          { align: 'center', weight: 700 }
        ) +
        text(
          ctx,
          title,
          [x + 42, topY + Math.round(cardH * 0.54), 246, 105],
          31,
          foreground,
          { minimum: 24, rows: 2, align: 'center', weight: 700 }
        );
    }).join('');

    const mark = fullSvg(
      polygon(
        [[281, 117], [309, 117], [292, 151], [264, 151]],
        palette.accentBase
      ) +
      polygon(
        [[318, 117], [328, 117], [311, 151], [301, 151]],
        palette.primary
      )
    );

    return box(
      0,
      0,
      1600,
      900,
      `overflow:hidden;isolation:isolate;${surface.bgStyle}`,
      surface.bgSvg +
      motifFor(ctx, 'toc') +
      text(
        ctx,
        '目录',
        [96, 88, 1408, 94],
        66,
        palette.ink,
        { weight: 800 }
      ) +
      mark +
      slants
    );
  },

  'editorial-offset-list'(ctx) {
    const palette = theme(ctx, 'toc');
    const surface = surfaceFor(ctx, 'toc');
    const entries = tocEntries(ctx);

    const positions = [
      [506, 140, 970],
      [566, 302, 910],
      [626, 464, 850],
      [686, 626, 790]
    ];

    const sequence = entries.map(({ title, number }, index) => {
      const [x, y, width] = positions[index];

      const details = svg(
        x,
        y,
        width,
        126,
        line(0, 124, width, 124, palette.hair, 1.3) +
        line(0, 124, 84, 124, palette.primary, 2.6) +
        path(
          `M${width - 42} 56 H${width - 8} ` +
          `M${width - 20} 44 L${width - 8} 56 L${width - 20} 68`,
          'none',
          palette.primary,
          2,
          0.65
        )
      );

      return details +
        numberText(
          ctx,
          number,
          [x, y + 2, 132, 105],
          68,
          palette.primary,
          { align: 'left', weight: 500 }
        ) +
        text(
          ctx,
          title,
          [x + 158, y + 3, width - 224, 106],
          36,
          palette.ink,
          { minimum: 24, rows: 2, weight: 650 }
        );
    }).join('');

    return box(
      0,
      0,
      1600,
      900,
      `overflow:hidden;isolation:isolate;${surface.bgStyle}`,
      surface.bgSvg +
      motifFor(ctx, 'toc') +
      text(
        ctx,
        '目录',
        [96, 118, 440, 150],
        76,
        palette.ink,
        { weight: 750 }
      ) +
      fullSvg(
        rect(100, 292, 92, 5, palette.accentBase) +
        line(100, 313, 307, 313, palette.hair, 1)
      ) +
      sequence
    );
  }
});

export const DIVIDER_RENDERERS = Object.freeze({
  'bare-giant-gradient-num'(ctx) {
    const palette = theme(ctx, 'divider');
    const surface = surfaceFor(ctx, 'divider');
    const numberColor = readable(palette.primaryBase, palette.bg, 4.5);

    const accent = fullSvg(
      line(716, 458, 884, 458, palette.primary, 1.6, 0.53) +
      circle(800, 458, 5, palette.accent)
    );

    return pageBox(
      surface.bgStyle,
      surface.bgSvg +
      motifFor(ctx, 'divider') +
      accent +
      numberText(
        ctx,
        ctx.copy.dividerNum,
        [420, 100, 760, 335],
        300,
        numberColor,
        { weight: 800 }
      ) +
      text(
        ctx,
        ctx.copy.dividerTitle,
        [170, 490, 1260, 114],
        76,
        palette.ink,
        { minimum: 62, align: 'center', weight: 750 }
      )
    );
  },

  'double-frame-card'(ctx) {
    const palette = theme(ctx, 'divider');
    const surface = surfaceFor(ctx, 'divider');
    const firstInk = readable(palette.primaryBase, palette.card, 4.5);

    const frames = fullSvg(
      rect(
        275,
        156,
        1080,
        565,
        palette.wash,
        palette.primary,
        2.2,
        0,
        0.76
      ) +
      rect(
        245,
        186,
        1080,
        565,
        palette.card,
        palette.border,
        1.5
      ) +
      rect(245, 186, 230, 7, palette.primaryBase) +
      path(
        'M1263 751 H1325 V689',
        'none',
        palette.accent,
        4
      ) +
      line(365, 419, 1208, 419, palette.border, 1.3) +
      line(365, 419, 481, 419, firstInk, 3)
    );

    return pageBox(
      surface.bgStyle,
      surface.bgSvg +
      motifFor(ctx, 'divider') +
      frames +
      numberText(
        ctx,
        ctx.copy.dividerNum,
        [310, 235, 270, 176],
        148,
        firstInk,
        { weight: 750 }
      ) +
      text(
        ctx,
        ctx.copy.dividerTitle,
        [365, 430, 880, 125],
        68,
        palette.cardInk,
        { minimum: 62, weight: 750 }
      )
    );
  },

  'diagonal-chevron-band'(ctx) {
    const palette = theme(ctx, 'divider');
    const surface = surfaceFor(ctx, 'divider');

    const chevrons = [450, 520, 590].map((tip, index) => {
      const left = tip - 500;
      const back = tip - 122;

      return polygon(
        [
          [left, 110],
          [left + 122, 110],
          [tip, 450],
          [left + 122, 790],
          [left, 790],
          [back, 450]
        ],
        index === 2 ? palette.accentBase : palette.primaryBase,
        'none',
        0,
        [0.19, 0.12, 0.09][index]
      );
    }).join('');

    const detail = fullSvg(
      chevrons +
      path(
        'M105 191 L394 450 L105 709',
        'none',
        palette.primary,
        2,
        0.36
      ) +
      line(832, 365, 832, 517, palette.hair, 1.5) +
      line(850, 531, 1013, 531, palette.accent, 4, 0.9)
    );

    return pageBox(
      surface.bgStyle,
      surface.bgSvg +
      motifFor(ctx, 'divider') +
      detail +
      numberText(
        ctx,
        ctx.copy.dividerNum,
        [560, 302, 292, 232],
        196,
        readable(palette.primaryBase, palette.bg, 4.5),
        { weight: 800 }
      ) +
      text(
        ctx,
        ctx.copy.dividerTitle,
        [850, 354, 660, 164],
        64,
        palette.ink,
        { minimum: 48, rows: 2, weight: 750 }
      )
    );
  },

  'overlapping-circle-anchor'(ctx) {
    const palette = theme(ctx, 'divider');
    const surface = surfaceFor(ctx, 'divider');

    // P0-05: Solid circle left edge = 1168 - 146 = 1022, outer ring left = 1012, title right = 114 + 846 = 960 (>=52px clearance)
    const geometry = fullSvg(
      circle(1168, 460, 146, palette.accentBase, 'none', 0, 0.88) +
      circle(1306, 460, 204, 'none', palette.ink, 3) +
      circle(1168, 460, 156, 'none', palette.accent, 1, 0.42) +
      line(116, 594, 276, 594, palette.primary, 4.5) +
      line(287, 594, 337, 594, palette.accent, 1.5)
    );

    return pageBox(
      surface.bgStyle,
      surface.bgSvg +
      motifFor(ctx, 'divider') +
      geometry +
      numberText(
        ctx,
        ctx.copy.dividerNum,
        [112, 188, 470, 200],
        170,
        readable(palette.primaryBase, palette.bg, 4.5),
        { align: 'left', weight: 550 }
      ) +
      text(
        ctx,
        ctx.copy.dividerTitle,
        [114, 424, 846, 142],
        70,
        palette.ink,
        { minimum: 58, rows: 2, weight: 750 }
      )
    );
  },

  'vertical-seal-plaque'(ctx) {
    const palette = theme(ctx, 'divider');
    const surface = surfaceFor(ctx, 'divider');
    const sealColor = readable(palette.accentBase, palette.bg, 3.5);
    const plaqueFill = mix(palette.bg, palette.primaryBase, palette.dark ? 0.1 : 0.045);
    const plaqueInk = readable(palette.ink, plaqueFill, 6);

    const plaque = fullSvg(
      rect(945, 118, 270, 640, plaqueFill, palette.primary, 1.4) +
      rect(955, 128, 250, 620, 'none', palette.primary, 0.9, 0, 0.45) +
      rect(932, 110, 296, 12, palette.primary, 'none', 0, 5, 0.83) +
      rect(932, 754, 296, 12, palette.primary, 'none', 0, 5, 0.83) +
      line(816, 372, 816, 555, palette.primary, 1.5, 0.54) +
      circle(816, 372, 4, palette.accent) +
      circle(816, 555, 4, palette.accent) +
      rect(764, 585, 104, 104, 'none', sealColor, 3.5, 3) +
      rect(772, 593, 88, 88, 'none', sealColor, 1.5, 2) +
      path(
        'M786 608 H809 V631 H787 V660 H810 ' +
        'M822 608 H846 V631 H823 V660 H846 ' +
        'M816 604 V668 M783 640 H848',
        'none',
        sealColor,
        3.5
      )
    );

    const landscape = svg(
      76,
      316,
      610,
      376,
      path(
        'M0 289 Q97 180 168 223 Q231 250 281 153 Q339 34 409 121 ' +
        'Q472 215 506 173 Q558 108 610 174 V376 H0 Z',
        palette.primaryBase,
        'none',
        0,
        0.065
      ) +
      path(
        'M0 332 Q132 254 247 290 Q323 318 390 254 Q502 146 610 292 V376 H0 Z',
        palette.primaryBase,
        'none',
        0,
        0.08
      ) +
      path(
        'M35 336 Q190 312 405 336 T598 326',
        'none',
        palette.primary,
        1.3,
        0.38
      )
    );

    return pageBox(
      surface.bgStyle,
      surface.bgSvg +
      motifFor(ctx, 'divider') +
      landscape +
      plaque +
      numberText(
        ctx,
        ctx.copy.dividerNum,
        [735, 180, 165, 175],
        122,
        readable(palette.primaryBase, palette.bg, 4.5),
        { weight: 500 }
      ) +
      verticalText(
        ctx,
        ctx.copy.dividerTitle,
        [962, 150, 236, 576],
        66,
        plaqueInk,
        {
          maxColumns: 2,
          gap: 5,
          columnGap: 24,
          weight: 700
        }
      )
    );
  },

  'dark-ring-spotlight'(ctx) {
    const palette = theme(ctx, 'divider');
    const surface = surfaceFor(ctx, 'divider');

    const darkBase = luminance(palette.bg) < 0.12
      ? palette.bg
      : mix('#070C16', palette.primaryBase, 0.12);

    const ringColor = readable(palette.accentBase, darkBase, 4.5);
    const numberColor = readable(palette.primaryBase, darkBase, 5.5);
    const titleColor = readable(WHITE, darkBase, 9);
    const glowId = svgId(ctx, 'divider_spotlight');

    const titleWidth = textUnits(ctx.copy.dividerTitle) * 64;
    const splitRings = titleWidth > 540;

    // P1-09: Replace hard opaque rectangle patch with graceful split SVG arcs opening cleanly around wide titles
    const arcRing = (radius, strokeWidth, opacity) => {
      if (!splitRings) {
        return circle(800, 445, radius, 'none', ringColor, strokeWidth, opacity);
      }
      const gapDeg = 27;
      const rad = deg => deg * Math.PI / 180;
      const pt = deg => [round(800 + Math.cos(rad(deg)) * radius), round(445 + Math.sin(rad(deg)) * radius)];
      const [t1x, t1y] = pt(-180 + gapDeg);
      const [t2x, t2y] = pt(-gapDeg);
      const [b1x, b1y] = pt(gapDeg);
      const [b2x, b2y] = pt(180 - gapDeg);
      return path(`M${t1x} ${t1y} A${radius} ${radius} 0 0 1 ${t2x} ${t2y}`, 'none', ringColor, strokeWidth, opacity) +
        path(`M${b1x} ${b1y} A${radius} ${radius} 0 0 1 ${b2x} ${b2y}`, 'none', ringColor, strokeWidth, opacity);
    };

    const ticks = repeat(16, index => {
      const deg = index * 22.5;
      if (splitRings && (deg <= 28 || deg >= 332 || (deg >= 152 && deg <= 208))) {
        return '';
      }
      const angle = deg * Math.PI / 180;
      const inner = index % 4 === 0 ? 357 : 364;
      const outer = 375;

      return line(
        800 + Math.cos(angle) * inner,
        445 + Math.sin(angle) * inner,
        800 + Math.cos(angle) * outer,
        445 + Math.sin(angle) * outer,
        ringColor,
        index % 4 === 0 ? 3.2 : 1.4,
        index % 4 === 0 ? 0.9 : 0.58
      );
    });

    const spotlight = fullSvg(
      definition(
        radialGradient(glowId, [
          [0, palette.primaryBase, 0.13],
          [55, palette.primaryBase, 0.085],
          [83, palette.accentBase, 0.045],
          [100, palette.accentBase, 0]
        ])
      ) +
      circle(800, 445, 433, localPaint(glowId)) +
      arcRing(315, 1.8, 0.45) +
      arcRing(345, 1.2, 0.3) +
      arcRing(375, 1, 0.22) +
      path(
        'M557 202 A345 345 0 0 1 1043 202',
        'none',
        ringColor,
        4.5,
        0.92
      ) +
      path(
        'M557 688 A345 345 0 0 0 1043 688',
        'none',
        ringColor,
        2.5,
        0.72
      ) +
      ticks +
      line(705, 418, 765, 418, ringColor, 1.5, 0.75) +
      polygon(
        [[800, 411], [807, 418], [800, 425], [793, 418]],
        ringColor
      ) +
      line(835, 418, 895, 418, ringColor, 1.5, 0.75)
    );

    return pageBox(
      `background:${darkBase};color:${titleColor};`,
      surface.bgSvg +
      motifFor(ctx, 'divider') +
      spotlight +
      numberText(
        ctx,
        ctx.copy.dividerNum,
        [565, 198, 470, 196],
        170,
        numberColor,
        { weight: 800 }
      ) +
      text(
        ctx,
        ctx.copy.dividerTitle,
        [290, 444, 1020, 128],
        64,
        titleColor,
        { minimum: 54, rows: 2, align: 'center', weight: 750 }
      )
    );
  },

  'ceremonial-double-rule'(ctx) {
    const palette = theme(ctx, 'divider');
    const surface = surfaceFor(ctx, 'divider');

    const ornament = fullSvg(
      line(452, 590, 752, 590, palette.primary, 2.2, 0.85) +
      line(848, 590, 1148, 590, palette.primary, 2.2, 0.85) +
      line(452, 600, 752, 600, palette.primary, 1, 0.72) +
      line(848, 600, 1148, 600, palette.primary, 1, 0.72) +
      polygon(
        [[800, 579], [816, 595], [800, 611], [784, 595]],
        'none',
        palette.accent,
        2.2
      ) +
      polygon(
        [[800, 587], [808, 595], [800, 603], [792, 595]],
        palette.accent
      ) +
      circle(452, 595, 3.5, palette.primary) +
      circle(1148, 595, 3.5, palette.primary)
    );

    return pageBox(
      surface.bgStyle,
      surface.bgSvg +
      motifFor(ctx, 'divider') +
      ornament +
      numberText(
        ctx,
        ctx.copy.dividerNum,
        [605, 186, 390, 178],
        148,
        readable(palette.primaryBase, palette.bg, 4.5),
        { weight: 600 }
      ) +
      text(
        ctx,
        ctx.copy.dividerTitle,
        [200, 382, 1200, 122],
        74,
        palette.ink,
        { minimum: 62, align: 'center', weight: 750 }
      )
    );
  },

  'left-bleed-monolith'(ctx) {
    const palette = theme(ctx, 'divider');
    const surface = surfaceFor(ctx, 'divider');

    const blockColor = palette.primaryBase;
    const blockInk = inkOn(blockColor);
    const accentColor = readable(palette.accentBase, blockColor, 3.2);

    const monument = fullSvg(
      polygon(
        [
          [0, 105],
          [588, 105],
          [620, 137],
          [620, 795],
          [0, 795]
        ],
        blockColor
      ) +
      path(
        'M0 126 H578 L599 147 V774 H0',
        'none',
        blockInk,
        1.2,
        0.23
      ) +
      path(
        'M533 105 H588 L620 137 V203',
        'none',
        accentColor,
        4,
        0.95
      ) +
      line(83, 612, 262, 612, accentColor, 3.5, 0.95) +
      line(275, 612, 370, 612, blockInk, 1.3, 0.45) +
      line(710, 557, 875, 557, palette.primary, 4, 0.9) +
      line(891, 557, 1010, 557, palette.hair, 1.2)
    );

    return pageBox(
      surface.bgStyle,
      surface.bgSvg +
      monument +
      motifFor(ctx, 'divider') +
      numberText(
        ctx,
        ctx.copy.dividerNum,
        [58, 294, 490, 270],
        220,
        blockInk,
        { weight: 800 }
      ) +
      text(
        ctx,
        ctx.copy.dividerTitle,
        [710, 336, 790, 185],
        70,
        palette.ink,
        { minimum: 62, rows: 2, weight: 750 }
      )
    );
  }
});

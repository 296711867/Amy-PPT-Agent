import { escapeHtml } from './render-shells.mjs';

const seq = (count, fn) => Array.from({ length: count }, (_, index) => fn(index));
const num = (value, fallback = 0) => value == null || value === '' || !Number.isFinite(Number(value)) ? fallback : Number(value);
const clamp = (value, min, max) => Math.max(min, Math.min(max, Math.round(value)));
const list = (items, defaults) => Array.isArray(items) && items.length ? items : defaults;
const clean = value => String(value ?? '').replace(/\b(?:vs|part|contents)\b|[\p{Extended_Pictographic}\p{Regional_Indicator}\u200d\ufe0f\u20e3]/giu, '').trim();
const esc = value => escapeHtml(String(value)).replace(/"/g, '&quot;');
const fmt = value => Math.abs(value) >= 10000 ? `${+(value / 10000).toFixed(1)}万` : String(+value.toFixed(2));
function scale(values, top, bottom, zero = true) {
  const low = Math.min(...values, zero ? 0 : Infinity), high = Math.max(...values, zero ? 0 : -Infinity);
  return value => high === low ? (zero ? bottom : (top + bottom) / 2) : bottom - (value - low) / (high - low) * (bottom - top);
}
function curve(points) {
  return points.map(([left, top], index) => { if (!index) return `M${left} ${top}`; const [prev, height] = points[index - 1], mid = (left + prev) / 2; return `C${mid} ${height} ${mid} ${top} ${left} ${top}`; }).join('');
}
function tokenize(str) {
  return str.match(/[A-Za-z0-9]+(?:[.%+\-/][A-Za-z0-9]+)*%?|./gu) || [];
}
function tokenWidth(tok, size) {
  let w = 0;
  for (const ch of tok) {
    w += size * (/[0-9]/.test(ch) ? 0.64 : /[\x20-\x7e]/.test(ch) ? 0.72 : 1.02);
  }
  return w;
}
function wrapBalanced(str, size, width, maxLines) {
  if (!str) return [''];
  if (maxLines <= 1) return [str];
  const tokens = tokenize(str);
  const totalW = tokens.reduce((s, t) => s + tokenWidth(t, size), 0);
  if (totalW <= width) return [str];

  const greedy = (limit) => {
    const out = [''];
    let used = 0;
    for (const tok of tokens) {
      const tw = tokenWidth(tok, size);
      const isClosePunct = /^[，。！？、；：）》】”’%]/u.test(tok);
      if (used > 0 && used + tw > limit && !isClosePunct) {
        if (out.length === maxLines) {
          return null;
        }
        out.push('');
        used = 0;
      }
      out[out.length - 1] += tok;
      used += tw;
    }
    return out;
  };

  // Try balanced target widths so the tail line never ends with a 1-3 char orphan
  const neededLines = Math.min(maxLines, Math.ceil(totalW / (width * 0.96)));
  if (neededLines >= 2) {
    const target = Math.min(width, Math.max(width * 0.62, (totalW / neededLines) * 1.12));
    const balanced = greedy(target);
    if (balanced && balanced.every(r => tokenWidth(r, size) <= width * 1.01)) {
      const tailW = tokenWidth(balanced.at(-1), size);
      if (tailW >= size * 3.5) return balanced;
    }
    // Fine search between 0.56*width and 0.94*width for best line balance
    let best = null;
    let bestScore = Infinity;
    for (let frac = 0.58; frac <= 0.96; frac += 0.04) {
      const cand = greedy(width * frac);
      if (!cand || cand.length > maxLines) continue;
      const widths = cand.map(r => tokenWidth(r, size));
      if (widths.some(w => w > width * 1.01)) continue;
      const tail = widths.at(-1);
      const spread = Math.max(...widths) - Math.min(...widths);
      const orphanPenalty = tail < size * 3.6 ? (size * 4 - tail) * 8 : 0;
      const score = spread + orphanPenalty;
      if (score < bestScore) {
        bestScore = score;
        best = cand;
      }
    }
    if (best) return best;
  }

  // Fallback greedy fit within maxLines
  const out = [''];
  let used = 0;
  for (const tok of tokens) {
    const tw = tokenWidth(tok, size);
    if (used > 0 && used + tw > width) {
      if (out.length === maxLines) {
        out[maxLines - 1] = Array.from(out.at(-1)).slice(0, -1).join('') + '…';
        break;
      }
      out.push('');
      used = 0;
    }
    out[out.length - 1] += tok;
    used += tw;
  }
  return out;
}

const page = paint => (ctx, payload, surface) => {
  const { colors = {}, fonts = {}, isDark: dark, uid = 'amy' } = ctx, out = [];
  const mix = (base, other, percent) => `color-mix(in srgb, ${base} ${percent}%, ${other})`;
  const paper = dark ? '#0b1424' : '#ffffff';
  const ink = dark ? '#f8fafc' : '#081422';
  // P1-05: Clear luminance elevation on dark surfaces (15-22 step lift over pageBg + crisp borders)
  const bg = dark
    ? mix(colors.cardBg || '#192a46', '#1e3254', 68)
    : mix(colors.cardBg || paper, paper, 26);
  const main = dark
    ? mix(colors.textMain || '#f8fafc', '#ffffff', 72)
    : mix(colors.textMain || ink, ink, 28);
  const muted = dark
    ? mix(colors.textMuted || '#b8c8df', '#cbd5e1', 55)
    : mix(colors.textMuted || ink, ink, 30);
  const primary = dark
    ? mix(colors.primary || '#3b82f6', '#ffffff', 82)
    : mix(colors.primary || '#2179e8', ink, 72);
  const accent = dark
    ? mix(colors.accent || '#38bdf8', '#ffffff', 84)
    : mix(colors.accent || '#ef8846', ink, 72);
  const grid = dark
    ? mix(colors.border || '#60a5fa', '#64748b', 62)
    : mix(colors.border || ink, paper, 30);
  const white = '#ffffff';
  const tag = (name, attrs, body = '') => `<${name} ${Object.entries(attrs).map(([key, value]) => `${key}="${esc(value)}"`).join(' ')}>${body}</${name}>`;
  const rect = (x, y, width, height, fill = bg, rx = 0, stroke = 'none', sw = 1.25) => out.push(tag('rect', { x, y, width, height, fill, rx, stroke, ...(stroke !== 'none' ? { 'stroke-width': sw } : {}) }));
  const dot = (cx, cy, r, fill, stroke = 'none', width = 2) => out.push(tag('circle', { cx, cy, r, fill, stroke, 'stroke-width': width }));
  const path = (d, stroke = 'none', width = 0, fill = 'none', dash = 'none') => out.push(tag('path', { d, stroke, fill, 'stroke-width': width, 'stroke-dasharray': dash, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }));
  function text(x, y, value, size, width, fill = main, weight = 500, anchor = 'middle', lines = 1, font = size >= 24 ? 'title' : 'body') {
    const str = clean(value), numeric = font === 'num' || /^-?[0-9.]+(?:万|%|x|倍|ms|亿)?$/.test(str);
    const effSize = Math.max(18, size);
    const rows = numeric ? [str] : wrapBalanced(str, effSize, width, lines);
    const singleW = tokenWidth(rows[0] || '', effSize);
    rows.forEach((row, index) => {
      const rw = tokenWidth(row, effSize);
      const needsFit = (numeric || lines === 1) && rw > width;
      out.push(tag('text', {
        x,
        y: y + (index - (rows.length - 1) / 2) * effSize * 1.34,
        fill,
        'text-anchor': anchor,
        'dominant-baseline': 'central',
        'font-family': fonts[numeric ? 'num' : font] || fonts.body || 'sans-serif',
        'font-weight': weight,
        'font-size': `${effSize}px`,
        ...(needsFit && (numeric || singleW <= width * 1.18) ? { textLength: Math.max(width, 18), lengthAdjust: 'spacingAndGlyphs' } : {})
      }, esc(row)));
    });
  }
  function gradient(key, tone, fade = false) {
    const id = `${uid}_${key}`;
    const stops = seq(2, index => tag('stop', {
      offset: index,
      'stop-color': fade ? tone : mix(tone, '#041226', index ? 42 : 52),
      'stop-opacity': fade ? (index ? 0.03 : 0.34) : 1
    }));
    out.push(tag('defs', {}, tag('linearGradient', { id, x1: 0, y1: 0, x2: fade ? 0 : 1, y2: 1 }, stops.join(''))));
    return `url(#${id})`;
  }
  const frame = (x, y, width, height) => rect(x, y, width, height, bg, 8, grid, dark ? 1.5 : 1.1);
  paint(payload ?? {}, { rect, dot, path, text, gradient, frame, primary, accent, main, muted, bg, grid, white, mix, dark });
  return tag('svg', { xmlns: 'http://www.w3.org/2000/svg', width: 1424, height: 606, viewBox: '88 190 1424 606', style: 'position:absolute;left:88px;top:190px;display:block;overflow:hidden;letter-spacing:0;font-variant-numeric:tabular-nums' }, out.join(''));
};

const dual = page((data, { rect, dot, path, text, gradient, frame, primary, accent, main, muted, bg, grid, white }) => {
  const sides = [data.left ?? {}, data.right ?? {}];
  const seriesLabels = Array.isArray(data.seriesNames) && data.seriesNames.length >= 2
    ? data.seriesNames
    : ['上期基线', '本期实绩'];
  const unitLabel = clean(data.unit || '');
  const bars = sides.map((side, index) => list(side.bars, seq(6, month => ({ label: `${month + 1}月`, v1: 36 + month * 7 + index * 5, v2: 48 + month * 8 - index * 4 }))).slice(0, 6));
  // P0-04: Chart area lowered to 468..654 so series legend sits cleanly at y=406 with generous clearance
  const height = scale(bars.flatMap(group => group.flatMap(item => [num(item?.v1), num(item?.v2)])), 468, 654);
  const zero = height(0);
  sides.forEach((side, index) => {
    const left = index ? 828 : 88, tone = index ? accent : primary;
    frame(left, 204, 684, 560);
    rect(left, 204, 684, 172, gradient(`panel${index}`, tone), 8);
    text(left + 28, 238, side.name || ['核心业务', '行业均值'][index], 26, 224, white, 700, 'start');
    text(left + 26, 300, side.metric ?? ['+38.6%', '+14.2%'][index], 58, 228, white, 750, 'start', 1, 'num');
    text(left + 30, 350, side.delta ?? ['全年同比增速', '全年同比增速'][index], 18, 232, white, 500, 'start');
    const spark = list(side.spark, index ? [58, 66, 63, 76, 71, 84] : [48, 58, 55, 74, 70, 88]).map(value => num(value));
    const ordinate = scale(spark, 266, 336, false);
    const points = spark.map((value, pos) => [left + 260 + (spark.length === 1 ? 195 : 48 + 294 * pos / (spark.length - 1)), ordinate(value)]);
    path(curve(points), white, 3);
    points.forEach(([cx, cy], pos) => {
      if (spark.length <= 5 || !pos || pos === spark.length - 1) {
        dot(cx, cy, 5, white);
        text(cx, cy - 18, fmt(spark[pos]), 18, spark.length > 5 ? 92 : Math.min(92, 288 / Math.max(1, spark.length - 1)), white, 600);
      }
    });
    // P0-04: Crisp series legend + optional unit above bar plot
    const legY = 406;
    rect(left + 42, legY - 7, 14, 14, primary, 3);
    text(left + 64, legY, seriesLabels[0], 18, 160, muted, 500, 'start');
    rect(left + 216, legY - 7, 14, 14, accent, 3);
    text(left + 238, legY, seriesLabels[1], 18, 160, muted, 500, 'start');
    if (unitLabel) {
      text(left + 642, legY, `单位：${unitLabel}`, 18, 200, muted, 500, 'end');
    }
    const start = left + 42, step = 600 / bars[index].length;
    seq(5, row => path(`M${start} ${468 + row * 46.5}h600`, grid, 1, 'none', '5 6'));
    path(`M${start} ${zero}h600`, muted, 1.5);
    bars[index].forEach((item, pos) => {
      const cx = start + (pos + 0.5) * step;
      text(cx, 704, item?.label || `${pos + 1}月`, 18, step - 4, muted);
      [primary, accent].forEach((color, slot) => {
        const value = num(slot ? item?.v2 : item?.v1), cy = height(value), center = cx + (slot ? 1 : -1) * Math.min(26, step * 0.24);
        rect(center - 15, Math.min(cy, zero), 30, Math.abs(cy - zero), color, 3);
        text(center, cy + (value < 0 ? 15 : -15), fmt(value), 18, Math.min(54, step * 0.48), main, 650);
      });
    });
  });
  dot(800, 290, 36, bg, grid, 3);
  path('M780 290H820M790 280L780 290L790 300M810 280L820 290L810 300', main, 4);
});

const gantt = page((data, { frame, rect, text, path, primary, accent, main, grid, bg, white, gradient }) => {
  frame(88, 206, 1424, 556);
  rect(88, 206, 1424, 64, gradient('months', primary), 8);
  text(212, 238, '任务计划', 22, 226, white, 700);
  seq(12, index => {
    const left = 336 + 98 * index;
    text(left + 49, 238, `${index + 1}月`, 20, 94, white, 650);
    path(`M${left} 270V750`, grid, 1);
  });
  const defaults = [['需求调研', 1, 2, '立项'], ['方案设计', 2, 4, '评审'], ['产品开发', 4, 7, '封版'], ['联调测试', 7, 9, '验收'], ['试点上线', 9, 10, '发布'], ['推广复盘', 10, 12, '结项']];
  defaults.forEach(([name, first, last, note], index) => {
    const task = data.tasks?.[index], cy = 310 + 80 * index, start = clamp(num(task?.start, first), 1, 12), end = clamp(num(task?.end, last), start, 12), tone = (task?.tone ?? (index % 2 ? 'accent' : 'primary')) === 'accent' ? accent : primary;
    path(`M88 ${cy + 40}H1512`, grid, 1);
    text(112, cy, task?.name || name, 22, 214, main, 650, 'start');
    rect(336 + (start - 1) * 98, cy - 13, (end - start + 1) * 98, 26, tone, 13);
    const mark = task?.milestone, label = task ? (task.tag ?? (typeof mark === 'string' && !Number.isFinite(+mark) ? mark : '')) : note;
    if (mark === false || (!label && mark == null)) return;
    const cx = 336 + (clamp(num(mark === true ? end : mark, end), 1, 12) - 0.5) * 98;
    path(`M${cx} ${cy - 8}l8 8-8 8-8-8Z`, main, 1.5, bg);
    text(cx, cy + 26, label, 18, Math.min(420, 2 * (1512 - cx) - 6, 2 * (cx - 336) - 6), main, 600);
  });
});

const area = page((data, { frame, rect, text, path, dot, primary, accent, main, muted, grid, bg, gradient, mix }) => {
  frame(88, 208, 446, 548);
  frame(574, 208, 938, 548);
  const count = clamp(num(data.activeCount, 72), 0, 100);
  text(311, 265, data.heroMetric ?? `${count}%`, 64, 410, main, 750, 'middle', 1, 'num');
  text(311, 318, data.heroLabel || '目标用户覆盖率', 22, 414, muted);
  seq(100, index => {
    const cx = 149 + 36 * (index % 10), cy = 362 + 32 * Math.floor(index / 10), fill = index < count ? primary : mix(muted, bg, 28);
    dot(cx, cy - 7, 4.5, fill);
    path(`M${cx - 9} ${cy + 10}v-4a9 9 0 0 1 18 0v4Z`, 'none', 0, fill);
  });
  // P0-02: Concise, never-ellipsized unit note with ample horizontal & bottom clearance
  text(311, 714, data.unitNote || '每个图标代表 1% 样本占比', 20, 420, muted, 500, 'middle', 1);
  const items = list(data.series, [32, 38, 36, 48, 56, 53, 64, 72].map((value, index) => ({ value, label: `${index + 1}月` }))), values = items.map(item => num(item?.value)), ord = scale(values, 390, 652), base = ord(0), step = 842 / Math.max(1, items.length - 1), points = values.map((value, index) => [items.length === 1 ? 1043 : 622 + index * step, ord(value)]);
  [['期初', values[0]], ['峰值', Math.max(...values)], ['期末', values.at(-1)]].forEach(([label, value], index) => {
    const metric = data.topMetrics?.[index], left = 604 + 300 * index;
    rect(left, 240, 5, 60, index === 1 ? accent : primary);
    text(left + 21, 251, metric?.label || label, 18, 250, muted, 500, 'start');
    text(left + 21, 285, metric?.value ?? fmt(value), 28, 260, main, 700, 'start', 1, 'num');
  });
  seq(5, index => path(`M604 ${390 + index * 65.5}H1482`, grid, 1, 'none', '5 6'));
  const line = curve(points);
  path(`${line}L${points.at(-1)[0]} ${base}H${points[0][0]}Z`, 'none', 0, gradient('area', primary, true));
  path(`M604 ${base}H1482`, muted, 2);
  path(line, primary, 4);
  points.forEach(([cx, cy], index) => {
    dot(cx, cy, 6, bg, primary, 3);
    text(cx, cy + (values[index] < 0 ? 23 : -23), fmt(values[index]), 18, Math.min(86, step - 2), main, 650);
    text(cx, 713, items[index]?.label || `${index + 1}月`, 18, Math.max(18, Math.min(86, step - 2)), muted);
  });
});

const wave = page((data, { frame, text, path, dot, primary, accent, main, muted, bg }) => {
  path(seq(651, index => { const cx = 150 + index * 2; return `${index ? 'L' : 'M'}${cx} ${(486 - 82 * Math.cos(Math.PI * (cx - 180) / 248)).toFixed(2)}`; }).join(''), primary, 4);
  const descriptions = ['访谈核心用户，记录高频问题。', '明确优先事项，确定验收标准。', '绘制关键页面，串联操作流程。', '邀请用户试用，修正操作难点。', '分批开放服务，跟踪运行情况。', '对比目标与实绩，制定改进计划。'];
  ['需求调研', '方向确认', '原型设计', '小组试用', '正式上线', '效果复盘'].forEach((name, index) => {
    const item = data.nodes?.[index], lower = index % 2, cx = 180 + 248 * index, cy = lower ? 568 : 404, top = lower ? 608 : 218, tone = lower ? accent : primary;
    path(`M${cx} ${cy}V${lower ? 608 : 366}`, tone, 2);
    frame(cx - 108, top, 216, 148);
    if (index === 0 || index === 5) path(`M${index ? 1511 : 89} ${top}v148`, tone, 3);
    text(cx, top + 34, item?.title || name, 24, 184, main, 700);
    text(cx, top + 96, item?.desc || descriptions[index], 19, 184, muted, 450, 'middle', 3);
    dot(cx, cy, 14, bg, tone, 3);
    text(cx, cy, item?.step ?? index + 1, 18, 26, main, 700, 'middle', 1, 'num');
  });
});

const tree = page((data, { frame, rect, text, path, dot, primary, accent, main, muted, white, gradient, dark, mix }) => {
  path('M392 476H464M464 270V678', primary, 3);
  rect(100, 368, 292, 216, gradient('root', primary), 8);
  text(246, 440, data.rootTitle || '运营中枢', 32, 266, white, 700, 'middle', 2);
  text(246, 531, data.rootSub || '协调资源与业务决策', 20, 250, white, 450, 'middle', 2);
  const descFill = dark ? mix(main, muted, 55) : mix(main, muted, 68);
  const descriptions = ['整合访谈与行为数据，识别未满足的客户需求。', '评估用户价值与开发成本，确定版本优先级。', '明确各阶段负责人，统一交付与验收标准。', '追踪关键指标，定位质量问题并验证改进效果。'];
  ['客户洞察', '产品规划', '服务交付', '质量管理'].forEach((name, index) => {
    const branch = data.branches?.[index], cy = 270 + index * 136, tone = index % 2 ? accent : primary;
    dot(464, cy, 6, tone);
    [464, 806].forEach((left, slot) => {
      const right = slot ? 862 : 526;
      path(`M${left} ${cy}H${right - 6}`, tone, 3);
      path(`M${right} ${cy}l-11 -6v12Z`, 'none', 0, tone);
    });
    frame(526, cy - 44, 280, 88);
    frame(862, cy - 49, 620, 98);
    rect(862, cy - 49, 6, 98, tone, 3);
    text(666, cy, branch?.name || name, 25, 252, main, 700, 'middle', 2);
    // P1-05: Refined weight hierarchy (body=400 vs branch title=700)
    text(890, cy, branch?.desc || descriptions[index], 21, 568, descFill, 400, 'start', 2);
  });
});

const compass = page((data, { frame, rect, text, path, dot, primary, accent, main, muted, bg }) => {
  frame(102, 208, 1396, 552);
  path('M112 484H1488M800 218V750', primary, 3);
  path('M104 484l15 -8v16ZM1496 484l-15 -8v16ZM800 210l-8 15h16ZM800 758l-8 -15h16Z', 'none', 0, primary);
  dot(800, 484, 100, bg, primary, 4);
  dot(800, 484, 87, bg, accent, 2);
  text(800, 484, Array.from(clean(data.coreLabel) || '增长策略').slice(0, 4).join(''), 28, 144, main, 750);
  const descriptions = ['把成熟的服务流程推广到更多团队，保持关键体验一致。', '优先测试需求明确的新场景，用小规模试点验证回报。', '聚焦转化过程中流失最多的环节，减少重复操作。', '为关键依赖设置预警指标，明确异常情况的处理责任。'];
  ['巩固优势', '拓展机会', '补齐短板', '控制风险'].forEach((name, index) => {
    const item = data.quadrants?.[index], left = index % 2 ? 944 : 136, top = index < 2 ? 232 : 536, tone = index === 1 || index === 2 ? accent : primary;
    rect(left, top + 15, 28, 4, tone);
    text(left + 42, top + 17, item?.code ?? `0${index + 1}`, 20, 460, muted, 650, 'start');
    text(left, top + 65, item?.title || name, 28, 520, main, 700, 'start');
    text(left, top + 138, item?.desc || descriptions[index], 21, 520, muted, 450, 'start', 3);
  });
});

export const CONTENT_RENDERERS_A = {
  'dual-line-vs': dual, 'gantt-12': gantt, 'unit-area': area,
  'sine-timeline': wave, 'ortho-tree': tree, 'compass-2x2': compass
};

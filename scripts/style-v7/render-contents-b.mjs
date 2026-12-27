import { escapeHtml } from './render-shells.mjs';

const esc = value => escapeHtml(String(value));
const clean = (value, fallback) => String(value ?? '').replace(/\b(?:v[s]|p[a]rt|c[o]ntents)\b/gi, '').replace(/[\p{Extended_Pictographic}\p{Regional_Indicator}\p{Emoji_Modifier}\u200d\ufe0f\u20e3]/gu, '').trim() || fallback;
const fields = (row, keys, defaults) => keys.split(' ').map((key, index) => clean(row?.[key], defaults[index]));
const center = 'display:flex;flex-direction:column;justify-content:center;gap:6px;';
const box = (left, top, width, height, html, style = '') => `<div style="${esc(`${style};position:absolute;box-sizing:border-box;overflow:hidden;left:${left - 88}px;top:${top - 190}px;width:${width}px;height:${height}px`)}">${html}</div>`;
const svg = (body, chart = false) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${chart ? '88 204 770 556' : '88 190 1424 606'}" width="${chart ? 770 : 1424}" height="${chart ? 556 : 606}" style="position:absolute;left:0;top:${chart ? 14 : 0}px;overflow:hidden">${body}</svg>`;

function parseRgb(color) {
  const hex = /^#([a-f\d]{3,8})$/i.exec(String(color ?? '').trim())?.[1];
  const rgb = hex
    ? (hex.length < 5 ? [...hex].map(digit => digit + digit) : hex.match(/../g)).map(pair => parseInt(pair, 16))
    : String(color ?? '').match(/[\d.]+/g)?.map(Number);
  return rgb && rgb.length >= 3 ? rgb.slice(0, 3) : null;
}

function luminance(color) {
  const rgb = parseRgb(color);
  if (!rgb) return NaN;
  return [0.2126, 0.7152, 0.0722].reduce((sum, weight, index) => {
    const channel = rgb[index] / 255;
    return sum + weight * (channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4);
  }, 0);
}

function grayLevel(color) {
  const rgb = parseRgb(color);
  if (!rgb) return 128;
  return Math.round(0.299 * rgb[0] + 0.587 * rgb[1] + 0.114 * rgb[2]);
}

function mixHex(c1, c2, ratio) {
  const a = parseRgb(c1) || [128, 128, 128];
  const b = parseRgb(c2) || [255, 255, 255];
  const hex = [0, 1, 2].map(i => Math.round(a[i] + (b[i] - a[i]) * ratio).toString(16).padStart(2, '0')).join('');
  return `#${hex}`;
}

function theme({ colors, fonts, isDark }) {
  const { pageBg, cardBg, primary, accent, textMain, textMuted } = colors;
  const ink = bg => luminance(bg) > 0.24 ? '#0f172a' : '#ffffff';
  const readable = (color, bg = pageBg) => {
    const ratio = (luminance(color) + 0.05) / (luminance(bg) + 0.05);
    return Math.max(ratio, 1 / ratio) >= 4.5 ? color : Number.isFinite(ratio) ? ink(bg) : isDark ? '#fff' : '#111';
  };
  const main = readable(textMain), muted = readable(textMuted), brand = readable(primary), alt = readable(accent);
  const num = `font-family:${fonts.num},${fonts.body};font-variant-numeric:tabular-nums;`;
  const wrap = lines => lines === 1 ? 'white-space:nowrap;text-overflow:ellipsis' : `display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:${lines};overflow-wrap:anywhere;white-space:normal;text-wrap:pretty`;
  const text = (value, size, color = main, weight = 400, lines = 1, extra = '', leading = 1.32) => `<div style="${esc(`flex:none;min-width:0;margin:0;color:${color};font-family:${size >= 22 ? fonts.title : fonts.body};font-size:${size}px;font-weight:${weight};line-height:${leading};overflow:hidden;max-height:${Math.ceil(size * leading * lines)}px;${wrap(lines)};${extra}`)}">${esc(value)}</div>`;
  const page = body => `<div style="position:absolute;left:88px;top:190px;width:1424px;height:606px;overflow:hidden;isolation:isolate;font:400 20px/1.32 ${esc(fonts.body)};color:${esc(main)};letter-spacing:0;text-align:left">${body}</div>`;
  const elevatedCardBg = isDark ? 'rgba(30,45,78,0.72)' : cardBg;
  return { page, text, ink, readable, main, muted, brand, alt, num, primary, accent, cardBg: elevatedCardBg, cardText: readable(textMain, elevatedCardBg), cardSub: readable(textMuted, elevatedCardBg), isDark, pageBg };
}

function arc(ctx, data, surface) {
  const { page, text, ink, primary, accent, cardBg, cardText, cardSub } = theme(ctx);
  const label = clean(data?.centerLabel, '对标');
  const pairs = [
    ['逐级分派', '需求在多个团队之间流转。', '直接认领', '由交付团队直接响应。'],
    ['周期汇总', '月底汇总各地的交付进展。', '实时跟踪', '每次交付后同步更新状态。'],
    ['事后复盘', '项目结束后集中回顾偏差。', '持续改进', '每周验证调整措施的效果。']
  ];
  let paths = '', html = '';
  for (const [side, left, color, title] of [[-1, 112, primary, clean(data?.leftTitle, '原有模式')], [1, 996, accent, clean(data?.rightTitle, '目标模式')]]) {
    const headerAlign = `padding:0 22px;text-align:${side < 0 ? 'left' : 'right'};${center}`;
    // P1-01: Consistent top baseline across paired left/right cards so rows always align cleanly
    const cardAlign = `display:flex;flex-direction:column;justify-content:flex-start;gap:6px;padding:15px 22px 12px;text-align:${side < 0 ? 'left' : 'right'};`;
    html += box(left, 208, 492, 56, text(title, 26, ink(color), 700), `${headerAlign}background:${color};border-radius:6px`);
    pairs.forEach((defaults, index) => {
      const cy = 360 + 144 * index;
      const [head, desc] = fields(data?.pairs?.[index], side < 0 ? 'leftHead leftDesc' : 'rightHead rightDesc', side < 0 ? defaults : defaults.slice(2));
      const dy = (index - 1) * 56;
      paths += `<path d="M${800 + 196 * side} ${cy} C${800 + 104 * side} ${cy} ${800 + 106 * side} ${504 + dy} ${800 + side * (dy ? 42 : 70)} ${504 + dy}" fill="none" stroke="${esc(color)}" stroke-width="3" stroke-linecap="round" stroke-dasharray="5 8"/>`;
      html += box(left, cy - 54, 492, 108, text(head, 24, cardText, 700) + text(desc, 20, cardSub, 400, 2, '', 1.3), `${surface?.cardStyle || ''};background:${cardBg};${cardAlign}border-radius:8px;border-${side < 0 ? 'left' : 'right'}:5px solid ${color}`);
    });
  }
  return page(svg(paths + `<circle cx="800" cy="504" r="70" fill="${esc(primary)}"/>`) + html + box(744, 464, 112, 80, text(/^\p{Script=Han}{1,4}$/u.test(label) ? label : '对标', 24, ink(primary), 700), center + 'text-align:center'));
}

function timeline(ctx, data, surface) {
  const { page, text, primary, accent, main, muted, brand, alt, num } = theme(ctx);
  const steps = [
    ['一月', '调研', '访谈一线团队，记录常见的交付障碍。'],
    ['三月', '设计', '明确每个环节的负责人。'],
    ['五月', '试点', '与首批团队共同验证新的工作方式。'],
    ['七月', '推广', '将有效做法扩展至其他团队。'],
    ['九月', '复盘', '对照原定目标，确定下一阶段的改进方向。']
  ];
  let paths = `<path d="M800 224V750" stroke="${esc(muted)}" stroke-width="3" opacity=".55"/>`;
  const html = steps.map((defaults, index) => {
    const [time, title, desc] = fields(data?.milestones?.[index], 'time title desc', defaults);
    const cy = 248 + 118 * index, right = index % 2, color = esc(right ? accent : primary);
    paths += `<path d="M${right ? 815 : 785} ${cy}h${right ? 54 : -54}" stroke="${color}" stroke-width="3"/><circle cx="800" cy="${cy}" r="15" fill="${color}"/><circle cx="800" cy="${cy}" r="5" fill="${esc(ctx.colors.pageBg)}"/>`;
    return box(right ? 888 : 136, cy - 48, 576, 96, text(`${time} · ${title}`, 26, right ? alt : brand, 700, 1, num) + text(desc, 21, main, 400, 2), center + `text-align:${right ? 'left' : 'right'}`);
  }).join('');
  return page(svg(paths) + html);
}

function bento(ctx, data, surface) {
  const { page, text, ink, primary, accent, cardBg, cardText, cardSub, readable, num } = theme(ctx);
  const columns = [
    ['客户触达', '82%', '重点客户覆盖率', ['分层走访', '按使用频率划分客户群，安排定期回访。'], ['跟踪反馈', '记录客户提出的问题和期望完成时间。']],
    ['服务响应', '15 分钟', '首次响应中位时长', ['统一受理', '将不同渠道的请求归入同一队列。'], ['优先处理', '为影响业务连续性的问题预留专人。']],
    ['交付质量', '96%', '首次验收通过率', ['提前核对', '在交付前确认关键需求和验收条件。'], ['复盘差异', '把高频返工原因纳入下一轮检查。']]
  ];
  return page(columns.map((defaults, index) => {
    const left = 88 + 482 * index, col = data?.columns?.[index], [head, metric, label] = fields(col, 'head metric metricLabel', defaults);
    const color = index === 1 ? accent : primary, start = `${left},206 ${left + 432},206 ${left + 460},234`;
    const frame = svg(`<polygon points="${start} ${left + 460},758 ${left},758" fill="${esc(cardBg)}" stroke="${esc(ctx.colors.border)}"/><polygon points="${start} ${left + 460},294 ${left},294" fill="${esc(color)}"/><path d="M${left + 28} 470h404" stroke="${esc(cardSub)}" opacity=".35"/>`);
    const points = [0, 1].map(point => {
      const [key, value] = fields(col?.points?.[point], 'k v', defaults[point + 3]);
      return `<div>${text(key, 22, cardText, 700) + text(value, 20, cardSub, 400, 2, 'margin-top:8px', 1.45)}</div>`;
    }).join('');
    return frame + box(left + 28, 206, 404, 88, text(head, 28, ink(color), 700), center) + box(left + 28, 318, 404, 132, text(metric, 46, readable(color, cardBg), 750, 1, num) + text(label, 22, cardSub, 500), center) + box(left + 28, 494, 404, 230, points, 'display:grid;grid-template-rows:115px 115px');
  }).join(''));
}

function editorial(ctx, data, surface) {
  // P1-07: Balanced vertical rhythm + generous 26px breathing space beside column hairlines
  const { page, text, main, muted, brand, accent, num } = theme(ctx);
  const columns = [
    ['01', '把问题说清楚', '一次延期可能来自需求变化，也可能来自审批等待。两个原因需要不同的解法。', '先还原真实交付过程'],
    ['02', '从小范围开始', '选择一个团队和一条完整流程，观察新做法是否真正减少等待与返工。', '试点前后同口径复测'],
    ['03', '让证据可见', '平均耗时缩短，并不意味着所有客户都更快得到稳定答复与体验。', '重点关注长尾慢请求'],
    ['04', '保留修订空间', '把有效做法沉淀为标准流程，同时清晰记录适用边界与例外场景。', '复盘校验前提是否成立']
  ];
  return page(
    [438, 800, 1162].map(left => box(left, 240, 1, 466, '', `border-left:1px solid ${muted};opacity:.32`)).join('') +
    columns.map((defaults, index) => {
      const [number, title, body, note] = fields(data?.columns?.[index], 'num title body note', defaults);
      const left = 88 + 362 * index;
      const isHighlight = index === (data?.highlightIdx ?? 0);
      return (
        box(left, 240, 314, 92, text(number, 68, isHighlight ? brand : muted, 700, 1, num)) +
        box(left, 356, 314, 52, text(title, 28, main, 700)) +
        box(left, 428, 314, 166, text(body, 21, main, 400, 4, '', 1.62)) +
        box(left, 608, 44, 3, '', `background:${isHighlight ? brand : accent};opacity:${isHighlight ? 0.9 : 0.45}`) +
        box(left, 628, 314, 78, text(note, 20, muted, 500, 2, '', 1.48))
      );
    }).join('')
  );
}

function chartTable(ctx, data, surface) {
  const { page, main, muted, primary, accent, ink, cardText, cardBg, num, isDark, pageBg } = theme(ctx);
  const names = ['新增', '续约', '增购'].map((name, index) => clean(data?.seriesNames?.[index], name));
  const sample = [[42, 28, 10], [48, 31, 14], [53, 34, 16], [59, 39, 18], [64, 43, 21]];
  const given = data?.rows?.length;

  // P1-06: Guarantee >= 32 grayscale luminance step across all 3 stacked bar series + crisp 1.5px seam
  let series3 = isDark ? mixHex(accent, '#e2e8f0', 0.62) : mixHex(primary, '#e2e8f0', 0.68);
  const g1 = grayLevel(primary), g2 = grayLevel(accent), g3 = grayLevel(series3);
  if (Math.abs(g3 - g2) < 32 || Math.abs(g3 - g1) < 32) {
    series3 = isDark ? '#cbd5e1' : '#94a3b8';
  }
  const colors = [primary, accent, series3];

  const rows = Array.from({ length: given >= 6 ? 6 : 5 }, (_, index) => {
    const row = data?.rows?.[index], label = clean(row?.label, `${index + 1}月`);
    const values = names.map((_, segment) => {
      const raw = row?.values?.[segment];
      const coerced = raw === '' || raw == null ? NaN : Number(raw);
      return Number.isFinite(coerced) ? coerced : given ? 0 : sample[index][segment];
    });
    return { label, values, total: values.reduce((sum, value) => sum + value, 0), pos: values.reduce((sum, value) => sum + Math.max(0, value), 0) };
  });

  const low = Math.min(0, ...rows.map(row => row.total - row.pos));
  const peak = Math.max(-low * 7.2, ...rows.map(row => row.pos)) || 1;
  const unit = 10 ** Math.floor(Math.log10(peak / 4));
  const step = Math.ceil(peak / 4 / unit) * unit;
  const scale = 90 / step;
  const slot = 658 / rows.length;
  const fmt = value => String(+value.toPrecision(12));
  const short = (value, limit) => { const chars = Array.from(value); return chars.length > limit ? chars.slice(0, limit).join('') : value; };
  const labelAt = (left, cy, value, size = 19, anchor = 'middle', numeric = false) => `<text x="${left}" y="${cy}" text-anchor="${anchor}" fill="${esc(size === 18 ? muted : main)}" font-size="${size}px" style="${esc(numeric ? num : '')}">${esc(value)}</text>`;

  let chart = names.map((name, index) => `<rect x="${130 + 235 * index}" y="227" width="18" height="18" rx="3" fill="${esc(colors[index])}"/>` + labelAt(158 + 235 * index, 243, short(name, 10), 19, 'start')).join('');
  for (let tick = 0; tick <= 4; tick++) {
    const cy = 664 - tick * 90;
    chart += `<path d="M180 ${cy}H838" stroke="${esc(muted)}" opacity="${tick ? 0.18 : 0.7}"/>` + labelAt(168, cy + 6, fmt(tick * step), 18, 'end', true);
  }
  rows.forEach(({ label, values, total }, index) => {
    const cx = 180 + (index + 0.5) * slot;
    let top = 664, bottom = 664;
    values.forEach((value, segment) => {
      const height = Math.abs(value) * scale;
      if (height <= 0.1) return;
      const cy = value < 0 ? bottom : top - height;
      if (value < 0) bottom += height;
      else top = cy;
      chart += `<rect x="${cx - 32}" y="${cy}" width="64" height="${height}" fill="${esc(colors[segment])}" stroke="${esc(pageBg)}" stroke-width="1.5"/>`;
    });
    chart += labelAt(cx, top - 12, fmt(total), 19, 'middle', true) + labelAt(cx, low < 0 ? 745 : 708, short(label, 5));
  });
  const line = (cells, header = false) => {
    const tag = header ? 'th' : 'td';
    return `<tr style="height:${header ? 62 : 68}px">` + cells.map((value, index) => `<${tag} style="${esc(`box-sizing:border-box;vertical-align:middle;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-size:20px;font-weight:${header ? 700 : 500};padding:0 12px;text-align:${index ? 'right' : 'left'};${index && !header ? num : ''}background:${header ? primary : cardBg};color:${header ? ink(primary) : cardText};border-bottom:1px solid ${ctx.colors.border}`)}">${esc(value)}</${tag}>`).join('') + '</tr>';
  };
  const table = `<table style="width:609px;table-layout:fixed;border-spacing:0;border-collapse:separate"><colgroup><col style="width:186px"><col span="3" style="width:141px"></colgroup><thead>${line(['类别', ...names], true)}</thead><tbody>${rows.map(row => line([row.label, ...row.values.map(fmt)])).join('')}</tbody></table>`;
  return page(svg(chart, true) + box(902, 220, 610, 516, `<div style="border-right:1px solid ${esc(ctx.colors.border)}">${table}</div>`));
}

function radial(ctx, data, surface) {
  const { page, text, main, muted, primary, accent, ink } = theme(ctx);
  const [title, sub] = fields(data, 'coreTitle coreSub', ['服务中枢', '统一调度']);
  const items = [
    ['需求接入', '汇总来自各渠道的服务请求。'],
    ['身份识别', '校验申请人的身份和权限。'],
    ['上下文补全', '关联客户历史与当前业务信息。'],
    ['任务分发', '根据优先级和技能匹配团队。'],
    ['过程跟踪', '记录处理进度并提醒超时事项。'],
    ['结果反馈', '同步处理结果并收集服务评价。']
  ];
  let paths = [174, 232].map(radius => `<circle cx="800" cy="484" r="${radius}" fill="none" stroke="${esc(muted)}" stroke-width="2" opacity=".25"/>`).join('') + `<circle cx="800" cy="484" r="102" fill="${esc(primary)}"/>`;
  const html = items.map((defaults, index) => {
    const [head, desc] = fields(data?.items?.[index], 'title desc', defaults);
    const side = index < 3 ? -1 : 1, row = index % 3, cy = 286 + 198 * row, cx = 800 + side * (row === 1 ? 288 : 230), color = esc(side < 0 ? primary : accent);
    paths += `<path d="M${cx} ${cy}h${side * 18}l${side * 10} ${(1 - row) * 10}H${800 + side * 332}" fill="none" stroke="${color}" stroke-width="2"/><circle cx="${cx}" cy="${cy}" r="17" fill="${color}" opacity=".15"/><circle cx="${cx}" cy="${cy}" r="10" fill="${color}"/>`;
    return box(side < 0 ? 96 : 1146, cy - 52, 358, 104, text(head, 24, main, 700) + text(desc, 20, muted, 400, 2), center + `text-align:${side < 0 ? 'right' : 'left'}`);
  }).join('');
  return page(svg(paths) + html + box(720, 426, 160, 116, text(title, 30, ink(primary), 700, 2) + text(sub, 20, ink(primary), 500), center + 'text-align:center'));
}

export const CONTENT_RENDERERS_B = {
  'arc-3v3': arc,
  'time-spine': timeline,
  'chamfer-bento': bento,
  'editorial-4col': editorial,
  'stacked-table': chartTable,
  'radial-core': radial
};

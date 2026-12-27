import { escapeHtml } from './render-shells.mjs';

/**
 * Amy-PPT v8.0 — S13–S18 正文与数据原型
 *
 * 画布正文区：x = 88..1512，y = 190..796
 * 所有图形使用原生 SVG，所有文字保留为可编辑文本。
 *
 * 配色读取 ctx、ctx.colors、ctx.palette、ctx.tokens、
 * ctx.theme、surface 等对象中的 pageBg、primary、accent。
 *
 * 数值约定：
 *   stages[].rate 支持 0.53、53、'53%'。
 *   items[].percent 和 bars[].value 使用 0–100。
 *
 * 验证范围：
 *   已使用同签名 escapeHtml 替身完成内存渲染及几何、对比度检查。
 *   当前环境未取得实际 render-shells.mjs，尚未进行宿主集成和字体实测。
 */

const BLACK = [0, 0, 0];
const WHITE = [255, 255, 255];

const clamp = n => Math.max(0, Math.min(100, n));

const mix = (a, b, t) =>
  a.map((v, i) => Math.round(v + (b[i] - v) * t));

const hex = c =>
  '#' + c.map(n => n.toString(16).padStart(2, '0')).join('');

function rgb(value, fallback) {
  const s = String(value ?? '').trim().toLowerCase();

  if (s === 'white') return WHITE;
  if (s === 'black') return BLACK;

  const h = s.match(/^#?([0-9a-f]{3}|[0-9a-f]{6})$/);

  if (h) {
    const code = h[1].length === 3
      ? h[1].replace(/./g, '$&$&')
      : h[1];

    return code.match(/../g).map(v => parseInt(v, 16));
  }

  const m = s.match(
    /^rgb\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)\s*\)$/
  );

  return m
    ? m.slice(1).map(v => Math.min(255, +v))
    : fallback;
}

/* -------------------------------------------------------------------------- */
/* WCAG 相对亮度、文字对比度及灰度层级                                          */
/* -------------------------------------------------------------------------- */

function lum(c) {
  const [r, g, b] = c.map(n => {
    const v = n / 255;

    return v <= 0.04045
      ? v / 12.92
      : ((v + 0.055) / 1.055) ** 2.4;
  });

  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a, b) {
  const x = lum(a);
  const y = lum(b);

  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

function ink(bg) {
  if (contrast(WHITE, bg) >= 4.5) return WHITE;

  const deep = [15, 23, 34];

  return contrast(deep, bg) >= 4.5 ? deep : BLACK;
}

/**
 * 向指定端色寻找满足条件的最小混合比例。
 * 二分搜索保留尽可能多的原始主题色。
 */
function adjust(c, end, ok) {
  if (ok(c)) return c;

  let lo = 0;
  let hi = 1;

  for (let i = 0; i < 12; i++) {
    const mid = (lo + hi) / 2;

    if (ok(mix(c, end, mid))) {
      hi = mid;
    } else {
      lo = mid;
    }
  }

  return mix(c, end, hi);
}

function readable(c, bg, ratio = 4.5) {
  const end = contrast(WHITE, bg) > contrast(BLACK, bg)
    ? WHITE
    : BLACK;

  return adjust(c, end, v => contrast(v, bg) >= ratio);
}

function theme(ctx, surface) {
  const dark = !!ctx.isDark;

  const sources = [
    ctx,
    ctx.colors,
    ctx.palette,
    ctx.tokens,
    ctx.theme?.colors,
    ctx.theme,
    surface,
    surface?.colors,
    surface?.palette
  ];

  const get = key => sources.find(s => s?.[key] != null)?.[key];

  const page = rgb(
    get('pageBg') ?? get('bg') ?? surface,
    dark ? [19, 26, 36] : WHITE
  );

  const primary = rgb(get('primary'), [31, 96, 178]);
  const accent = rgb(get('accent'), [17, 146, 144]);

  // 暗色模式下将卡片 RGB 各通道抬升 19 级。
  const card = dark
    ? page.map(n => Math.min(255, n + 19))
    : mix(WHITE, primary, 0.025);

  const edge = readable(
    mix(card, primary, 0.24),
    card,
    dark ? 3 : 1.55
  );

  const brand = readable(primary, page);
  const guide = readable(primary, page, 3);

  const muted = bg =>
    readable(mix(bg, ink(bg), 0.7), bg);

  /**
   * 保留 primary → accent 的色相过渡，同时约束每层相对亮度。
   * 五层对应约 39 级的等效灰阶间隔。
   * 四层对应约 52 级的等效灰阶间隔。
   */
  function tier(i, n) {
    const t = n <= 1 ? 0 : i / (n - 1);
    const c = mix(primary, accent, t);

    const gray = Math.round(
      dark ? 66 + 156 * t : 222 - 156 * t
    );

    const target = lum([gray, gray, gray]);

    return lum(c) < target
      ? adjust(c, WHITE, v => lum(v) >= target)
      : adjust(c, BLACK, v => lum(v) <= target);
  }

  return {
    page,
    primary,
    accent,
    card,
    edge,
    brand,
    guide,
    muted,
    tier
  };
}

/* -------------------------------------------------------------------------- */
/* 数据归一化与平衡换行                                                        */
/* -------------------------------------------------------------------------- */

const clean = v =>
  String(v ?? '').replace(/\s+/gu, ' ').trim();

const two = n =>
  String(n).padStart(2, '0');

const rows = (data, defaults) =>
  defaults.map((d, i) => ({
    ...d,
    ...data?.[i]
  }));

const percent = v =>
  clamp(parseFloat(v) || 0);

const pct = n =>
  `${Math.round(n * 100) / 100}%`;

/**
 * 以 em 为单位估计混合中英文文本宽度。
 * 中文全角字符按 1em 计算，等宽数字按 0.61em 计算。
 */
function em(s, mono = false) {
  let w = 0;

  for (const c of s) {
    if (/[^\x00-\x7f]/u.test(c)) {
      w += 1;
    } else if (mono) {
      w += 0.61;
    } else if (/[ ilI.,'!:|]/.test(c)) {
      w += 0.32;
    } else if (/[MW@%]/.test(c)) {
      w += 0.96;
    } else {
      w += 0.62;
    }
  }

  return w;
}

/**
 * 动态规划平衡换行。
 *
 * 1. 小数、百分数、英文缩写和连续英文单词作为不可拆分单元。
 * 2. 左括号与后续文字绑定，句末标点与前文绑定。
 * 3. 优先在语义标点处断行。
 * 4. 拒绝产生一至两个汉字的孤行。
 * 5. 保留全部输入文字，超出预算时使用 SVG 水平长度约束。
 */
function wrapBalanced(
  value,
  width,
  size,
  maxLines,
  minLines = 1
) {
  const s = clean(value);

  if (!s) return [];

  const tokens = s.match(
    /[+-]?\d+(?:[.,:/-]\d+)*(?:\s*[%％‰]|[A-Za-z]+)?|[A-Za-z0-9]+(?:[._+&/-][A-Za-z0-9]+)*\.?|\s+|./gu
  );

  const words = [];
  let prefix = '';

  for (const token of tokens) {
    if (/^[（《“「【(]$/.test(token)) {
      prefix += token;
    } else if (
      words.length &&
      /^[\s，。！？：；、）》”」】,.!?;:)%％]$/.test(token)
    ) {
      words[words.length - 1] += token;
    } else {
      words.push(prefix + token);
      prefix = '';
    }
  }

  if (prefix) words.push(prefix);

  const cap = width / size;
  const total = em(s);

  const count = Math.min(
    maxLines,
    words.length,
    Math.max(minLines, Math.ceil(total / cap))
  );

  if (count < 2 || total < 6) return [s];

  const sums = [0];

  for (const w of words) {
    sums.push(sums.at(-1) + em(w));
  }

  const target = total / count;

  let dp = [{
    cost: 0,
    lines: []
  }];

  for (let k = 1; k <= count; k++) {
    const next = [];

    for (let j = k; j <= words.length - count + k; j++) {
      if (k === count && j !== words.length) continue;

      for (let i = k - 1; i < j; i++) {
        if (!dp[i]) continue;

        const len = sums[j] - sums[i];

        if (len < 2.9) continue;

        if (
          len < 3.9 &&
          [...words.slice(i, j).join('').trim()].length < 3
        ) {
          continue;
        }

        const penalty =
          i && !/[，。：、；！？,;.!?]\s*$/.test(words[i - 1])
            ? 18
            : 0;

        const cost =
          dp[i].cost +
          penalty +
          (len - target) ** 2 +
          16 * Math.max(0, len - cap) ** 2;

        if (!next[j] || cost < next[j].cost) {
          next[j] = {
            cost,
            lines: [
              ...dp[i].lines,
              words.slice(i, j).join('').trim()
            ]
          };
        }
      }
    }

    dp = next;
  }

  return dp[words.length]?.lines ??
    wrapBalanced(s, width, size, count - 1, 1);
}

/* -------------------------------------------------------------------------- */
/* 统一 SVG 绘制原语                                                          */
/* -------------------------------------------------------------------------- */

function text(
  x,
  y,
  value,
  size,
  color,
  width,
  weight = 600,
  anchor = 'middle',
  mono = false
) {
  const s = clean(value);

  if (!s) return '';

  const naturalW = em(s, mono) * size;
  const clampAttr = naturalW > width
    ? ` textLength="${width}" lengthAdjust="spacingAndGlyphs"`
    : '';

  const font = mono
    ? 'Consolas,Menlo,monospace'
    : 'Microsoft YaHei,PingFang SC,Noto Sans CJK SC,sans-serif';

  return (
    `<text x="${x}" y="${y}"` +
    ` text-anchor="${anchor}"` +
    ` dominant-baseline="central"` +
    ` font-family="${font}"` +
    ` font-size="${size}px"` +
    ` font-weight="${weight}"` +
    ` fill="${hex(color)}"` +
    `${clampAttr}>` +
    `${escapeHtml(s)}</text>`
  );
}

function body(
  x,
  y,
  value,
  width,
  size,
  gap,
  maxLines,
  color,
  anchor = 'start'
) {
  const raw = String(value ?? '');
  const lines = raw.includes('\n')
    ? raw
        .split('\n')
        .map(clean)
        .filter(Boolean)
        .slice(0, maxLines)
    : wrapBalanced(
        raw,
        width,
        size,
        maxLines,
        em(clean(raw)) * size > width * 0.92 ? 2 : 1
      );

  return lines.map((line, i) =>
    text(
      x,
      y + (i - (lines.length - 1) / 2) * gap,
      line,
      size,
      color,
      width,
      400,
      anchor
    )
  ).join('');
}

function svg(content) {
  return (
    '<svg viewBox="88 190 1424 606"' +
    ' width="1424" height="606"' +
    ' style="position:absolute;left:88px;top:190px;' +
    'width:1424px;height:606px;display:block">' +
    content +
    '</svg>'
  );
}

/**
 * 描边向内收缩半个线宽，保证外接矩形严格等于传入坐标。
 */
function rect(x, y, w, h, r, fill, stroke) {
  const d = stroke ? 0.75 : 0;

  const border = stroke
    ? ` stroke="${hex(stroke)}" stroke-width="1.5"`
    : '';

  return (
    `<rect x="${x + d}" y="${y + d}"` +
    ` width="${w - 2 * d}" height="${h - 2 * d}"` +
    ` rx="${r}" fill="${hex(fill)}"${border}/>`
  );
}

function line(d, color, width = 1.5, dashed = false) {
  const dash = dashed
    ? ' stroke-dasharray="6 6"'
    : '';

  return (
    `<path d="${d}" fill="none"` +
    ` stroke="${hex(color)}"` +
    ` stroke-width="${width}"${dash}/>`
  );
}

function dot(x, y, r, color) {
  return (
    `<circle cx="${x}" cy="${y}"` +
    ` r="${r}" fill="${hex(color)}"/>`
  );
}

/**
 * a、b 分别表示顶边和底边半宽。
 * 上下描边中心向外移动 0.75px，使实际填色净高度保持为 h。
 * 当相邻中心间距为 h + 4 时，相邻填色间净空为 4px。
 */
function trapezoid(cx, cy, h, a, b, color, page) {
  const top = cy - h / 2 - 0.75;
  const bottom = cy + h / 2 + 0.75;

  const points = [
    `${cx - a},${top}`,
    `${cx + a},${top}`,
    `${cx + b},${bottom}`,
    `${cx - b},${bottom}`
  ].join(' ');

  return (
    `<polygon points="${points}"` +
    ` fill="${hex(color)}"` +
    ` stroke="${hex(page)}"` +
    ' stroke-width="1.5"/>'
  );
}

/* -------------------------------------------------------------------------- */
/* S13 — 五层转化漏斗与阶段通过率                                              */
/* -------------------------------------------------------------------------- */

function funnel(ctx, payload, surface) {
  const t = theme(ctx, surface);
  const unit = clean(payload?.unit ?? '人');

  const stages = rows(payload?.stages, [
    {
      name: '投递简历',
      count: 188,
      rate: 100,
      note: '本期共收到 188 份有效简历'
    },
    {
      name: '简历初筛',
      count: 100,
      rate: 53,
      note: '具备岗位所需经验的候选人过半'
    },
    {
      name: '专业面试',
      count: 50,
      rate: 50,
      note: '半数候选人通过专业能力评估'
    },
    {
      name: '综合复试',
      count: 30,
      rate: 60,
      note: '重点考察跨团队协作能力'
    },
    {
      name: '确认入职',
      count: 16,
      rate: 53,
      note: '本期共 16 人确认入职'
    }
  ]);

  /*
   * 漏斗中心 x = 440
   * 各层顶宽 620、540、460、380、300
   * 各层底宽 540、460、380、300、220
   * 填色高度 108，层间净距 4
   * 整体填色范围 y = 215..771
   */

  return svg(stages.map(({ name, count, rate, note }, i) => {
    const y = 269 + 112 * i;

    const a = 310 - 40 * i;
    const b = a - 40;

    const fill = t.tier(i, 5);
    const fg = ink(fill);

    const value = clean(count) + unit;

    // 使用梯形中线可用宽度，为两侧斜腰和文字间隔预留空间；底部窄梯形自动切换上下双行居中堆叠。
    const available = a + b - 50;
    const naturalNameW = em(clean(name)) * 22;
    const naturalValW = em(value, true) * 26;
    const stacked = i === 4 || (naturalNameW + naturalValW + 20 > available);

    const labelW = Math.min(
      naturalNameW,
      available * 0.54
    );

    const valueW = Math.min(
      naturalValW,
      available - labelW
    );

    const x = 440 - (labelW + valueW + 20) / 2;

    const n = Number(rate);

    const label = Number.isFinite(n)
      ? pct(n >= 0 && n <= 1 ? n * 100 : n)
      : clean(rate);

    const badgeText = /^[0-9.]+[%％]$/.test(label)
      ? `转化率 ${label}`
      : label;

    const badge = readable(
      mix(t.primary, t.accent, i / 4),
      t.page
    );

    const guideStart = 440 + (a + b) / 2;

    const funnelLabels = stacked
      ? text(
          440,
          y - 17,
          name,
          21,
          fg,
          Math.max(180, 2 * a - 54),
          700,
          'middle'
        ) +
        text(
          440,
          y + 19,
          value,
          23,
          fg,
          Math.max(176, 2 * b),
          700,
          'middle',
          true
        )
      : text(
          x,
          y,
          name,
          22,
          fg,
          labelW,
          700,
          'start'
        ) +
        text(
          x + labelW + 20,
          y,
          value,
          26,
          fg,
          valueW,
          700,
          'start',
          true
        );

    return (
      line(
        `M${guideStart} ${y} H840`,
        t.guide,
        1.5,
        true
      ) +

      trapezoid(
        440,
        y,
        108,
        a,
        b,
        fill,
        t.page
      ) +

      funnelLabels +

      rect(
        840,
        y - 26,
        198,
        52,
        26,
        badge
      ) +

      text(
        939,
        y,
        badgeText,
        21,
        ink(badge),
        174,
        700
      ) +

      text(
        1060,
        y,
        note,
        20,
        ink(t.page),
        436,
        400,
        'start'
      )
    );
  }).join(''));
}

/* -------------------------------------------------------------------------- */
/* S14 — 四层战略金字塔                                                        */
/* -------------------------------------------------------------------------- */

function pyramid(ctx, payload, surface) {
  const t = theme(ctx, surface);

  const tiers = rows(payload?.tiers, [
    {
      rank: '01',
      title: '战略目标',
      metric: '增长 20%',
      desc: '聚焦核心市场，明确年度收入与利润目标。'
    },
    {
      rank: '02',
      title: '业务布局',
      metric: '3 条产品线',
      desc: '按客户需求调整产品组合，优先投入高增长业务。'
    },
    {
      rank: '03',
      title: '能力建设',
      metric: '8 项专项计划',
      desc: '打通研发与交付流程，缩短从立项到上线的周期。'
    },
    {
      rank: '04',
      title: '组织保障',
      metric: '覆盖 12 个团队',
      desc: '明确各团队职责，按月复盘资源投入与执行进度。'
    }
  ]);

  /*
   * 金字塔中心 x = 800
   * 顶部保留 200px 平顶，容纳层名与指标。
   * 底部宽度 620px，覆盖 x = 490..1110。
   * 左卡 x = 104..464，右卡 x = 1136..1496。
   * 单卡尺寸 360 × 144。
   */

  return svg(tiers.map(({ rank, title, desc, metric }, i) => {
    const side = i % 2 ? 1 : -1;
    const x = side < 0 ? 104 : 1136;

    const y = 282 + i * 140;
    const cy = y - side * 12;

    const a = 100 + 52.5 * i;
    const b = a + 52.5;

    const fill = t.tier(i, 4);
    const fg = ink(fill);

    const start = 800 + side * (a + b) / 2;
    const end = 800 + side * 336;

    const connector =
      `M${start} ${y}` +
      ` H${end - side * 32}` +
      ` l${side * 12} ${-side * 12}` +
      ` H${end}`;

    const rankStr = clean(rank);
    const rankMono = /^[0-9A-Za-z.-]+$/.test(rankStr);
    const rankSlotW = Math.max(44, Math.min(92, Math.ceil(em(rankStr, rankMono) * 20) + 4));
    const titleX = x + 22 + rankSlotW + 12;
    const titleSlotW = x + 340 - titleX;

    return (
      line(connector, t.guide) +

      trapezoid(
        800,
        y,
        136,
        a,
        b,
        fill,
        t.page
      ) +

      text(
        800,
        y - 18,
        title,
        i === 0 ? 21 : 23,
        fg,
        2 * a + 16,
        700
      ) +

      text(
        800,
        y + 20,
        metric,
        20,
        fg,
        a + b - 20,
        600
      ) +

      rect(
        x,
        cy - 72,
        360,
        144,
        16,
        t.card,
        t.edge
      ) +

      dot(end, cy, 4, t.guide) +

      text(
        x + 22,
        cy - 34,
        rank,
        20,
        readable(t.primary, t.card),
        rankSlotW,
        700,
        'start',
        rankMono
      ) +

      text(
        titleX,
        cy - 34,
        title,
        22,
        ink(t.card),
        titleSlotW,
        700,
        'start'
      ) +

      body(
        x + 22,
        cy + 19,
        desc,
        316,
        20,
        29,
        2,
        t.muted(t.card)
      )
    );
  }).join(''));
}

/* -------------------------------------------------------------------------- */
/* S15 — 2×2 环形进度仪表矩阵                                                  */
/* -------------------------------------------------------------------------- */

function gauges(ctx, payload, surface) {
  const t = theme(ctx, surface);

  const items = rows(payload?.items, [
    {
      percent: 86,
      label: '完成率',
      title: '设计方案确认',
      desc: '主要空间布局已获确认，剩余工作集中在照明和收纳细节。'
    },
    {
      percent: 72,
      label: '到货率',
      title: '主材采购',
      desc: '地板与墙砖已入库，定制木作将在下周分批到场。'
    },
    {
      percent: 65,
      label: '施工进度',
      title: '现场施工',
      desc: '水电与防水工程已验收，施工团队正分区铺设地砖。'
    },
    {
      percent: 94,
      label: '合格率',
      title: '质量验收',
      desc: '本轮发现的缺陷集中在收口部位，现场团队已安排复检。'
    }
  ]);

  /*
   * 左右卡片横坐标 90、818，卡片宽度 692。
   * 上下卡片纵坐标 201、511，卡片高度 274。
   * 行列间距均为 36px。
   * 最右边界 1510，最下边界 785。
   */

  const circumference = 148 * Math.PI;
  const fg = ink(t.card);

  return svg(items.map(({ percent: p, label, title, desc }, i) => {
    const x = 90 + (i % 2) * 728;
    const y = 201 + Math.floor(i / 2) * 310;

    const cx = x + 126;
    const cy = y + 137;

    const value = percent(p);

    const color = readable(
      i % 2 ? t.accent : t.primary,
      t.card
    );

    const arc = circumference * value / 100;

    const ring =
      `<circle cx="${cx}" cy="${cy}"` +
      ' r="74" fill="none"' +
      ' stroke-width="14"' +
      ` stroke="${hex(color)}"`;

    // 平头描边保证可见弧长与百分比一致，0% 时不残留圆点。
    const track = ring + ' stroke-opacity="0.16"/>';

    const progress =
      ring +
      ` stroke-dasharray="${arc} ${circumference - arc}"` +
      ` transform="rotate(-90 ${cx} ${cy})"/>`;

    return (
      rect(
        x,
        y,
        692,
        274,
        20,
        t.card,
        t.edge
      ) +

      track +

      progress +

      text(
        cx,
        cy - 13,
        pct(value),
        38,
        fg,
        118,
        700,
        'middle',
        true
      ) +

      text(
        cx,
        cy + 24,
        label,
        18,
        t.muted(t.card),
        108,
        500
      ) +

      text(
        x + 246,
        cy - 57,
        title,
        26,
        fg,
        410,
        700,
        'start'
      ) +

      body(
        x + 246,
        cy + 26,
        desc,
        410,
        20,
        31,
        3,
        t.muted(t.card)
      )
    );
  }).join(''));
}

/* -------------------------------------------------------------------------- */
/* S16 — 五阶递增 KPI 阶梯                                                     */
/* -------------------------------------------------------------------------- */

function stairs(ctx, payload, surface) {
  const t = theme(ctx, surface);

  const steps = rows(payload?.steps, [
    {
      num: '01',
      metric: '12%',
      title: '需求验证',
      desc: '访谈首批目标客户，确认最常见的使用场景。'
    },
    {
      num: '02',
      metric: '28%',
      title: '小范围试点',
      desc: '邀请种子用户试用，记录首次使用时的问题。'
    },
    {
      num: '03',
      metric: '46%',
      title: '产品优化',
      desc: '简化核心操作流程，减少用户等待时间。'
    },
    {
      num: '04',
      metric: '68%',
      title: '渠道拓展',
      desc: '联合区域合作伙伴，将服务覆盖到更多城市。'
    },
    {
      num: '05',
      metric: '92%',
      title: '规模交付',
      desc: '统一交付与验收标准，保障各区域服务质量。'
    }
  ]);

  /*
   * 采用明确指定的五阶柱顶坐标。
   *
   *           第一阶  第二阶  第三阶  第四阶  第五阶
   * 柱顶 y      470     412     354     296     238
   * 柱高        290     348     406     464     522
   * 底边 y      760     760     760     760     760
   *
   * 柱宽 268，柱间距 15，整体横向范围 100..1500。
   * 第五阶悬浮指标中心 y = 212，字号 34px。
   */

  return svg(steps.map(({ num, metric, title, desc }, i) => {
    const x = 100 + 283 * i;
    const y = 470 - 58 * i;
    const h = 760 - y;

    const fill = t.tier(i, 5);
    const fg = ink(fill);

    // 随柱高增加调整内容组位置，维持编号和正文之间的呼吸空间。
    const ty = y + 101 + (h - 290) * 0.36;

    return (
      rect(
        x,
        y,
        268,
        h,
        0,
        fill
      ) +

      text(
        x + 134,
        y - 26,
        metric,
        34,
        t.brand,
        260,
        800,
        'middle',
        true
      ) +

      text(
        x + 24,
        y + 36,
        two(num),
        20,
        fg,
        45,
        700,
        'start',
        true
      ) +

      line(
        `M${x + 78} ${y + 36} h166`,
        mix(fill, fg, 0.5)
      ) +

      text(
        x + 134,
        ty,
        title,
        24,
        fg,
        236,
        700
      ) +

      body(
        x + 134,
        ty + 83,
        desc,
        228,
        19,
        29,
        3,
        fg,
        'middle'
      )
    );
  }).join(''));
}

/* -------------------------------------------------------------------------- */
/* S17 — 核心总指标与五项水平占比排名                                          */
/* -------------------------------------------------------------------------- */

function ranking(ctx, payload, surface) {
  const t = theme(ctx, surface);

  const {
    heroMetric = '82%',
    heroLabel = '年度目标达成率',
    heroSub = '五项节能项目平均达成率为 82%，其中照明改造进度领先。'
  } = payload ?? {};

  const bars = rows(payload?.bars, [
    {
      label: '照明系统改造',
      value: 96
    },
    {
      label: '生产设备节能',
      value: 89
    },
    {
      label: '可再生能源采购',
      value: 84
    },
    {
      label: '建筑能耗管理',
      value: 75
    },
    {
      label: '运输路线优化',
      value: 66
    }
  ]);

  /*
   * 主指标卡 x = 88..500，y = 212..774。
   * 进度条 x = 540..1512，完整宽度 972。
   * 五行中心 y = 239、355、471、587、703。
   * 最后一条轨道下边界 y = 755。
   */

  const bg = ctx.isDark ? t.card : t.brand;
  const fg = ink(bg);

  const track = mix(t.page, ink(t.page), 0.13);

  const hero =
    rect(
      88,
      212,
      412,
      562,
      22,
      bg,
      ctx.isDark ? t.edge : bg
    ) +

    text(
      294,
      360,
      heroLabel,
      24,
      fg,
      362,
      700
    ) +

    text(
      294,
      456,
      heroMetric,
      72,
      fg,
      372,
      800,
      'middle',
      true
    ) +

    line(
      'M238 536 H350',
      fg,
      3
    ) +

    body(
      294,
      617,
      heroSub,
      338,
      20,
      31,
      3,
      t.muted(bg),
      'middle'
    );

  const rankingBars = bars.map(({ label, value, display }, i) => {
    const y = 239 + 116 * i;
    const v = percent(value);

    const color = readable(
      i === 0 ? t.primary : t.accent,
      track
    );

    const fillWidth = 972 * v / 100;

    return (
      text(
        540,
        y,
        label,
        22,
        ink(t.page),
        714,
        600,
        'start'
      ) +

      text(
        1512,
        y,
        display ?? pct(v),
        24,
        readable(color, t.page),
        234,
        700,
        'end',
        true
      ) +

      rect(
        540,
        y + 34,
        972,
        18,
        9,
        track
      ) +

      (
        v > 0
          ? rect(
              540,
              y + 34,
              fillWidth,
              18,
              9,
              color
            )
          : ''
      )
    );
  }).join('');

  return svg(hero + rankingBars);
}

/* -------------------------------------------------------------------------- */
/* S18 — 五节点顺时针闭环流程                                                  */
/* -------------------------------------------------------------------------- */

function cycle(ctx, payload, surface) {
  const t = theme(ctx, surface);

  const {
    coreTitle = '持续改进',
    coreSub = '每月复盘'
  } = payload ?? {};

  const nodes = rows(payload?.nodes, [
    {
      step: '01',
      title: '发现问题',
      desc: '汇总用户反馈，定位影响体验的关键环节。'
    },
    {
      step: '02',
      title: '分析原因',
      desc: '结合现场记录与业务数据，验证问题成因。'
    },
    {
      step: '03',
      title: '制定方案',
      desc: '明确改进措施与责任人，选定衡量成效的指标。'
    },
    {
      step: '04',
      title: '执行验证',
      desc: '小范围实施方案，比较调整前后的结果。'
    },
    {
      step: '05',
      title: '复盘推广',
      desc: '总结有效的改进措施，下一轮跟进遗留问题。'
    }
  ]);

  /*
   * 椭圆中心 (800, 492)，半轴 (540, 228)。
   * 每张节点卡宽 340、高 126。
   *
   * 节点    左边界       上边界       右边界       下边界
   *  01     630.000      201.000      970.000      327.000
   *  02    1143.571      358.544     1483.571      484.544
   *  03     947.404      613.456     1287.404      739.456
   *  04     312.596      613.456      652.596      739.456
   *  05     116.429      358.544      456.429      484.544
   *
   * 中央圆外接范围 x = 708..892，y = 400..584。
   * 所有节点均位于目标安全区，彼此及中央圆之间保留净距。
   */

  const rx = 540;
  const ry = 228;

  const angle = i => i * 2 * Math.PI / 5;

  const point = a => [
    800 + rx * Math.sin(a),
    492 - ry * Math.cos(a)
  ];

  /**
   * 从节点中心沿椭圆向前或向后求交。
   * 半宽 170、半高 63，分别增加 12px 作为箭头安全距离。
   */
  function boundary(a, sign) {
    const [x, y] = point(a);

    let lo = 0;
    let hi = Math.PI / 5;

    for (let i = 0; i < 24; i++) {
      const mid = (lo + hi) / 2;
      const [u, v] = point(a + sign * mid);

      if (
        Math.abs(u - x) < 182 &&
        Math.abs(v - y) < 75
      ) {
        lo = mid;
      } else {
        hi = mid;
      }
    }

    return a + sign * hi;
  }

  /**
   * 通过椭圆切向量计算箭头旋转角。
   * 箭头采用独立 polygon，无需 marker 或全局 SVG ID。
   */
  const arrows = nodes.map((_, i) => {
    const start = boundary(angle(i), 1);
    const end = boundary(angle(i + 1), -1);

    const [x, y] = point(end);

    const dx = rx * Math.cos(end);
    const dy = ry * Math.sin(end);

    const turn = Math.atan2(dy, dx) * 180 / Math.PI;

    // 将弧线末端向后收缩，使其与箭头尾部自然衔接。
    const stop = end - 18 / Math.hypot(dx, dy);

    const [sx, sy] = point(start);
    const [ex, ey] = point(stop);

    const arc =
      `M${sx} ${sy}` +
      ` A${rx} ${ry} 0 0 1 ${ex} ${ey}`;

    const arrowHead =
      '<polygon points="0,0 -20,-10 -16,0 -20,10"' +
      ` transform="translate(${x} ${y}) rotate(${turn})"` +
      ` fill="${hex(t.guide)}"/>`;

    return line(arc, t.guide, 4) + arrowHead;
  }).join('');

  const core =
    dot(
      800,
      492,
      92,
      t.brand
    ) +

    dot(
      800,
      492,
      86,
      t.card
    ) +

    text(
      800,
      474,
      coreTitle,
      28,
      ink(t.card),
      150,
      700
    ) +

    text(
      800,
      518,
      coreSub,
      18,
      t.muted(t.card),
      136,
      500
    );

  const cards = nodes.map(({ step, title, desc }, i) => {
    const [x, y] = point(angle(i));

    const badge = readable(
      mix(t.primary, t.accent, i / 4),
      t.card
    );

    return (
      rect(
        x - 170,
        y - 63,
        340,
        126,
        18,
        t.card,
        t.edge
      ) +

      dot(
        x - 128,
        y - 29,
        21,
        badge
      ) +

      text(
        x - 128,
        y - 29,
        two(step),
        18,
        ink(badge),
        34,
        700,
        'middle',
        true
      ) +

      text(
        x - 92,
        y - 29,
        title,
        23,
        ink(t.card),
        242,
        700,
        'start'
      ) +

      body(
        x - 148,
        y + 22,
        desc,
        296,
        19,
        25,
        2,
        t.muted(t.card)
      )
    );
  }).join('');

  return svg(arrows + core + cards);
}

/* -------------------------------------------------------------------------- */
/* Amy-PPT v8.0 正文原型注册表                                                 */
/* -------------------------------------------------------------------------- */

export const CONTENT_RENDERERS_V8 = {
  'conversion-funnel': funnel,
  'pyramid-4tier': pyramid,
  'donut-gauge-2x2': gauges,
  'stepped-staircase': stairs,
  'progress-ranking': ranking,
  'cycle-5node': cycle
};

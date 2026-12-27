import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  escapeHtml,
  SURFACE_RENDERERS,
  MOTIF_RENDERERS,
  HEADER_RENDERERS,
  COVER_RENDERERS,
  TOC_RENDERERS,
  DIVIDER_RENDERERS
} from './render-shells.mjs'
import {
  SURFACE_RENDERERS_V8,
  HEADER_RENDERERS_V8,
  COVER_RENDERERS_V8,
  TOC_RENDERERS_V8,
  DIVIDER_RENDERERS_V8
} from './render-shells-v8.mjs'
import { CONTENT_RENDERERS_A } from './render-contents-a.mjs'
import { CONTENT_RENDERERS_B } from './render-contents-b.mjs'
import { CONTENT_RENDERERS_V8 } from './render-contents-v8.mjs'
import { getContentPayload } from './domain-content.mjs'
import { buildV7SkillMarkdown } from './skill-v7-builder.mjs'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const REPO_ROOT = path.resolve(__dirname, '..', '..')
const STYLES_ROOT = path.join(REPO_ROOT, 'resources', 'styles')

const ALL_SURFACES = { ...SURFACE_RENDERERS, ...SURFACE_RENDERERS_V8 }
const ALL_HEADERS = { ...HEADER_RENDERERS, ...HEADER_RENDERERS_V8 }
const ALL_COVERS = { ...COVER_RENDERERS, ...COVER_RENDERERS_V8 }
const ALL_TOCS = { ...TOC_RENDERERS, ...TOC_RENDERERS_V8 }
const ALL_DIVIDERS = { ...DIVIDER_RENDERERS, ...DIVIDER_RENDERERS_V8 }
const CONTENT_RENDERERS = {
  ...CONTENT_RENDERERS_A,
  ...CONTENT_RENDERERS_B,
  ...CONTENT_RENDERERS_V8
}

const FONT_STACKS_BY_SCHEME = {
  'modern-chinese': {
    title: "'Noto Sans SC', 'PingFang SC', 'Microsoft YaHei', sans-serif",
    body: "'Noto Sans SC', 'PingFang SC', 'Microsoft YaHei', sans-serif",
    num: "'Inter', 'DIN Alternate', 'Noto Sans SC', sans-serif"
  },
  'editorial-publishing': {
    title: "'Noto Serif SC', 'Songti SC', 'STSong', Georgia, serif",
    body: "'Noto Sans SC', 'PingFang SC', 'Microsoft YaHei', sans-serif",
    num: "'Playfair Display', 'DIN Alternate', Georgia, serif"
  },
  'brand-launch': {
    title: "'ZCOOL XiaoWei', 'Noto Sans SC', 'PingFang SC', sans-serif",
    body: "'Noto Sans SC', 'PingFang SC', 'Microsoft YaHei', sans-serif",
    num: "'Space Grotesk', 'DIN Alternate', sans-serif"
  },
  'international-tech': {
    title: "'Space Grotesk', 'Noto Sans SC', 'PingFang SC', sans-serif",
    body: "'Inter', 'Noto Sans SC', 'PingFang SC', 'Microsoft YaHei', sans-serif",
    num: "'Space Grotesk', 'Inter', 'DIN Alternate', sans-serif"
  },
  'finance-premium': {
    title: "'Playfair Display', 'Noto Serif SC', 'Songti SC', Georgia, serif",
    body: "'Noto Sans SC', 'PingFang SC', 'Microsoft YaHei', sans-serif",
    num: "'Playfair Display', 'DIN Alternate', Georgia, serif"
  },
  'scholar-serif': {
    title: "'Noto Serif SC', 'Merriweather', 'Songti SC', Georgia, serif",
    body: "'Noto Sans SC', 'PingFang SC', 'Microsoft YaHei', sans-serif",
    num: "'Merriweather', 'DIN Alternate', Georgia, serif"
  },
  'ink-heritage': {
    title: "'Noto Serif SC', 'Songti SC', 'STSong', Georgia, serif",
    body: "'Noto Serif SC', 'Noto Sans SC', 'PingFang SC', serif",
    num: "'Noto Serif SC', 'Songti SC', serif"
  },
  'poster-impact': {
    title: "'Bebas Neue', 'Montserrat', 'Noto Sans SC', 'Microsoft YaHei', sans-serif",
    body: "'Montserrat', 'Noto Sans SC', 'PingFang SC', sans-serif",
    num: "'Bebas Neue', 'Montserrat', 'DIN Alternate', sans-serif"
  },
  'code-mono': {
    title: "'Fira Code', 'Noto Sans SC', 'PingFang SC', sans-serif",
    body: "'Inter', 'Noto Sans SC', 'PingFang SC', sans-serif",
    num: "'Fira Code', 'DIN Alternate', monospace"
  },
  'creative-handcraft': {
    title: "'Poppins', 'Noto Sans SC', 'PingFang SC', sans-serif",
    body: "'Poppins', 'Noto Sans SC', 'PingFang SC', sans-serif",
    num: "'Poppins', 'DIN Alternate', sans-serif"
  },
  'harmony-enterprise': {
    title: "'HarmonyOS Sans SC', 'Noto Sans SC', 'PingFang SC', 'Microsoft YaHei', sans-serif",
    body: "'HarmonyOS Sans SC', 'Noto Sans SC', 'PingFang SC', 'Microsoft YaHei', sans-serif",
    num: "'HarmonyOS Sans SC', 'Inter', 'DIN Alternate', sans-serif"
  },
  'office-business': {
    title: "'Microsoft YaHei', 'Noto Sans SC', Arial, sans-serif",
    body: "'Microsoft YaHei', 'Noto Sans SC', Arial, sans-serif",
    num: "Arial, 'DIN Alternate', sans-serif"
  }
}

const ARCHETYPE_SHORT_ZH = {
  'horizon-glow': '地平线聚光',
  'editorial-split-stripe': '编辑分幅',
  'swiss-overlapping-rings': '瑞士重叠圆',
  'arch-bleed-band': '拱门出血',
  'oriental-scroll-seal': '卷轴印章',
  'hud-corner-monolith': '工程控制台',
  'academic-double-frame': '学术双框',
  'magazine-giant-type': '杂志巨字',
  'vertical-rl-scroll': '竖排目录',
  'hex-medallion-4col': '六边形徽章',
  'chamfer-hud-2x2': '切角HUD',
  'capsule-hairline-4col': '无框细线',
  'ring-dotted-rail': '圆环引线',
  'academic-grid-cards': '学术双栏',
  'slanted-parallelogram': '斜切色块',
  'editorial-offset-list': '阶梯偏移',
  'dual-line-vs': '双折线对比',
  'gantt-12': '12月甘特图',
  'unit-area': '象形面积图',
  'sine-timeline': '波浪时间轴',
  'ortho-tree': '正交分支树',
  'compass-2x2': '罗盘四象限',
  'arc-3v3': '弧线3v3对比',
  'time-spine': '中轴时间脊',
  'chamfer-bento': '三列切角头',
  'editorial-4col': '无框四栏',
  'stacked-table': '堆叠柱+表',
  'radial-core': '同心环辐射',
  'brutalist-poster': '粗野海报',
  'chalkboard-frame': '经典框式',
  'editorial-masthead': '报头画册',
  'speed-arc-hud': '仪表弧HUD',
  'brutalist-stacked-blocks': '粗野阶梯',
  'wavy-ribbon-4col': '波浪四列',
  'masthead-index-rows': '报刊索引',
  'chalkboard-dashed-grid': '虚线方格',
  'conversion-funnel': '转化漏斗',
  'pyramid-4tier': '四层金字塔',
  'donut-gauge-2x2': '环形仪表',
  'stepped-staircase': '五阶递增',
  'progress-ranking': '进度占比',
  'cycle-5node': '五步闭环'
}

function renderContentSlide(ctx, archetype, titleText, modNum, payload) {
  const surfaceFn = ALL_SURFACES[ctx.dna.surface] || ALL_SURFACES.flat
  const motifFn = MOTIF_RENDERERS[ctx.dna.motif]
  const headerFn = ALL_HEADERS[ctx.dna.header] || ALL_HEADERS['accent-bar']
  const contentFn = CONTENT_RENDERERS[archetype]
  if (!contentFn) {
    throw new Error(`Missing content renderer for archetype "${archetype}"`)
  }
  const surface = surfaceFn(ctx, 'content')
  const bgSvg = surface.bgSvg || ''
  const motifSvg = motifFn ? motifFn(ctx, 'content') : ''
  const headerHtml = headerFn(ctx, titleText, modNum)
  const bodyHtml = contentFn(ctx, payload, surface)
  return `<div class="slide-canvas" style="${surface.bgStyle}font-family:${ctx.fonts.body};">${bgSvg}${motifSvg}${headerHtml}${bodyHtml}</div>`
}

function buildPreviewHtml(base, dna) {
  const fonts = FONT_STACKS_BY_SCHEME[base.recommendedFontSchemeId] || FONT_STACKS_BY_SCHEME['modern-chinese']
  const safePrefix = base.style.replace(/[^a-z0-9]/gi, '').slice(0, 14)

  const s4Payload = getContentPayload(base.style, base.category, dna.slide4, base.copy.slide4Title)
  const s5Payload = getContentPayload(base.style, base.category, dna.slide5, base.copy.slide5Title)
  const s4Title = s4Payload.title || base.copy.slide4Title
  const s5Title = s5Payload.title || base.copy.slide5Title

  const mkCtx = (slideIdx) => ({
    styleKey: base.style,
    uid: `${safePrefix}s${slideIdx}`,
    isDark: Boolean(base.isDark),
    coverIsDark: Boolean(base.coverIsDark),
    colors: base.colors,
    fonts,
    dna,
    copy: {
      ...base.copy,
      slide4Title: s4Title,
      slide5Title: s5Title,
      slide4ModNum: '01',
      slide5ModNum: '02'
    }
  })

  const coverFn = ALL_COVERS[dna.cover]
  const tocFn = ALL_TOCS[dna.toc]
  const dividerFn = ALL_DIVIDERS[dna.divider]
  if (!coverFn || !tocFn || !dividerFn) {
    throw new Error(`Missing shell renderer for ${base.style}: ${JSON.stringify(dna)}`)
  }

  const slide1Inner = `<div class="slide-canvas" style="background:${escapeHtml(base.colors.coverBg1)};font-family:${escapeHtml(fonts.body)};">${coverFn(mkCtx(1))}</div>`
  const slide2Inner = `<div class="slide-canvas" style="background:${escapeHtml(base.colors.pageBg)};font-family:${escapeHtml(fonts.body)};">${tocFn(mkCtx(2))}</div>`
  const slide3Inner = `<div class="slide-canvas" style="background:${escapeHtml(base.colors.pageBg)};font-family:${escapeHtml(fonts.body)};">${dividerFn(mkCtx(3))}</div>`
  const slide4Inner = renderContentSlide(mkCtx(4), dna.slide4, s4Title, '01', s4Payload)
  const slide5Inner = renderContentSlide(mkCtx(5), dna.slide5, s5Title, '02', s5Payload)

  const boardBg = base.isDark ? '#070A14' : '#E7ECF2'
  const slotBorder = base.isDark ? 'rgba(255,255,255,0.12)' : 'rgba(15,23,42,0.08)'
  const slotShadow = base.isDark
    ? '0 8px 24px rgba(2,6,23,0.48)'
    : '0 8px 24px rgba(15,23,42,0.10)'
  const dnaBg = base.isDark ? '#111829' : '#FFFFFF'
  const dnaText = base.isDark ? '#F1F5F9' : '#0F172A'
  const dnaMuted = base.isDark ? '#94A3B8' : '#64748B'
  const dnaFootLine = base.isDark ? 'rgba(255,255,255,0.12)' : 'rgba(15,23,42,0.08)'

  const dnaTags = [
    ARCHETYPE_SHORT_ZH[dna.cover] || dna.cover,
    ARCHETYPE_SHORT_ZH[dna.toc] || dna.toc,
    ARCHETYPE_SHORT_ZH[dna.slide4] || dna.slide4,
    ARCHETYPE_SHORT_ZH[dna.slide5] || dna.slide5
  ].join(' · ')

  const c = base.colors

  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8" />
<title>${escapeHtml(base.name.zh)}</title>
<style>
*{box-sizing:border-box}
html,body{margin:0;padding:0;width:1600px;height:900px;overflow:hidden;background:${boardBg};-webkit-font-smoothing:antialiased}
.board{position:relative;width:1600px;height:900px;overflow:hidden;background:${boardBg}}
.slot{position:absolute;overflow:hidden;border-radius:12px;border:1px solid ${slotBorder};box-shadow:${slotShadow};background:${c.pageBg}}
.slot-1{left:14px;top:14px;width:1023px;height:575.5px;--s:0.639375}
.slot-2{left:1049px;top:14px;width:537px;height:302px;--s:0.335625}
.slot-3{left:1049px;top:328px;width:537px;height:302px;--s:0.335625}
.slot-4{left:14px;top:601.5px;width:505.5px;height:284.5px;--s:0.3159375}
.slot-5{left:531.5px;top:601.5px;width:505.5px;height:284.5px;--s:0.3159375}
.slide-canvas{position:relative;width:1600px;height:900px;overflow:hidden;transform-origin:top left;transform:scale(var(--s))}
.dna-card{position:absolute;left:1049px;top:642px;width:537px;height:244px;border-radius:12px;background:${dnaBg};border:1px solid ${slotBorder};box-shadow:${slotShadow};padding:20px 24px;display:flex;flex-direction:column;justify-content:space-between;font-family:${fonts.body};color:${dnaText}}
.dna-top{display:flex;align-items:center;justify-content:space-between;gap:12px}
.dna-title{font-size:20px;font-weight:800;line-height:1.25;letter-spacing:-0.01em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.dna-cat{flex-shrink:0;padding:4px 12px;border-radius:999px;background:${c.primarySoft};color:${c.primary};font-size:14px;font-weight:700}
.dna-swatches{display:grid;grid-template-columns:repeat(4,1fr);gap:12px}
.swatch{display:flex;flex-direction:column;gap:5px}
.swatch-chip{height:54px;border-radius:8px;border:1px solid ${slotBorder}}
.swatch-meta{display:flex;justify-content:space-between;font-size:12px;color:${dnaMuted};font-weight:600}
.dna-foot{display:flex;align-items:center;justify-content:space-between;gap:10px;padding-top:10px;border-top:1px solid ${dnaFootLine};font-size:13px;color:${dnaMuted};font-weight:600;white-space:nowrap;overflow:hidden}
.dna-foot span:first-child{overflow:hidden;text-overflow:ellipsis}
.board:has(.slot:target){background:transparent}
.board:has(.slot:target) .slot:not(:target),
.board:has(.slot:target) .dna-card{display:none}
.board:has(.slot:target) .slot:target{left:0;top:0;width:1600px;height:900px;border-radius:0;border:none;box-shadow:none;z-index:20}
.board:has(.slot:target) .slot:target .slide-canvas{transform:scale(1)}
</style>
</head>
<body>
<main class="board">
  <section id="slide-1" class="slot slot-1">${slide1Inner}</section>
  <section id="slide-2" class="slot slot-2">${slide2Inner}</section>
  <section id="slide-3" class="slot slot-3">${slide3Inner}</section>
  <section id="slide-4" class="slot slot-4">${slide4Inner}</section>
  <section id="slide-5" class="slot slot-5">${slide5Inner}</section>
  <aside class="dna-card">
    <div class="dna-top">
      <div class="dna-title">${escapeHtml(base.name.zh)}</div>
      <span class="dna-cat">${escapeHtml(base.category)}</span>
    </div>
    <div class="dna-swatches">
      <div class="swatch"><div class="swatch-chip" style="background:${escapeHtml(c.primary)}"></div><div class="swatch-meta"><span>主色</span><span>${escapeHtml(c.primary)}</span></div></div>
      <div class="swatch"><div class="swatch-chip" style="background:${escapeHtml(c.accent)}"></div><div class="swatch-meta"><span>强调</span><span>${escapeHtml(c.accent)}</span></div></div>
      <div class="swatch"><div class="swatch-chip" style="background:${escapeHtml(c.pageBg)}"></div><div class="swatch-meta"><span>内页底</span><span>${escapeHtml(c.pageBg)}</span></div></div>
      <div class="swatch"><div class="swatch-chip" style="background:${escapeHtml(c.coverBg1)}"></div><div class="swatch-meta"><span>封面底</span><span>${escapeHtml(c.coverBg1)}</span></div></div>
    </div>
    <div class="dna-foot">
      <span>${escapeHtml(dnaTags)}</span>
      <span>${escapeHtml(base._editionTag || 'v7.0 专属骨相')}</span>
    </div>
  </aside>
</main>
</body>
</html>
`
}

function assertCleanPreviewHtml(html, styleKey) {
  const bytes = Buffer.byteLength(html, 'utf8')
  if (bytes >= 1_000_000) throw new Error(`${styleKey}: preview.html exceeds 1MB (${bytes})`)
  if (/<script\b/i.test(html)) throw new Error(`${styleKey}: forbidden <script> tag`)
  if (/\bon[a-z]+\s*=/i.test(html)) throw new Error(`${styleKey}: forbidden inline event handler`)
  if (/<foreignObject\b/i.test(html)) throw new Error(`${styleKey}: forbidden <foreignObject>`)
  if (/clip-path\s*:/i.test(html)) throw new Error(`${styleKey}: forbidden CSS clip-path`)
  if (/(?:https?:|\/\/)/i.test(html.replace(/xmlns="http:\/\/www\.w3\.org\/2000\/svg"/g, ''))) {
    throw new Error(`${styleKey}: forbidden external URL`)
  }
  if (/\b(?:PART\s+ONE|PART\s+TWO|CONTENTS|COMPANY\s+PROFILE)\b/i.test(html)) {
    throw new Error(`${styleKey}: forbidden English eyebrow kicker`)
  }
  return bytes
}

function main() {
  const baseCatalog = JSON.parse(fs.readFileSync(path.join(__dirname, 'style-base-catalog.json'), 'utf8'))
  const dnaMap = JSON.parse(fs.readFileSync(path.join(__dirname, 'style-dna-map.json'), 'utf8'))
  const v8Path = path.join(__dirname, 'style-v8-catalog.json')
  const v8Catalog = fs.existsSync(v8Path) ? JSON.parse(fs.readFileSync(v8Path, 'utf8')) : {}

  const mergedCatalog = { ...baseCatalog }
  const mergedDna = { ...dnaMap }
  for (const [k, entry] of Object.entries(v8Catalog)) {
    mergedCatalog[k] = { ...entry, _editionTag: 'v8.0 全新骨相' }
    mergedDna[k] = entry.dna
  }

  const keys = Object.keys(mergedCatalog).sort()
  if (keys.length !== 56) throw new Error(`Expected 56 styles (40 v7 + 16 v8), found ${keys.length}`)

  let maxBytes = 0
  let totalBytes = 0
  for (const key of keys) {
    const base = mergedCatalog[key]
    const dna = mergedDna[key]
    if (!dna) throw new Error(`Missing DNA mapping for style "${key}"`)

    const styleDir = path.join(STYLES_ROOT, key)
    fs.mkdirSync(styleDir, { recursive: true })
    const styleJsonPath = path.join(styleDir, 'style.json')
    const skillPath = path.join(styleDir, 'SKILL.md')
    const previewPath = path.join(styleDir, 'preview.html')

    const existingJson = fs.existsSync(styleJsonPath)
      ? JSON.parse(fs.readFileSync(styleJsonPath, 'utf8'))
      : {
          style: base.style,
          name: base.name,
          description: base.description,
          category: base.category,
          aliases: base.aliases || [base.category],
          styleCase: base.styleCase || base.category,
          recommendedFontSchemeId: base.recommendedFontSchemeId || 'modern-chinese',
          source: 'builtin'
        }
    const updatedJson = {
      ...existingJson,
      name: base.name || existingJson.name,
      description: base.description || existingJson.description,
      category: base.category || existingJson.category,
      aliases: base.aliases || existingJson.aliases,
      styleCase: base.styleCase || existingJson.styleCase,
      recommendedFontSchemeId: base.recommendedFontSchemeId || existingJson.recommendedFontSchemeId,
      version: '8.0.0',
      source: 'builtin'
    }

    const previewHtml = buildPreviewHtml(base, dna)
    const bytes = assertCleanPreviewHtml(previewHtml, key)
    maxBytes = Math.max(maxBytes, bytes)
    totalBytes += bytes

    const skillMd = buildV7SkillMarkdown(base, dna)

    fs.writeFileSync(styleJsonPath, JSON.stringify(updatedJson, null, 2) + '\n', 'utf8')
    fs.writeFileSync(skillPath, skillMd.trim() + '\n', 'utf8')
    fs.writeFileSync(previewPath, previewHtml, 'utf8')
  }

  const manifestPath = path.join(STYLES_ROOT, 'manifest.json')
  fs.writeFileSync(
    manifestPath,
    JSON.stringify(
      {
        version: '8.0.0',
        time: new Date().toISOString(),
        author: 'amy-ppt-v8-astra-edition'
      },
      null,
      2
    ) + '\n',
    'utf8'
  )

  console.log(
    `SUCCESS: Upgraded all ${keys.length} styles to v8.0.0! avgPreview=${Math.round(totalBytes / keys.length / 1024)}KB maxPreview=${Math.round(maxBytes / 1024)}KB`
  )
}

main()

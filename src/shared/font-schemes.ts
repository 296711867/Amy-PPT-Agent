import type { FontRef, FontSelection } from './generation'

export interface FontScheme {
  id: string
  name: string
  description: string
  builtIn: boolean
  title: FontRef
  subtitle: FontRef
  body: FontRef
  /** Optional scene tags for display & grouping */
  tags?: string[]
  /** Open-source fallback scheme id when a system-font scheme is unavailable on the host OS */
  fallbackSchemeId?: string
  createdAt?: number
  updatedAt?: number
}

export interface AvailableFontScheme extends FontScheme {
  available: boolean
  missingFamilies: string[]
}

const normalizeText = (value: unknown): string => String(value ?? '').replace(/\s+/g, ' ').trim()

const normalizeFontRef = (value: unknown): FontRef | null => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const record = value as Record<string, unknown>
  const family = normalizeText(record.family)
  if (!family) return null
  const source: FontRef['source'] =
    record.source === 'uploaded' || record.source === 'system' ? record.source : 'google'
  return {
    source,
    family,
    id: typeof record.id === 'string' ? record.id.trim() || undefined : undefined
  }
}

export const normalizeUserFontScheme = (value: unknown): FontScheme | null => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const record = value as Record<string, unknown>
  const id = normalizeText(record.id)
  const name = normalizeText(record.name)
  const title = normalizeFontRef(record.title)
  const subtitle = normalizeFontRef(record.subtitle)
  const body = normalizeFontRef(record.body)
  if (!id || !name || !title || !subtitle || !body) return null
  return {
    id,
    name,
    description: normalizeText(record.description),
    builtIn: false,
    title,
    subtitle,
    body,
    createdAt: Number.isFinite(Number(record.createdAt)) ? Number(record.createdAt) : undefined,
    updatedAt: Number.isFinite(Number(record.updatedAt)) ? Number(record.updatedAt) : undefined
  }
}

const font = (source: FontRef['source'], family: string, id?: string): FontRef => ({
  source,
  family,
  id
})

/**
 * Curated open-source + local-system-aware presentation typography pairings.
 * - First 10 schemes rely exclusively on bundled SIL OFL / Apache 2.0 unicode-range sliced fonts
 *   in resources/google-fonts/, guaranteeing 100% offline availability across every OS.
 * - System-font schemes (HarmonyOS Sans SC / Microsoft YaHei) are referenced strictly by family name
 *   and never redistributed with Amy-PPT; each defines a clean open-source fallbackSchemeId.
 */
export const BUILT_IN_FONT_SCHEMES: FontScheme[] = [
  {
    id: 'modern-chinese',
    name: '思源现代黑',
    description: '思源黑体全层级通配，中性清晰、字重齐全，适合绝大多数商务汇报与工作总结。',
    builtIn: true,
    tags: ['思源黑体', '开源商用', '通用首选'],
    title: font('google', 'Noto Sans SC', 'google:noto-sans-sc'),
    subtitle: font('google', 'Noto Sans SC', 'google:noto-sans-sc'),
    body: font('google', 'Noto Sans SC', 'google:noto-sans-sc')
  },
  {
    id: 'editorial-publishing',
    name: '思源人文宋黑',
    description: '思源宋体大标题的典雅人文气质搭配思源黑体正文，适合政务、文化、品牌与高管汇报。',
    builtIn: true,
    tags: ['思源宋体', '思源黑体', '杂志编辑'],
    title: font('google', 'Noto Serif SC', 'google:noto-serif-sc'),
    subtitle: font('google', 'Noto Sans SC', 'google:noto-sans-sc'),
    body: font('google', 'Noto Sans SC', 'google:noto-sans-sc')
  },
  {
    id: 'brand-launch',
    name: '品牌发布',
    description: '站酷小薇复古几何标题搭配思源黑体正文，辨识度极高，适合发布会、品牌提案与营销展示。',
    builtIn: true,
    tags: ['站酷小薇', '思源黑体', '品牌发布'],
    title: font('google', 'ZCOOL XiaoWei', 'google:zcool-xiaowei'),
    subtitle: font('google', 'Noto Sans SC', 'google:noto-sans-sc'),
    body: font('google', 'Noto Sans SC', 'google:noto-sans-sc')
  },
  {
    id: 'international-tech',
    name: '国际科技',
    description: 'Space Grotesk 科技几何标题、Inter 清晰小标题与思源黑体中文正文，适合科技、AI 与产品发布。',
    builtIn: true,
    tags: ['Space Grotesk', 'Inter', '思源黑体'],
    title: font('google', 'Space Grotesk', 'google:space-grotesk'),
    subtitle: font('google', 'Inter', 'google:inter'),
    body: font('google', 'Noto Sans SC', 'google:noto-sans-sc')
  },
  {
    id: 'finance-premium',
    name: '金融雅正衬线',
    description: 'Playfair Display 经典高对比衬线配思源宋体与思源黑体，克制稳重，适合金融资管、咨询与年报。',
    builtIn: true,
    tags: ['Playfair Display', '思源宋体', '咨询金融'],
    title: font('google', 'Playfair Display', 'google:playfair-display'),
    subtitle: font('google', 'Noto Serif SC', 'google:noto-serif-sc'),
    body: font('google', 'Noto Sans SC', 'google:noto-sans-sc')
  },
  {
    id: 'scholar-serif',
    name: '学术论文书卷',
    description: '思源宋体与 Merriweather 学术衬线组合，兼顾中英文公式/引文阅读舒适度，适合答辩与科研汇报。',
    builtIn: true,
    tags: ['思源宋体', 'Merriweather', '学术答辩'],
    title: font('google', 'Noto Serif SC', 'google:noto-serif-sc'),
    subtitle: font('google', 'Merriweather', 'google:merriweather'),
    body: font('google', 'Noto Sans SC', 'google:noto-sans-sc')
  },
  {
    id: 'ink-heritage',
    name: '国风书画展陈',
    description: '马善政毛笔楷书领衔、站酷小薇衔接与思源宋体正文，极具东方韵味，适合文旅、文博与国潮展陈。',
    builtIn: true,
    tags: ['马善政', '站酷小薇', '思源宋体'],
    title: font('google', 'Ma Shan Zheng', 'google:ma-shan-zheng'),
    subtitle: font('google', 'ZCOOL XiaoWei', 'google:zcool-xiaowei'),
    body: font('google', 'Noto Serif SC', 'google:noto-serif-sc')
  },
  {
    id: 'poster-impact',
    name: '海报冲击张力',
    description: 'Bebas Neue 高窄冲击力标题搭配 Montserrat 与思源黑体，适合活动大促、视觉海报与盛典舞台。',
    builtIn: true,
    tags: ['Bebas Neue', 'Montserrat', '营销活动'],
    title: font('google', 'Bebas Neue', 'google:bebas-neue'),
    subtitle: font('google', 'Montserrat', 'google:montserrat'),
    body: font('google', 'Noto Sans SC', 'google:noto-sans-sc')
  },
  {
    id: 'code-mono',
    name: '极客工程等宽',
    description: 'Fira Code 等宽数字与技术标题配 Inter 和思源黑体，精准干练，适合架构评审、研发与工业数智。',
    builtIn: true,
    tags: ['Fira Code', 'Inter', '架构研发'],
    title: font('google', 'Fira Code', 'google:fira-code'),
    subtitle: font('google', 'Inter', 'google:inter'),
    body: font('google', 'Noto Sans SC', 'google:noto-sans-sc')
  },
  {
    id: 'creative-handcraft',
    name: '温暖手账创意',
    description: 'Caveat 手写标题搭配圆润几何 Poppins 与思源黑体，轻松亲和，适合手绘笔记与趣味互动课件。',
    builtIn: true,
    tags: ['Caveat', 'Poppins', '教育创意'],
    title: font('google', 'Caveat', 'google:caveat'),
    subtitle: font('google', 'Poppins', 'google:poppins'),
    body: font('google', 'Noto Sans SC', 'google:noto-sans-sc')
  },
  {
    id: 'harmony-enterprise',
    name: '鸿蒙政企极简',
    description: '华为免费商用 HarmonyOS Sans SC 全层级无衬线，中宫舒适、屏幕显示锐利（需本机已安装鸿蒙黑体）。',
    builtIn: true,
    tags: ['鸿蒙黑体', '本机免费商用', '政企科技'],
    fallbackSchemeId: 'modern-chinese',
    title: font('system', 'HarmonyOS Sans SC', 'system:harmonyos-sans-sc'),
    subtitle: font('system', 'HarmonyOS Sans SC', 'system:harmonyos-sans-sc'),
    body: font('system', 'HarmonyOS Sans SC', 'system:harmonyos-sans-sc')
  },
  {
    id: 'office-business',
    name: 'Office 商务',
    description: '微软雅黑与 Arial 的稳健组合，适合 Windows 内部汇报与零迁移成本的传统 Office 演示。',
    builtIn: true,
    tags: ['微软雅黑', 'Arial', 'Office 兼容'],
    fallbackSchemeId: 'modern-chinese',
    title: font('system', 'Microsoft YaHei', 'system:microsoft-yahei'),
    subtitle: font('system', 'Microsoft YaHei', 'system:microsoft-yahei'),
    body: font('system', 'Arial', 'system:arial')
  }
]

/**
 * Single source of truth mapping all 56 bundled designer styles to their optimal default font scheme.
 * Every target scheme ID is guaranteed to exist in BUILT_IN_FONT_SCHEMES.
 */
export const STYLE_RECOMMENDED_FONT_SCHEMES: Record<string, string> = {
  // 个人简历 (1)
  'resume-wireframe-mono': 'code-mono',

  // 商业计划 (2)
  'bp-venture-obsidian': 'poster-impact',
  'bp-warm-espresso': 'editorial-publishing',

  // 学术/科研 (5)
  'academic-blue-white': 'scholar-serif',
  'academic-sage-paper': 'scholar-serif',
  'edu-chalkboard-classic': 'creative-handcraft',
  'edu-fresh-mint': 'modern-chinese',
  'edu-warm-clay': 'creative-handcraft',

  // 商务汇报 (12)
  'aesop-editorial-craft': 'editorial-publishing',
  'arch-sandstone-portfolio': 'editorial-publishing',
  'business-blue-glass': 'international-tech',
  'business-blue-gradient': 'modern-chinese',
  'business-burgundy-gold': 'finance-premium',
  'business-navy-gold': 'editorial-publishing',
  'business-orange-white': 'brand-launch',
  'corporate-clean': 'modern-chinese',
  'hr-talent-coral': 'modern-chinese',
  'legal-bronze-charcoal': 'finance-premium',
  'minimal-white': 'modern-chinese',
  'muji-natural-daily': 'editorial-publishing',

  // 创意视觉 (7)
  'creative-acid-cyber': 'code-mono',
  'creative-brutalist-yellow': 'poster-impact',
  'creative-gala-gold': 'poster-impact',
  'creative-handdrawn-note': 'creative-handcraft',
  'creative-memphis-pop': 'brand-launch',
  'creative-swiss-red': 'poster-impact',
  'editorial-tangerine-mag': 'international-tech',

  // 文化/文旅 (4)
  'culture-celadon-mist': 'editorial-publishing',
  'culture-dunhuang-mineral': 'ink-heritage',
  'culture-solar-autumn': 'ink-heritage',
  'retro-newspaper-navy': 'scholar-serif',

  // 能源/制造 (5)
  'auto-ev-cyan': 'international-tech',
  'energy-nordic-clean': 'international-tech',
  'esg-botanical-green': 'modern-chinese',
  'industrial-deep-blue': 'code-mono',
  'industrial-schneider-green': 'international-tech',

  // 金融/银行 (2)
  'finance-mint-guide': 'finance-premium',
  'finance-navy-champagne': 'finance-premium',

  // 政务/国央企 (4)
  'gov-blue-gold': 'editorial-publishing',
  'gov-cloud-data': 'modern-chinese',
  'gov-emerald-rural': 'editorial-publishing',
  'gov-red-gold': 'editorial-publishing',

  // 科技/数字化 (6)
  'huawei-crimson-enterprise': 'harmony-enterprise',
  'tech-apple-clean': 'international-tech',
  'tech-deep-blue-glow': 'international-tech',
  'tech-indigo-nebula': 'international-tech',
  'tech-obsidian-gold': 'brand-launch',
  'tech-siemens-precision': 'code-mono',

  // 营销活动 (3)
  'lifestyle-cafe-latte': 'brand-launch',
  'marketing-emerald-peach': 'brand-launch',
  'marketing-red-white': 'poster-impact',

  // 无图咨询 (2)
  'mckinsey-consulting-noimg': 'finance-premium',
  'stategrid-particle-noimg': 'code-mono',

  // 医疗/医药 (3)
  'medical-bright-blue': 'modern-chinese',
  'medical-purple-gold': 'editorial-publishing',
  'medical-teal-care': 'modern-chinese'
}

export const getBuiltInFontSchemeById = (id: string | null | undefined): FontScheme | undefined => {
  const normalized = normalizeText(id)
  if (!normalized) return undefined
  return BUILT_IN_FONT_SCHEMES.find((scheme) => scheme.id === normalized)
}

export const hasRecommendedFontSchemeForStyle = (styleKey: string | null | undefined): boolean => {
  const key = normalizeText(styleKey).toLowerCase()
  return Boolean(key && STYLE_RECOMMENDED_FONT_SCHEMES[key])
}

export const getRecommendedFontSchemeIdForStyle = (
  styleKey: string | null | undefined,
  explicitSchemeId?: string | null
): string => {
  const explicit = normalizeText(explicitSchemeId)
  if (explicit && getBuiltInFontSchemeById(explicit)) return explicit
  const key = normalizeText(styleKey).toLowerCase()
  if (key && STYLE_RECOMMENDED_FONT_SCHEMES[key]) {
    return STYLE_RECOMMENDED_FONT_SCHEMES[key]
  }
  return 'modern-chinese'
}

/**
 * Deterministically resolve a style's recommended font scheme against the currently available
 * font families on this host. Follows the hierarchy:
 *   recommended scheme (if available) -> scheme.fallbackSchemeId (if available) -> modern-chinese.
 */
export const resolveEffectiveFontSchemeForStyle = (args: {
  styleKey?: string | null
  explicitSchemeId?: string | null
  availableFamilies: ReadonlySet<string>
  customSchemes?: FontScheme[]
}): FontScheme => {
  const allSchemes = [...BUILT_IN_FONT_SCHEMES, ...(args.customSchemes || [])]
  const findById = (id: string | undefined): FontScheme | undefined =>
    id ? allSchemes.find((s) => s.id === id) : undefined
  const isAvailable = (scheme: FontScheme): boolean =>
    collectFontSchemeFamilies(scheme).every((family) => args.availableFamilies.has(family))

  const explicit = normalizeText(args.explicitSchemeId)
  const targetId =
    (explicit && findById(explicit)?.id) ||
    getRecommendedFontSchemeIdForStyle(args.styleKey, undefined)

  const primary = findById(targetId)
  if (primary && isAvailable(primary)) return primary

  if (primary?.fallbackSchemeId) {
    const fallback = findById(primary.fallbackSchemeId)
    if (fallback && isAvailable(fallback)) return fallback
  }

  return (
    findById('modern-chinese') ||
    BUILT_IN_FONT_SCHEMES[0]
  )
}

export const fontSchemeToSelection = (scheme: FontScheme): FontSelection => ({
  mode: 'pair',
  presetId: scheme.id,
  title: scheme.title,
  subtitle: scheme.subtitle,
  body: scheme.body
})

export const collectFontSchemeFamilies = (scheme: FontScheme): string[] =>
  Array.from(new Set([scheme.title.family, scheme.subtitle.family, scheme.body.family]))

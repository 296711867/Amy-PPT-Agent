import { useEffect, useMemo, useState } from 'react'
import {
  Ban,
  BookOpenText,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  Eye,
  Frame,
  LayoutTemplate,
  RotateCcw,
  Save,
  Shapes,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Type,
  XCircle
} from 'lucide-react'
import {
  ANTI_HABIT_CATALOG,
  DEFAULT_ANTI_HABIT_RULES,
  DEFAULT_LAYOUT_RULES,
  PPT_PATTERN_GROUPS,
  compileUnifiedRules,
  countActiveAntiHabitBans,
  normalizeUnifiedRules,
  type AntiHabitKey,
  type ContentModuleStyle,
  type LayoutDensity,
  type LayoutRulePreset,
  type LayoutRulesProfile,
  type NarrativeMode,
  type PptCompositionMode,
  type PptPatternId,
  type ReadingMode,
  type SlideSubtitleMode,
  type SummaryLineMode
} from '@shared/layout-rules'
import { useLang } from '@renderer/i18n'
import { useSettingsStore, useToastStore } from '@renderer/store'
import { cn } from '@renderer/lib/utils'
import { Button } from '../ui/Button'
import { Checkbox } from '../ui/Checkbox'
import { Input, Textarea } from '../ui/Input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/Select'

type SelectOption<T extends string> = {
  value: T
  label: string
}

const PATTERN_COPY: Record<
  PptPatternId,
  { zh: [name: string, description: string]; en: [name: string, description: string] }
> = {
  'hero-title-center': {
    zh: ['居中主标题', '封面、章节页或一句核心主张'],
    en: ['Centered hero title', 'Cover, section opener, or one central claim']
  },
  'hero-title-asymmetric': {
    zh: ['非对称主标题', '标题与短说明形成主次分区'],
    en: ['Asymmetric hero title', 'Unequal title and context zones']
  },
  'hero-big-number': {
    zh: ['封面大数字', '用一个数字或年份建立第一焦点'],
    en: ['Hero number', 'One metric or year as the first focal point']
  },
  'section-divider': {
    zh: ['章节过渡', '低密度章节名称与范围提示'],
    en: ['Section divider', 'Low-density chapter transition']
  },
  'hero-quote': {
    zh: ['引语主视觉', '一句原话、判断或品牌主张'],
    en: ['Hero quote', 'One quote, assertion, or brand statement']
  },
  'summary-takeaways': {
    zh: ['结论与要点', '一条结论带 2–4 个支撑要点'],
    en: ['Summary takeaways', 'One conclusion with 2–4 supports']
  },
  'executive-brief': {
    zh: ['高管摘要', '结论、关键数据与行动三层结构'],
    en: ['Executive brief', 'Conclusion, evidence, and action bands']
  },
  'conclusion-with-proof': {
    zh: ['结论与证据', '强结论配一组精简证明材料'],
    en: ['Conclusion with proof', 'Strong conclusion with concise proof']
  },
  'kpi-hero': {
    zh: ['核心 KPI', '一个指标主导，少量基准辅助'],
    en: ['KPI hero', 'One dominant KPI with compact context']
  },
  'metric-band': {
    zh: ['指标带', '3–6 个同权重指标横向展开'],
    en: ['Metric band', '3–6 equal-weight metrics in one band']
  },
  'trend-exhibit': {
    zh: ['趋势展板', '主图表占据视觉中心，旁带洞察'],
    en: ['Trend exhibit', 'Dominant chart with compact insight support']
  },
  'chart-annotated': {
    zh: ['标注图表', '用 1–3 条标注解释图表关键点'],
    en: ['Annotated chart', 'Chart explained by 1–3 callouts']
  },
  'big-number-evidence': {
    zh: ['大数字证据', '一个核心数字带依据、变化或意义'],
    en: ['Big number evidence', 'Hero metric with basis, delta, or meaning']
  },
  'compare-two-zone': {
    zh: ['双区对比', '前后、A/B 或两种状态公平比较'],
    en: ['Two-zone comparison', 'Before/after, A/B, or two states']
  },
  'compare-options': {
    zh: ['多方案比较', '3–4 个方案按相同维度比较'],
    en: ['Option comparison', 'Compare 3–4 options on shared dimensions']
  },
  'decision-matrix': {
    zh: ['决策矩阵', '选项与评价标准形成矩阵'],
    en: ['Decision matrix', 'Options evaluated against shared criteria']
  },
  'comparison-axis': {
    zh: ['对比轴', '沿一条尺度展示差异与位置'],
    en: ['Comparison axis', 'Differences positioned along one scale']
  },
  'concept-center-satellites': {
    zh: ['中心与卫星', '一个核心概念连接 3–6 个侧面'],
    en: ['Center and satellites', 'One concept with 3–6 facets']
  },
  'framework-2x2': {
    zh: ['2×2 框架', '双轴四象限定位问题或策略'],
    en: ['2x2 framework', 'Two axes and four quadrants']
  },
  'framework-pyramid': {
    zh: ['层级金字塔', '3–5 层递进、依赖或优先级'],
    en: ['Framework pyramid', '3–5 levels of hierarchy or priority']
  },
  'central-radiation': {
    zh: ['中心辐射', '中心主题向外展开多个关系节点'],
    en: ['Central radiation', 'A central idea radiating to related nodes']
  },
  'process-linear': {
    zh: ['线性流程', '3–6 个有明确先后关系的步骤'],
    en: ['Linear process', '3–6 clearly ordered steps']
  },
  'process-loop': {
    zh: ['循环流程', '持续改进、生命周期等闭环关系'],
    en: ['Process loop', 'Recurring cycle or continuous improvement']
  },
  'staircase-strips': {
    zh: ['阶梯信息条', '3–5 个横向扁平模块逐级错位'],
    en: ['Staircase strips', '3–5 flat strips with progressive offsets']
  },
  'diagonal-progression': {
    zh: ['斜向递进', '用斜向阅读动线表达演进或升级'],
    en: ['Diagonal progression', 'Evolution or growth on a diagonal path']
  },
  'timeline-strip': {
    zh: ['时间轴', '阶段、里程碑或路线图'],
    en: ['Timeline strip', 'Phases, milestones, or roadmap']
  },
  'asset-image-hero': {
    zh: ['图片主视觉', '已有图片或截图承担主要论证'],
    en: ['Image hero', 'Existing image or screenshot as the argument']
  },
  'asset-text-visual-split': {
    zh: ['图文分区', '图片与叙事文字同等重要'],
    en: ['Text-visual split', 'Image and narrative carry equal weight']
  },
  'image-led-story': {
    zh: ['图片叙事', '图片先建立情境，文字只做解释'],
    en: ['Image-led story', 'Image establishes context before the copy']
  }
}

const GROUP_COPY = {
  message: { zh: '封面、主张与结论', en: 'Message and conclusion' },
  evidence: { zh: '数据、证据与比较', en: 'Evidence and comparison' },
  structure: { zh: '概念、流程与演进', en: 'Concepts and progression' },
  visual: { zh: '图片叙事', en: 'Visual storytelling' }
} as const

const PRESET_CARDS: ReadonlyArray<{
  id: LayoutRulePreset
  zhTitle: string
  enTitle: string
  zhDesc: string
  enDesc: string
  patch?: Partial<LayoutRulesProfile>
}> = [
  {
    id: 'professional',
    zhTitle: '专业商务（推荐）',
    enTitle: 'Professional (Recommended)',
    zhDesc: '干净留白、结论式主标题、7 项陋习全清零',
    enDesc: 'Clean whitespace, assertion titles, all 7 bad-habit bans on',
    patch: {
      preset: 'professional',
      density: 'balanced',
      compositionMode: 'native-ppt',
      contentModuleStyle: 'adaptive',
      maxContentBlocks: 3
    }
  },
  {
    id: 'consulting',
    zhTitle: '咨询汇报',
    enTitle: 'Consulting Deck',
    zhDesc: '强数据与结构论证，严禁花哨标签和页脚杂讯',
    enDesc: 'Evidence-driven structure with zero footer or label clutter',
    patch: {
      preset: 'consulting',
      density: 'compact',
      compositionMode: 'native-ppt',
      contentModuleStyle: 'light-panels',
      maxContentBlocks: 4
    }
  },
  {
    id: 'keynote',
    zhTitle: '极简发布会',
    enTitle: 'Keynote Minimal',
    zhDesc: '超大呼吸留白、一页一核心视觉焦点',
    enDesc: 'Ultra-clean focal stage with generous breathing room',
    patch: {
      preset: 'keynote',
      density: 'spacious',
      compositionMode: 'native-ppt',
      contentModuleStyle: 'flat',
      maxContentBlocks: 2,
      heroMinPercent: 52
    }
  },
  {
    id: 'teaching',
    zhTitle: '教学与科普',
    enTitle: 'Teaching & Course',
    zhDesc: '大字号高可读、步骤清晰、适合大屏投影',
    enDesc: 'Large projection-ready typography and clear progression',
    patch: {
      preset: 'teaching',
      density: 'balanced',
      compositionMode: 'native-ppt',
      contentModuleStyle: 'adaptive',
      bodySize: 24,
      maxContentBlocks: 3
    }
  }
]

const APPLIED_FLOWS = {
  zh: ['一键生成', '大纲规划', '设计契约', '单页编辑', '整套改稿', 'AI 美化', '风格切换', 'AI 策划对话'],
  en: [
    'Deck Generation',
    'Outline Planning',
    'Design Contract',
    'Page Edit',
    'Deck Edit',
    'AI Beautify',
    'Style Switch',
    'Thinking Chat'
  ]
} as const

export interface UnifiedRulesEditorProps {
  embedded?: boolean
}

export function UnifiedRulesEditor({ embedded = false }: UnifiedRulesEditorProps): React.JSX.Element {
  const { lang, t } = useLang()
  const { settings, fetchSettings, saveSettings, setVerificationMessage } = useSettingsStore()
  const { success, error, info } = useToastStore()
  const [draft, setDraft] = useState<LayoutRulesProfile>(() =>
    normalizeUnifiedRules(useSettingsStore.getState().settings?.layoutRules)
  )
  const [saving, setSaving] = useState(false)
  const [showPatterns, setShowPatterns] = useState(false)
  const [showCompiledPreview, setShowCompiledPreview] = useState(false)
  const [copiedPrompt, setCopiedPrompt] = useState(false)

  useEffect(() => {
    if (!settings) {
      void fetchSettings()
    }
  }, [fetchSettings, settings])

  useEffect(() => {
    if (settings?.layoutRules) {
      setDraft(normalizeUnifiedRules(settings.layoutRules))
    }
  }, [settings?.layoutRules])

  const savedNormalized = useMemo(
    () => normalizeUnifiedRules(settings?.layoutRules),
    [settings?.layoutRules]
  )
  const isDirty = useMemo(
    () => JSON.stringify(draft) !== JSON.stringify(savedNormalized),
    [draft, savedNormalized]
  )

  const compiled = useMemo(
    () => compileUnifiedRules(draft, { width: 1600, height: 900 }),
    [draft]
  )
  const activeBanCount = useMemo(() => countActiveAntiHabitBans(draft.antiHabits), [draft.antiHabits])
  const totalHardBans = useMemo(
    () => ANTI_HABIT_CATALOG.filter((item) => !item.isExceptionToggle).length,
    []
  )

  const updateDraft = (patch: Partial<LayoutRulesProfile>): void => {
    setDraft((current) => normalizeUnifiedRules({ ...current, ...patch }))
    setVerificationMessage(null)
  }

  const updateAntiHabit = (key: AntiHabitKey, checked: boolean): void => {
    setDraft((current) => {
      const nextAntiHabits = { ...current.antiHabits, [key]: checked }
      // Keep legacy subtitleMode and summaryLineMode synchronized with the unified anti-habit switches
      const nextPatch: Partial<LayoutRulesProfile> = {
        antiHabits: nextAntiHabits
      }
      if (key === 'forbidTitleSubtext' || key === 'allowCoverSubtitle') {
        if (nextAntiHabits.forbidTitleSubtext) {
          nextPatch.subtitleMode = nextAntiHabits.allowCoverSubtitle ? 'content-off' : 'off'
        } else {
          nextPatch.subtitleMode = 'on'
        }
      }
      if (key === 'forbidBottomTakeawayBar' && checked) {
        nextPatch.summaryLineMode = 'off'
      }
      return normalizeUnifiedRules({ ...current, ...nextPatch })
    })
    setVerificationMessage(null)
  }

  const handleEnableAllBans = (): void => {
    updateDraft({
      enabled: true,
      antiHabits: { ...DEFAULT_ANTI_HABIT_RULES },
      summaryLineMode: 'off',
      subtitleMode: 'off'
    })
    info(
      lang === 'en'
        ? 'All 7 PPT bad-habit bans enabled. Click Save to apply globally.'
        : '已一键开启全部 7 项 PPT 陋习清零规则，点击保存后全局生效。'
    )
  }

  const handleSave = async (): Promise<void> => {
    setSaving(true)
    setVerificationMessage(null)
    try {
      await saveSettings({ layoutRules: normalizeUnifiedRules(draft) })
      const saveError = useSettingsStore.getState().verificationMessage
      if (saveError) {
        error(t('settings.layoutSaveFailed'), { description: saveError })
        return
      }
      success(
        lang === 'en' ? 'Unified PPT rules saved' : '全局统一 PPT 规则已保存',
        {
          description:
            lang === 'en'
              ? 'Applied across generation, planning, editing, beautify, style switch, and thinking chat.'
              : '已同步生效于生成、规划、编辑、美化、切换风格与 AI 策划全链路。'
        }
      )
    } finally {
      setSaving(false)
    }
  }

  const handleRestoreDefaults = (): void => {
    setDraft({
      ...DEFAULT_LAYOUT_RULES,
      antiHabits: { ...DEFAULT_ANTI_HABIT_RULES },
      enabledPatterns: [...DEFAULT_LAYOUT_RULES.enabledPatterns]
    })
    setVerificationMessage(null)
    info(t('settings.layoutDefaultsRestored'))
  }

  const handleCopyCompiledPrompt = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(compiled.prompt)
      setCopiedPrompt(true)
      window.setTimeout(() => setCopiedPrompt(false), 1800)
    } catch {
      error(lang === 'en' ? 'Copy failed' : '复制失败')
    }
  }

  const densityOptions: Array<SelectOption<LayoutDensity>> = [
    { value: 'spacious', label: t('settings.layoutDensitySpacious') },
    { value: 'balanced', label: t('settings.layoutDensityBalanced') },
    { value: 'compact', label: t('settings.layoutDensityCompact') }
  ]
  const compositionOptions: Array<SelectOption<PptCompositionMode>> = [
    { value: 'native-ppt', label: t('settings.layoutCompositionNative') },
    { value: 'balanced', label: t('settings.layoutCompositionBalanced') },
    { value: 'freeform', label: t('settings.layoutCompositionFreeform') }
  ]
  const moduleStyleOptions: Array<SelectOption<ContentModuleStyle>> = [
    { value: 'flat', label: t('settings.layoutModuleFlat') },
    { value: 'light-panels', label: t('settings.layoutModulePanels') },
    { value: 'adaptive', label: t('settings.layoutModuleAdaptive') }
  ]
  const summaryOptions: Array<SelectOption<SummaryLineMode>> = [
    { value: 'off', label: t('settings.layoutSummaryOff') },
    { value: 'contextual', label: t('settings.layoutSummaryContextual') },
    { value: 'always', label: t('settings.layoutSummaryAlways') }
  ]
  const subtitleOptions: Array<SelectOption<SlideSubtitleMode>> = [
    { value: 'off', label: t('settings.layoutSubtitleOff') },
    { value: 'content-off', label: t('settings.layoutSubtitleContentOff') },
    { value: 'on', label: t('settings.layoutSubtitleOn') }
  ]
  const narrativeModeOptions: Array<SelectOption<NarrativeMode>> = [
    { value: 'auto', label: lang === 'en' ? 'Auto-match (Default)' : '智能匹配（默认）' },
    {
      value: 'pyramid',
      label: lang === 'en' ? 'Pyramid (Conclusion-first)' : '金字塔论证（结论先行）'
    },
    {
      value: 'narrative',
      label: lang === 'en' ? 'Narrative Arc (Storytelling)' : '叙事弧线（冲突与转折）'
    },
    {
      value: 'instructional',
      label: lang === 'en' ? 'Instructional (Step-by-step)' : '教学拆解（由浅入深）'
    },
    {
      value: 'showcase',
      label: lang === 'en' ? 'Showcase (Keynote Launch)' : '展演发布（视觉主导）'
    },
    {
      value: 'briefing',
      label: lang === 'en' ? 'Executive Briefing (Decision)' : '精炼简报（高密决策）'
    }
  ]
  const readingModeOptions: Array<SelectOption<ReadingMode>> = [
    { value: 'balanced', label: lang === 'en' ? 'Balanced (Default)' : '平衡通用（演读皆宜）' },
    {
      value: 'presentation',
      label: lang === 'en' ? 'Presentation (Minimal text)' : '演讲投影（少字大焦点）'
    },
    {
      value: 'text',
      label: lang === 'en' ? 'Self-reading (Standalone)' : '独立阅读（自包含传阅）'
    }
  ]

  type NumberKey = keyof Pick<
    LayoutRulesProfile,
    | 'safeAreaHorizontalPercent'
    | 'safeAreaVerticalPercent'
    | 'deckTitleSize'
    | 'slideTitleSize'
    | 'slideSubtitleSize'
    | 'moduleTitleSize'
    | 'bodySize'
    | 'emphasisSize'
    | 'auxiliarySize'
    | 'maxContentBlocks'
    | 'heroMinPercent'
    | 'cardGap'
    | 'cardPadding'
    | 'titleContentGap'
    | 'sectionGap'
    | 'staircaseOffset'
    | 'iconBoxSize'
    | 'moduleTitleBodyGap'
  >

  const renderSelect = <T extends string>(
    label: string,
    value: T,
    options: Array<SelectOption<T>>,
    onChange: (value: T) => void
  ): React.JSX.Element => (
    <div className="min-w-0">
      <label className="mb-1.5 block text-xs font-medium text-muted-foreground">{label}</label>
      <Select value={value} onValueChange={(next) => onChange(next as T)} disabled={!draft.enabled}>
        <SelectTrigger className="h-10 rounded-xl bg-[var(--ui-surface-elevated)]">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {options.map((option) => (
            <SelectItem key={option.value} value={option.value}>
              {option.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  )

  const renderNumberInput = (
    label: string,
    key: NumberKey,
    min: number,
    max: number,
    suffix: string,
    disabledOverride?: boolean
  ): React.JSX.Element => (
    <div className="min-w-0">
      <label className="mb-1.5 block text-xs font-medium text-muted-foreground">{label}</label>
      <div className="relative">
        <Input
          type="number"
          min={min}
          max={max}
          value={draft[key]}
          disabled={!draft.enabled || disabledOverride}
          onChange={(event) => updateDraft({ [key]: Number(event.target.value) })}
          className="h-10 rounded-xl bg-[var(--ui-surface-elevated)] pr-12"
        />
        <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">
          {suffix}
        </span>
      </div>
    </div>
  )

  const togglePattern = (patternId: PptPatternId, checked: boolean): void => {
    const next = checked
      ? [...draft.enabledPatterns, patternId]
      : draft.enabledPatterns.filter((item) => item !== patternId)
    updateDraft({ enabledPatterns: next })
  }

  return (
    <div className="w-full min-w-0 space-y-6">
      {/* Unified SSOT Status & Action Bar */}
      <div
        className={cn(
          'rounded-2xl border border-border/80 bg-[var(--ui-surface-elevated)]/95 p-5 shadow-[0_1px_2px_rgb(var(--ui-shadow-color)/0.04),0_8px_24px_-8px_rgb(var(--ui-shadow-color)/0.08)] backdrop-blur-md',
          !embedded && 'sticky top-3 z-20',
          embedded && 'p-4'
        )}
      >
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-border/75 bg-[var(--ui-surface-muted)]/75 px-3 py-1 text-xs font-semibold text-foreground">
                <ShieldCheck className="h-3.5 w-3.5 text-primary" />
                {lang === 'en'
                  ? `Unified Rules v4 · ${activeBanCount}/${totalHardBans} Clean`
                  : `全局唯一规则源 v4 · ${activeBanCount}/${totalHardBans} 项陋习清零生效中`}
              </span>
              {isDirty && (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-warning/30 bg-warning/10 px-2.5 py-0.5 text-xs font-medium text-warning">
                  <span className="h-1.5 w-1.5 rounded-full bg-warning" />
                  {lang === 'en' ? 'Unsaved changes' : '有未保存修改'}
                </span>
              )}
              <label className="ml-0.5 inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-foreground">
                <Checkbox
                  checked={draft.enabled}
                  onCheckedChange={(checked) => updateDraft({ enabled: checked === true })}
                />
                {lang === 'en' ? 'Enable Unified Rules Globally' : '启用全局统一规则'}
              </label>
            </div>
            <p className="text-xs leading-relaxed text-muted-foreground">
              {lang === 'en'
                ? 'Configured in ONE place and automatically enforced across every workflow and all curated design styles:'
                : '在此处一次性设置，系统会自动注入并强制约束全部精选设计风格与以下所有创作流程（同时开启静态 DOM 硬拦截与渲染字号核验）：'}
            </p>
            <div className="flex flex-wrap gap-1.5 pt-0.5">
              {APPLIED_FLOWS[lang].map((flow) => (
                <span
                  key={flow}
                  className="rounded-full border border-border/60 bg-background/70 px-2.5 py-0.5 text-[11px] font-medium text-muted-foreground"
                >
                  {flow}
                </span>
              ))}
            </div>
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-2">
            {activeBanCount < totalHardBans && (
              <Button variant="outline" size="sm" onClick={handleEnableAllBans} className="rounded-full">
                <Sparkles className="mr-1.5 h-3.5 w-3.5 text-primary" />
                {lang === 'en' ? 'Enable All Bans' : '一键全开陋习清零'}
              </Button>
            )}
            <Button
              variant="outline"
              size="sm"
              onClick={handleRestoreDefaults}
              disabled={saving}
              className="rounded-full"
            >
              <RotateCcw className="mr-1.5 h-3.5 w-3.5" />
              {t('settings.layoutRestoreDefaults')}
            </Button>
            <Button
              size="sm"
              onClick={() => void handleSave()}
              disabled={saving}
              className={cn(
                'rounded-full px-5',
                isDirty && 'ring-2 ring-primary/25 ring-offset-2 ring-offset-[var(--ui-surface-elevated)]'
              )}
            >
              <Save className="mr-1.5 h-3.5 w-3.5" />
              {saving ? t('common.saving') : lang === 'en' ? 'Save Unified Rules' : '保存统一规则'}
            </Button>
          </div>
        </div>
      </div>

      {/* Section 1: PPT Bad-Habit Zero-Tolerance Hard Gates */}
      <section className="rounded-2xl border border-border/80 bg-[var(--ui-surface-elevated)] p-6 shadow-[0_1px_2px_rgb(var(--ui-shadow-color)/0.04),0_8px_24px_-8px_rgb(var(--ui-shadow-color)/0.06)]">
        <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 text-[16px] font-semibold text-foreground">
              <Ban className="h-4 w-4 text-primary" />
              {lang === 'en'
                ? 'PPT Bad-Habit Elimination (Hard Gate — Explained Clearly)'
                : 'PPT 陋习清零硬门禁（默认全开 · 逐条说明清楚）'}
            </h2>
            <p className="mt-1.5 text-xs leading-5 text-muted-foreground">
              {lang === 'en'
                ? 'Explicitly blocks AI-generated clutter such as bottom micro-text/footers/page numbers and decorative subtext under headings. Checked deterministically before any slide is accepted.'
                : '直击 AI 做 PPT 最让人厌烦的「各种底部小字」「标题下乱加小字/英文副标」「上方眉标标签」等陋习。开启后不仅写入提示词，更会在落盘前做程序级硬拦截，违规直接打回重写。'}
            </p>
          </div>
          <span className="rounded-full border border-border/75 bg-[var(--ui-surface-muted)]/70 px-3 py-1 text-[11px] font-medium text-muted-foreground">
            {lang === 'en' ? 'Prompt + DOM + Render Gate' : '提示词 + DOM 静态门禁 + 渲染核验'}
          </span>
        </div>

        <div className="grid gap-4 md:grid-cols-2">
          {ANTI_HABIT_CATALOG.map((item) => {
            const checked = Boolean(draft.antiHabits[item.key])
            const isException = Boolean(item.isExceptionToggle)
            return (
              <div
                key={item.key}
                className={cn(
                  'flex flex-col justify-between rounded-2xl border p-4 transition-colors',
                  !draft.enabled && 'opacity-55',
                  isException
                    ? checked
                      ? 'border-warning/35 bg-warning/[0.04]'
                      : 'border-border/75 bg-background/45'
                    : checked
                      ? 'border-border/85 bg-background/55'
                      : 'border-border/65 bg-background/35'
                )}
              >
                <div>
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-[14px] font-semibold text-foreground">
                          {lang === 'en' ? item.titleEn : item.titleZh}
                        </span>
                        {isException ? (
                          <span className="rounded-full bg-[var(--ui-surface-muted)] px-2 py-0.5 text-[10px] font-medium text-muted-foreground">
                            {lang === 'en' ? 'Optional Exception' : '按需例外'}
                          </span>
                        ) : (
                          <span
                            className={cn(
                              'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold',
                              checked
                                ? 'bg-success/12 text-success'
                                : 'bg-[var(--ui-surface-muted)] text-muted-foreground'
                            )}
                          >
                            <span
                              className={cn(
                                'h-1.5 w-1.5 rounded-full',
                                checked ? 'bg-success' : 'bg-muted-foreground/50'
                              )}
                            />
                            {checked
                              ? lang === 'en'
                                ? 'Enforced'
                                : '已拦截'
                              : lang === 'en'
                                ? 'Off'
                                : '已关闭'}
                          </span>
                        )}
                      </div>
                      <p className="mt-1.5 text-xs leading-5 text-muted-foreground">
                        {lang === 'en' ? item.summaryEn : item.summaryZh}
                      </p>
                    </div>
                    <label className="mt-0.5 inline-flex shrink-0 cursor-pointer items-center">
                      <Checkbox
                        checked={checked}
                        disabled={!draft.enabled}
                        onCheckedChange={(next) => updateAntiHabit(item.key, next === true)}
                        aria-label={lang === 'en' ? item.titleEn : item.titleZh}
                      />
                    </label>
                  </div>

                  <div className="mt-3.5 space-y-2 rounded-xl bg-[var(--ui-surface-muted)]/55 px-3 py-2.5 text-[11.5px] leading-[1.45]">
                    <div className="flex items-start gap-2 text-destructive/90">
                      <XCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 opacity-85" />
                      <span>
                        <strong className="font-semibold">
                          {lang === 'en' ? 'Bad habit: ' : '陋习示例：'}
                        </strong>
                        {lang === 'en' ? item.badExampleEn : item.badExampleZh}
                      </span>
                    </div>
                    <div className="flex items-start gap-2 text-success">
                      <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 opacity-90" />
                      <span>
                        <strong className="font-semibold">
                          {lang === 'en' ? 'Good practice: ' : '规范做法：'}
                        </strong>
                        {lang === 'en' ? item.goodPracticeEn : item.goodPracticeZh}
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            )
          })}
        </div>
      </section>

      {/* Section 2: Quick Presets & Composition */}
      <section className="rounded-2xl border border-border/80 bg-[var(--ui-surface-elevated)] p-6 shadow-[0_1px_2px_rgb(var(--ui-shadow-color)/0.04),0_8px_24px_-8px_rgb(var(--ui-shadow-color)/0.06)]">
        <h2 className="flex items-center gap-2 text-base font-semibold text-foreground">
          <LayoutTemplate className="h-4 w-4 text-primary" />
          {lang === 'en' ? 'Composition Preset & Structure' : '快捷构图预设与版面结构'}
        </h2>
        <p className="mt-1 text-xs leading-5 text-muted-foreground">
          {t('settings.layoutDirectionHint')}
        </p>

        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {PRESET_CARDS.map((card) => {
            const active = draft.preset === card.id
            return (
              <button
                key={card.id}
                type="button"
                disabled={!draft.enabled}
                onClick={() => updateDraft(card.patch || { preset: card.id })}
                className={cn(
                  'rounded-xl border p-3.5 text-left transition-all',
                  active
                    ? 'border-primary bg-accent/55 shadow-[0_4px_14px_rgb(var(--ui-shadow-color)/0.08)]'
                    : 'border-border bg-card/70 hover:border-[var(--ui-border-strong)] hover:bg-[var(--ui-hover)]'
                )}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-foreground">
                    {lang === 'en' ? card.enTitle : card.zhTitle}
                  </span>
                  {active && <Check className="h-4 w-4 shrink-0 text-primary" />}
                </div>
                <p className="mt-1 text-xs leading-4 text-muted-foreground">
                  {lang === 'en' ? card.enDesc : card.zhDesc}
                </p>
              </button>
            )
          })}
        </div>

        <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {renderSelect(
            lang === 'en' ? 'Narrative Mode (How it argues)' : '叙事模式（论证结构）',
            draft.narrativeMode,
            narrativeModeOptions,
            (narrativeMode) => updateDraft({ narrativeMode })
          )}
          {renderSelect(
            lang === 'en' ? 'Reading Density Mode' : '阅读密度模式',
            draft.readingMode,
            readingModeOptions,
            (readingMode) => updateDraft({ readingMode })
          )}
          {renderSelect(
            t('settings.layoutCompositionMode'),
            draft.compositionMode,
            compositionOptions,
            (compositionMode) => updateDraft({ compositionMode })
          )}
          {renderSelect(
            t('settings.layoutModuleStyle'),
            draft.contentModuleStyle,
            moduleStyleOptions,
            (contentModuleStyle) => updateDraft({ contentModuleStyle })
          )}
          {renderSelect(t('settings.layoutDensity'), draft.density, densityOptions, (density) =>
            updateDraft({ density })
          )}
          {renderNumberInput(t('settings.layoutMaxBlocks'), 'maxContentBlocks', 2, 6, '')}
          {renderNumberInput(t('settings.layoutHeroPercent'), 'heroMinPercent', 30, 70, '%')}
          {renderSelect(
            t('settings.layoutSummaryMode'),
            draft.summaryLineMode,
            summaryOptions,
            (summaryLineMode) =>
              updateDraft({
                summaryLineMode,
                antiHabits: {
                  ...draft.antiHabits,
                  forbidBottomTakeawayBar: summaryLineMode === 'off'
                }
              })
          )}
          {renderSelect(
            t('settings.layoutSubtitleMode'),
            draft.subtitleMode,
            subtitleOptions,
            (subtitleMode) =>
              updateDraft({
                subtitleMode,
                antiHabits: {
                  ...draft.antiHabits,
                  forbidTitleSubtext: subtitleMode !== 'on',
                  allowCoverSubtitle: subtitleMode === 'content-off'
                }
              })
          )}
        </div>
      </section>

      {/* Section 3: Safe Area & Typography Floor */}
      <section className="rounded-2xl border border-border bg-[var(--ui-surface-elevated)] p-5 shadow-[0_10px_28px_rgb(var(--ui-shadow-color)/0.06)]">
        <h2 className="flex items-center gap-2 text-base font-semibold text-foreground">
          <Frame className="h-4 w-4 text-primary" />
          {t('settings.layoutSafeAreaTitle')}
        </h2>
        <p className="mt-1 text-xs leading-5 text-muted-foreground">
          {t('settings.layoutCanvasHint')}
        </p>

        <div className="mt-4 grid gap-6 lg:grid-cols-[minmax(0,1fr)_280px] lg:items-start">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {renderNumberInput(
              t('settings.layoutSafeHorizontal'),
              'safeAreaHorizontalPercent',
              8,
              14,
              '%'
            )}
            {renderNumberInput(
              t('settings.layoutSafeVertical'),
              'safeAreaVerticalPercent',
              10,
              18,
              '%'
            )}
            {renderNumberInput(t('settings.layoutTitleContentGap'), 'titleContentGap', 24, 64, 'px')}
            {renderNumberInput(t('settings.layoutSectionGap'), 'sectionGap', 32, 80, 'px')}
            {renderNumberInput(t('settings.layoutModuleGap'), 'cardGap', 16, 40, 'px')}
            {renderNumberInput(t('settings.layoutModulePadding'), 'cardPadding', 16, 40, 'px')}
          </div>
          <div>
            <div className="relative aspect-video w-full overflow-hidden rounded-xl border border-border bg-[var(--ui-surface-muted)] shadow-inner">
              <div
                className="absolute flex items-center justify-center rounded-md border border-dashed border-primary/70 bg-primary/10 px-2 text-center"
                style={{
                  left: `${draft.safeAreaHorizontalPercent}%`,
                  right: `${draft.safeAreaHorizontalPercent}%`,
                  top: `${draft.safeAreaVerticalPercent}%`,
                  bottom: `${draft.safeAreaVerticalPercent}%`
                }}
              >
                <span className="text-[11px] font-medium text-foreground">
                  {t('settings.layoutSafeAreaPreview')}
                </span>
              </div>
              {draft.antiHabits.forbidFooterMicroText && (
                <div className="absolute inset-x-0 bottom-1 text-center text-[10px] font-medium text-primary/80">
                  {lang === 'en' ? 'Clean bottom margin · Zero footer' : '底部纯留白 · 严禁小字'}
                </div>
              )}
            </div>
            <p className="mt-2 text-center text-[11px] text-muted-foreground">
              {t('settings.layoutSafeAreaPreviewHint')}
            </p>
          </div>
        </div>

        <div className="mt-6 border-t border-border pt-5">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h3 className="flex items-center gap-2 text-sm font-semibold text-foreground">
              <Type className="h-4 w-4 text-primary" />
              {t('settings.layoutTypographyTitle')}
            </h3>
            {draft.antiHabits.strictFontFloor && (
              <span className="inline-flex items-center gap-1 rounded-full bg-accent px-2.5 py-0.5 text-[11px] font-medium text-primary">
                <ShieldAlert className="h-3 w-3" />
                {lang === 'en'
                  ? 'Strict floor active: no text below 18px body / 24px heading'
                  : '严格字号底线已开启：禁止任何低于 18px 的微小辅助字'}
              </span>
            )}
          </div>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {renderNumberInput(t('settings.layoutDeckTitleSize'), 'deckTitleSize', 48, 88, 'px')}
            {renderNumberInput(t('settings.layoutSlideTitleSize'), 'slideTitleSize', 32, 56, 'px')}
            {renderNumberInput(
              t('settings.layoutSlideSubtitleSize'),
              'slideSubtitleSize',
              22,
              36,
              'px',
              draft.antiHabits.forbidTitleSubtext && !draft.antiHabits.allowCoverSubtitle
            )}
            {renderNumberInput(t('settings.layoutModuleTitleSize'), 'moduleTitleSize', 24, 36, 'px')}
            {renderNumberInput(t('settings.layoutBodySize'), 'bodySize', 18, 30, 'px')}
            {renderNumberInput(t('settings.layoutEmphasisSize'), 'emphasisSize', 36, 80, 'px')}
            {renderNumberInput(
              t('settings.layoutAuxiliarySize'),
              'auxiliarySize',
              draft.antiHabits.strictFontFloor ? 18 : 12,
              24,
              'px',
              draft.antiHabits.strictFontFloor
            )}
          </div>
        </div>
      </section>

      {/* Section 4: Collapsible Layout Pattern Library */}
      <section className="rounded-2xl border border-border bg-[var(--ui-surface-elevated)] p-5 shadow-[0_10px_28px_rgb(var(--ui-shadow-color)/0.06)]">
        <button
          type="button"
          onClick={() => setShowPatterns((prev) => !prev)}
          className="flex w-full items-center justify-between gap-3 text-left"
        >
          <div>
            <h2 className="flex items-center gap-2 text-base font-semibold text-foreground">
              <Shapes className="h-4 w-4 text-primary" />
              {t('settings.layoutPatternTitle')}
              <span className="rounded-full bg-[var(--ui-surface-muted)] px-2.5 py-0.5 text-xs font-medium text-muted-foreground">
                {draft.enabledPatterns.length} / {Object.keys(PATTERN_COPY).length}
              </span>
            </h2>
            <p className="mt-1 text-xs leading-5 text-muted-foreground">
              {t('settings.layoutPatternHint')}
            </p>
          </div>
          {showPatterns ? (
            <ChevronUp className="h-4 w-4 shrink-0 text-muted-foreground" />
          ) : (
            <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" />
          )}
        </button>

        {showPatterns && (
          <div className="mt-5 space-y-5 border-t border-border pt-5">
            {PPT_PATTERN_GROUPS.map((group) => (
              <div key={group.id}>
                <h3 className="mb-3 text-sm font-semibold text-foreground">
                  {GROUP_COPY[group.id][lang]}
                </h3>
                <div className="grid gap-x-6 gap-y-3 md:grid-cols-2">
                  {group.patternIds.map((patternId) => {
                    const [name, description] = PATTERN_COPY[patternId][lang]
                    return (
                      <label
                        key={patternId}
                        className="flex cursor-pointer items-start gap-3 rounded-xl border border-border/60 bg-card/50 p-3 hover:bg-[var(--ui-hover)]"
                      >
                        <Checkbox
                          checked={draft.enabledPatterns.includes(patternId)}
                          disabled={!draft.enabled}
                          onCheckedChange={(checked) => togglePattern(patternId, checked === true)}
                          className="mt-0.5"
                        />
                        <span className="min-w-0">
                          <span className="block text-sm font-medium text-foreground">{name}</span>
                          <span className="mt-0.5 block text-xs leading-4 text-muted-foreground">
                            {description}
                          </span>
                        </span>
                      </label>
                    )
                  })}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Section 5: Custom Expert Rules + Live Compiled Rules Preview */}
      <section className="rounded-2xl border border-border bg-[var(--ui-surface-elevated)] p-5 shadow-[0_10px_28px_rgb(var(--ui-shadow-color)/0.06)]">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 text-base font-semibold text-foreground">
              <BookOpenText className="h-4 w-4 text-primary" />
              {t('settings.layoutExpertTitle')}
            </h2>
            <p className="mt-1 text-xs leading-5 text-muted-foreground">
              {t('settings.layoutExpertHint')}
            </p>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setShowCompiledPreview((prev) => !prev)}
            className="rounded-full"
          >
            <Eye className="mr-1.5 h-3.5 w-3.5" />
            {showCompiledPreview
              ? lang === 'en'
                ? 'Hide Live Compiled Prompt'
                : '收起实时生效规则预览'
              : lang === 'en'
                ? 'Preview Compiled Rules'
                : '查看实时生效规则预览'}
          </Button>
        </div>

        <Textarea
          value={draft.expertMarkdown}
          disabled={!draft.enabled}
          onChange={(event) => updateDraft({ expertMarkdown: event.target.value })}
          placeholder={t('settings.layoutExpertPlaceholder')}
          spellCheck={false}
          className="mt-4 min-h-[240px] resize-y rounded-xl bg-card font-mono text-[13px] leading-6"
        />
        <div className="mt-2 flex items-center justify-between text-xs text-muted-foreground">
          <span>
            {lang === 'en'
              ? `Rule fingerprint: #${compiled.fingerprint}`
              : `当前规则快照指纹：#${compiled.fingerprint}`}
          </span>
          <span>{draft.expertMarkdown.length} / 12000</span>
        </div>

        {showCompiledPreview && (
          <div className="mt-4 rounded-xl border border-border bg-[var(--ui-surface-muted)]/75 p-4">
            <div className="mb-2 flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-foreground">
                {lang === 'en'
                  ? 'Compiled Single-Source-of-Truth Prompt (1600×900)'
                  : '实时编译后的统一规则指令（1600×900 基准，所有生成/编辑/美化链路共用此份）'}
              </span>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => void handleCopyCompiledPrompt()}
                className="h-7 rounded-full px-2.5 text-xs"
              >
                {copiedPrompt ? (
                  <>
                    <Check className="mr-1 h-3.5 w-3.5 text-success" />
                    {lang === 'en' ? 'Copied' : '已复制'}
                  </>
                ) : (
                  <>
                    <Copy className="mr-1 h-3.5 w-3.5" />
                    {t('common.copy')}
                  </>
                )}
              </Button>
            </div>
            <pre className="max-h-[360px] overflow-auto whitespace-pre-wrap break-words rounded-lg border border-border/60 bg-[var(--ui-surface-elevated)] p-3 font-mono text-[11.5px] leading-5 text-foreground/90">
              {compiled.prompt || (lang === 'en' ? '(Unified rules disabled)' : '（全局规则已关闭）')}
            </pre>
          </div>
        )}

        <div className="mt-5 flex flex-wrap justify-end gap-2">
          <Button
            variant="secondary"
            onClick={handleRestoreDefaults}
            disabled={saving}
            className="rounded-full"
          >
            <RotateCcw className="mr-1.5 h-4 w-4" />
            {t('settings.layoutRestoreDefaults')}
          </Button>
          <Button
            onClick={() => void handleSave()}
            disabled={saving}
            className="rounded-full px-6"
          >
            <Save className="mr-1.5 h-4 w-4" />
            {saving ? t('common.saving') : lang === 'en' ? 'Save Unified Rules' : '保存统一规则'}
          </Button>
        </div>
      </section>
    </div>
  )
}

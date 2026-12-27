import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent, type ReactElement } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import {
  ArrowRight,
  Check,
  ChevronDown,
  ChevronRight,
  Cpu,
  Eye,
  FileText,
  FileUp,
  LayoutTemplate,
  Loader2,
  Palette,
  Paperclip,
  Plus,
  Search,
  Settings2,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Star,
  Upload,
  Wand2,
  X
} from 'lucide-react'
import {
  countActiveAntiHabitBans,
  normalizeUnifiedRules,
  type NarrativeMode
} from '@shared/layout-rules'
import {
  normalizePageConcurrencyPreference,
  type PageConcurrencyPreference
} from '@shared/page-concurrency'
import {
  DEFAULT_SLIDE_SIZE_ID,
  SLIDE_SIZE_PRESETS,
  type SlideSizePresetId
} from '@shared/slide-size'
import type { ImagePolicy, ParsedDocumentPlanResult } from '@shared/generation'
import type { StyleListItem } from '@renderer/lib/ipc/types'
import { ipc } from '@renderer/lib/ipc'
import { uploadBrowserFile, uploadBrowserFiles } from '@renderer/lib/ipc/core'
import { useLang } from '@renderer/i18n'
import { useModelAction } from '@renderer/hooks/useModelAction'
import {
  filterStyleCatalog,
  getStyleCategoryTabs,
  sortStylesFeaturedFirst,
  useStyleCatalog
} from '@renderer/hooks/useStyleCatalog'
import { useSessionStore, useSettingsStore, useTemplateStore, useToastStore } from '@renderer/store'
import { Popover, PopoverContent, PopoverTrigger } from '@renderer/components/ui/Popover'
import {
  StyleBadgePill,
  StylePickerModal,
  StylePreviewModal,
  StylePreviewThumbnail,
  type StyleRecommendationItem
} from '@renderer/components/home/StylePickerModals'
import { cn } from '@renderer/lib/utils'

const MAX_PPTX_SIZE_MB = 500
const MAX_PPTX_SIZE_BYTES = MAX_PPTX_SIZE_MB * 1024 * 1024
const MAX_DOC_SIZE_MB = 15
const MAX_DOC_SIZE_BYTES = MAX_DOC_SIZE_MB * 1024 * 1024
const MAX_SLIDE_COUNT = 60

const PAGE_COUNT_CHIPS = [6, 10, 15, 20] as const

const EXAMPLE_PROMPTS = {
  zh: [
    '2026 Q2 产品增长与商业化复盘汇报',
    '企业级 AI Agent 架构演进与落地实践',
    '新能源汽车品牌年度发布会提案',
    '团队季度复盘与下半年战略规划'
  ],
  en: [
    'Q2 2026 Product Growth & Revenue Review',
    'Enterprise AI Agent Architecture & Rollout Plan',
    'Annual Brand Launch Strategy Deck',
    'Team Quarterly Retrospective & H2 Roadmap'
  ]
} as const

type CreationTab = 'generate' | 'beautify'
type AttachedFile = ParsedDocumentPlanResult['files'][number]

function extractHeadlineTopic(raw: string, fallbackFileName?: string): string {
  const cleaned = raw.trim()
  if (cleaned) {
    const firstLine = cleaned.split(/\r?\n/).find((line) => line.trim().length > 0) || cleaned
    const stripped = firstLine.replace(/^#+\s*/, '').trim()
    return stripped.length > 60 ? `${stripped.slice(0, 60)}…` : stripped
  }
  if (fallbackFileName) {
    return fallbackFileName.replace(/\.[^.]+$/, '')
  }
  return ''
}

const STYLE_SCENARIO_KEYWORDS: Array<{ query: RegExp; tags: RegExp; bonus: number }> = [
  {
    query: /AI|人工智能|Agent|算法|架构|技术|研发|云|数据|系统|SaaS|芯片|大模型/i,
    tags: /科技|技术|蓝|深|商务|数据|现代|极客|未来|tech|navy|cyber/i,
    bonus: 6
  },
  {
    query: /汇报|复盘|总结|年度|季度|Q[1-4]|业绩|增长|商业|营收|财务|战略|规划|经营/i,
    tags: /商务|汇报|工作|蓝金|咨询|报告|极简|麦肯锡|executive|business|consulting/i,
    bonus: 6
  },
  {
    query: /发布|新品|品牌|汽车|营销|推广|提案|路演|融资|pitch|launch/i,
    tags: /发布|品牌|提案|黑金|高级|杂志|路演|视觉|keynote|editorial|brand/i,
    bonus: 5
  },
  {
    query: /培训|课程|课件|教学|科普|分享|读书|指南|onboarding|training/i,
    tags: /教育|培训|清新|暖|明快|插画|手绘|简约|clean|warm|fresh/i,
    bonus: 5
  }
]

function matchBestStyleForTopic(
  styles: StyleListItem[],
  topic: string,
  rawInput: string
): StyleListItem | null {
  if (styles.length === 0) return null
  const combined = `${topic} ${rawInput}`.trim()
  if (!combined) return styles[0]

  let best: StyleListItem | null = null
  let bestScore = -1
  for (const style of styles) {
    const haystack = [
      style.label,
      style.description,
      style.styleCase,
      style.category,
      ...(style.aliases || [])
    ]
      .filter(Boolean)
      .join(' ')
    let score = 0
    for (const rule of STYLE_SCENARIO_KEYWORDS) {
      if (rule.query.test(combined) && rule.tags.test(haystack)) {
        score += rule.bonus
      }
    }
    // Slight preference for direct token overlap
    const words = combined
      .split(/[\s,，。、·/+-]+/)
      .map((w) => w.trim())
      .filter((w) => w.length >= 2)
      .slice(0, 8)
    for (const word of words) {
      if (haystack.toLowerCase().includes(word.toLowerCase())) {
        score += 3
      }
    }
    if (style.favoriteAt != null) score += 1
    if (score > bestScore) {
      bestScore = score
      best = style
    }
  }
  return best || styles[0]
}

function getImagePolicyLabel(policy: ImagePolicy, lang: 'zh' | 'en'): string {
  if (policy === 'none') return lang === 'en' ? 'Pure Layout' : '纯版式'
  if (policy === 'ai') return lang === 'en' ? 'AI Images' : 'AI 配图'
  return lang === 'en' ? 'Placeholders' : '占位图'
}

export function HomePage(): ReactElement {
  const navigate = useNavigate()
  const { lang, t } = useLang()
  const { success, error, warning } = useToastStore()
  const modelAction = useModelAction()
  const { ensureModelActive } = modelAction
  const { createSession } = useSessionStore()
  const { settings, fetchSettings, saveSettings } = useSettingsStore()
  const { importPptxAsTemplate } = useTemplateStore()

  // Hero Tab & Creation State
  const [activeTab, setActiveTab] = useState<CreationTab>('generate')
  const [inputText, setInputText] = useState('')
  const [attachedFile, setAttachedFile] = useState<AttachedFile | null>(null)
  const [referenceDocumentPath, setReferenceDocumentPath] = useState<string | null>(null)
  const [uploadingDoc, setUploadingDoc] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [dragActive, setDragActive] = useState(false)

  // Compact Settings Popover State
  const [pageCount, setPageCount] = useState<number>(10)
  const [slideSizeId, setSlideSizeId] = useState<SlideSizePresetId>(DEFAULT_SLIDE_SIZE_ID)
  const [imagePolicy, setImagePolicy] = useState<ImagePolicy>('none')

  // Style Selection & Gallery State
  const { styles, toggleFavorite } = useStyleCatalog({
    onFavoriteError: (err) => {
      error(lang === 'en' ? 'Favorite update failed' : '更新收藏失败', {
        description: err instanceof Error ? err.message : t('common.retryLater')
      })
    }
  })
  const [selectedStyleId, setSelectedStyleId] = useState<string | null>(null)
  const [stylePickerOpen, setStylePickerOpen] = useState(false)
  const [previewStyle, setPreviewStyle] = useState<StyleListItem | null>(null)
  const [galleryCategory, setGalleryCategory] = useState('__all__')
  const [galleryQuery, setGalleryQuery] = useState('')
  const [showAllStyles, setShowAllStyles] = useState(false)
  const [recommendations, setRecommendations] = useState<StyleRecommendationItem[]>([])
  const [recommending, setRecommending] = useState(false)

  // PPTX Beautify / Enterprise Template Import State
  const [importingPptx, setImportingPptx] = useState(false)
  const [pptxImportMode, setPptxImportMode] = useState<'beautify' | 'template'>('beautify')
  const [pptxImportProgress, setPptxImportProgress] = useState<string | null>(null)

  const docInputRef = useRef<HTMLInputElement | null>(null)
  const pptxInputRef = useRef<HTMLInputElement | null>(null)
  const templatePptxInputRef = useRef<HTMLInputElement | null>(null)
  const heroTopRef = useRef<HTMLDivElement | null>(null)
  const dragDepthRef = useRef(0)

  const hasReadyModel = useMemo(
    () =>
      modelAction.modelConfigs.some(
        (cfg) => Boolean(cfg.model.trim()) && (cfg.hasApiKey ?? Boolean(cfg.apiKey.trim()))
      ),
    [modelAction.modelConfigs]
  )
  const settingsLoaded = Boolean(settings)

  useEffect(() => {
    if (!settings) {
      void fetchSettings()
    }
  }, [fetchSettings, settings])

  useEffect(() => {
    return ipc.onPptxImportProgress((payload) => {
      setPptxImportProgress(`${payload.label}${payload.progress ? ` · ${payload.progress}%` : ''}`)
    })
  }, [])

  const rules = useMemo(() => normalizeUnifiedRules(settings?.layoutRules), [settings?.layoutRules])
  const activeBanCount = useMemo(() => countActiveAntiHabitBans(rules.antiHabits), [rules.antiHabits])
  const currentConcurrency = useMemo(
    () => normalizePageConcurrencyPreference(settings?.pageConcurrency),
    [settings?.pageConcurrency]
  )

  const handleQuickNarrativeChange = useCallback(
    (narrativeMode: NarrativeMode): void => {
      void saveSettings({
        layoutRules: normalizeUnifiedRules({ ...rules, narrativeMode })
      })
    },
    [rules, saveSettings]
  )

  const handleQuickConcurrencyChange = useCallback(
    (pageConcurrency: PageConcurrencyPreference): void => {
      void saveSettings({ pageConcurrency })
    },
    [saveSettings]
  )

  const selectedStyle = useMemo(
    () => styles.find((item) => item.id === selectedStyleId) || null,
    [selectedStyleId, styles]
  )

  const autoMatchedStyle = useMemo(() => {
    if (selectedStyle) return null
    const topic = extractHeadlineTopic(inputText, attachedFile?.name)
    if (!topic) return null
    return matchBestStyleForTopic(styles, topic, inputText)
  }, [attachedFile?.name, inputText, selectedStyle, styles])

  const galleryCategories = useMemo(() => getStyleCategoryTabs(styles, 12), [styles])

  const filteredGalleryStyles = useMemo(
    () =>
      sortStylesFeaturedFirst(
        filterStyleCatalog(styles, {
          query: galleryQuery,
          styleCase: galleryCategory,
          favoriteOnly: galleryCategory === '__fav__'
        })
      ),
    [galleryCategory, galleryQuery, styles]
  )

  const currentSlideSizePreset = useMemo(
    () => SLIDE_SIZE_PRESETS.find((preset) => preset.id === slideSizeId) || SLIDE_SIZE_PRESETS[0],
    [slideSizeId]
  )

  const handleToggleFavorite = useCallback(
    async (style: StyleListItem): Promise<void> => {
      await toggleFavorite(style, (favoriteAt) => {
        setPreviewStyle((prev) => (prev && prev.id === style.id ? { ...prev, favoriteAt } : prev))
      })
    },
    [toggleFavorite]
  )

  const handleRecommendStyles = useCallback(async (): Promise<void> => {
    const topic = extractHeadlineTopic(inputText, attachedFile?.name)
    if (!topic) {
      warning(
        lang === 'en' ? 'Enter a topic first' : '请先输入主题或上传文档',
        {
          description:
            lang === 'en'
              ? 'Type a sentence or attach a document so AI can match the best design styles.'
              : '输入一句主题或上传资料后，即可智能推荐最契合的设计风格。'
        }
      )
      return
    }
    setRecommending(true)
    try {
      const result = await ipc.recommendStyles({
        topic,
        context: inputText.trim().slice(0, 600)
      })
      setRecommendations(result.recommendations || [])
      if (result.recommendations?.[0]) {
        success(
          lang === 'en' ? 'AI style recommendations ready' : '已为您智能匹配 3 套最佳风格'
        )
      }
    } catch (err) {
      error(lang === 'en' ? 'Style recommendation failed' : '风格推荐失败', {
        description: err instanceof Error ? err.message : t('common.retryLater')
      })
    } finally {
      setRecommending(false)
    }
  }, [attachedFile?.name, error, inputText, lang, success, t, warning])

  const handleImportPptxFile = useCallback(
    async (selectedFile: File, mode: 'beautify' | 'template'): Promise<void> => {
      if (importingPptx) return
      if (!/\.pptx$/i.test(selectedFile.name)) {
        error(t('home.unsupportedFileTitle'), { description: t('home.unsupportedPptx') })
        return
      }
      if (selectedFile.size > MAX_PPTX_SIZE_BYTES) {
        error(t('home.pptxTooLargeTitle'), {
          description: t('home.pptxTooLarge', { maxSize: MAX_PPTX_SIZE_MB })
        })
        return
      }
      const modelConfigId = await ensureModelActive()
      if (!modelConfigId) return

      const validation = await ipc.validateUploadPrerequisites()
      if (!validation.ready) {
        warning(t('home.settingsRequiredTitle'), {
          description: validation.message || t('home.settingsRequired'),
          action: { label: t('home.goToSettings'), onClick: () => navigate('/settings') }
        })
        return
      }

      setImportingPptx(true)
      setPptxImportProgress(t('home.pptxPreparing'))
      try {
        const uploaded = await uploadBrowserFile(selectedFile)
        if (mode === 'template') {
          const result = await importPptxAsTemplate({
            filePath: uploaded.path,
            name: selectedFile.name.replace(/\.pptx$/i, ''),
            modelConfigId
          })
          success(t('templates.pptxTemplateImported'), {
            description: t('templates.pptxTemplateImportedDescription', {
              pageCount: result.pageCount
            })
          })
          navigate('/templates')
        } else {
          const result = await ipc.importPptx({
            filePath: uploaded.path,
            title: selectedFile.name.replace(/\.pptx$/i, ''),
            styleId: selectedStyleId,
            modelConfigId
          })
          success(t('home.pptxImportDone'), {
            description: t('home.pptxImported', { pageCount: result.pageCount })
          })
          navigate(`/sessions/${result.sessionId}`)
        }
      } catch (err) {
        error(t('home.pptxImportFailed'), {
          description: err instanceof Error ? err.message : t('common.retryLater')
        })
      } finally {
        setImportingPptx(false)
        setPptxImportProgress(null)
      }
    },
    [
      ensureModelActive,
      error,
      importPptxAsTemplate,
      importingPptx,
      navigate,
      selectedStyleId,
      success,
      t,
      warning
    ]
  )

  const handleAttachDocumentFiles = useCallback(
    async (files: FileList | File[] | null): Promise<void> => {
      const list = Array.from(files || [])
      if (docInputRef.current) docInputRef.current.value = ''
      if (list.length === 0) return

      const file = list[0]
      if (/\.pptx$/i.test(file.name)) {
        setActiveTab('beautify')
        void handleImportPptxFile(file, pptxImportMode)
        return
      }
      if (file.size > MAX_DOC_SIZE_BYTES) {
        error(t('home.documentTooLargeTitle'), {
          description: t('home.documentTooLarge', { maxSize: MAX_DOC_SIZE_MB })
        })
        return
      }

      setUploadingDoc(true)
      try {
        const uploaded = await uploadBrowserFiles([file])
        const prepared = await ipc.prepareReferenceDocument({
          files: uploaded.map((item) => ({ path: item.path, name: item.name }))
        })
        const first = prepared.files[0]
        if (!first) throw new Error(t('common.retryLater'))
        if (first.type === 'image') {
          warning(
            lang === 'en' ? 'Document files only' : '请上传文档资料（PDF / Word / MD / TXT）',
            {
              description:
                lang === 'en'
                  ? 'Images can be inserted directly inside the slide editor after generation.'
                  : '图片素材可在进入工作台后直接插入对应页面。'
            }
          )
          return
        }
        setAttachedFile(first)
        setReferenceDocumentPath(first.path)
        if (!inputText.trim()) {
          setInputText(file.name.replace(/\.[^.]+$/, ''))
        }
        success(t('home.referenceAttached'), { description: first.name })
      } catch (err) {
        error(t('home.referenceAttachFailed'), {
          description: err instanceof Error ? err.message : t('common.retryLater')
        })
      } finally {
        setUploadingDoc(false)
      }
    },
    [error, handleImportPptxFile, inputText, lang, pptxImportMode, success, t, warning]
  )

  const handleHeroDragEnter = (event: DragEvent<HTMLDivElement>): void => {
    event.preventDefault()
    dragDepthRef.current += 1
    setDragActive(true)
  }

  const handleHeroDragLeave = (event: DragEvent<HTMLDivElement>): void => {
    event.preventDefault()
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1)
    if (dragDepthRef.current === 0) {
      setDragActive(false)
    }
  }

  const handleHeroDrop = (event: DragEvent<HTMLDivElement>): void => {
    event.preventDefault()
    dragDepthRef.current = 0
    setDragActive(false)
    const files = event.dataTransfer?.files
    if (!files || files.length === 0) return
    if (activeTab === 'beautify') {
      void handleImportPptxFile(files[0], pptxImportMode)
    } else {
      void handleAttachDocumentFiles(files)
    }
  }

  const handleApplyExamplePrompt = useCallback(
    (prompt: string): void => {
      const current = inputText.trim()
      const allExamples = [...EXAMPLE_PROMPTS.zh, ...EXAMPLE_PROMPTS.en] as string[]
      if (!current || allExamples.includes(current)) {
        setInputText(prompt)
        return
      }
      const previousDraft = inputText
      setInputText(prompt)
      warning(lang === 'en' ? 'Replaced draft with example prompt' : '已切换为示例主题', {
        description:
          lang === 'en'
            ? 'Click Undo to restore your previous text.'
            : '如需恢复刚才输入的内容，可点击撤销。',
        action: {
          label: lang === 'en' ? 'Undo' : '撤销',
          onClick: () => setInputText(previousDraft)
        }
      })
    },
    [inputText, lang, warning]
  )

  const handleStartGenerate = useCallback(async (): Promise<void> => {
    if (submitting || uploadingDoc) return
    const rawInput = inputText.trim()
    const topic = extractHeadlineTopic(rawInput, attachedFile?.name)
    if (!topic && !referenceDocumentPath) {
      warning(
        lang === 'en' ? 'Tell me what PPT to make' : '请先输入主题、粘贴内容或上传文档',
        {
          description:
            lang === 'en'
              ? 'One sentence or a PDF/Word/Markdown file is all you need.'
              : '只需一句话、一段文字，或直接拖入 PDF / Word / Markdown 即可开始制作。'
        }
      )
      return
    }

    const resolvedModelConfigId = await ensureModelActive()
    if (!resolvedModelConfigId) return

    setSubmitting(true)
    try {
      const resolvedStyle =
        selectedStyle || matchBestStyleForTopic(styles, topic, rawInput) || styles[0] || null
      const styleId = resolvedStyle?.id || undefined
      const styleLabel = resolvedStyle?.label || 'Auto'
      const safePageCount = Math.max(1, Math.min(MAX_SLIDE_COUNT, Math.round(pageCount) || 10))
      const initialPrompt = [
        `Create a ${safePageCount}-slide presentation about "${topic}".`,
        `Style preset: ${styleLabel}.`,
        rawInput && rawInput !== topic ? `\nDetailed user content / requirements:\n${rawInput}` : '',
        'Determine the presentation content language from the topic, detailed brief, and source documents; do not infer it from the application UI language.'
      ]
        .filter(Boolean)
        .join('\n')

      const sessionId = await createSession({
        topic,
        styleId,
        modelConfigId: resolvedModelConfigId,
        pageCount: safePageCount,
        slideSizeId,
        referenceDocumentPath: referenceDocumentPath || undefined,
        imagePolicy,
        generationMode: 'creative'
      })
      success(t('home.sessionCreated'), {
        description: t('home.generationStarted'),
        duration: 1200
      })
      navigate(`/sessions/${sessionId}/generating`, {
        state: {
          initialPrompt,
          modelConfigId: resolvedModelConfigId
        }
      })
    } catch (err) {
      error(t('home.sessionCreateFailed'), {
        description: err instanceof Error ? err.message : t('common.retryLater')
      })
    } finally {
      setSubmitting(false)
    }
  }, [
    attachedFile?.name,
    createSession,
    ensureModelActive,
    error,
    imagePolicy,
    inputText,
    lang,
    navigate,
    pageCount,
    referenceDocumentPath,
    selectedStyle,
    slideSizeId,
    styles,
    submitting,
    success,
    t,
    uploadingDoc,
    warning
  ])

  const handleSelectStyleAndScrollUp = (style: StyleListItem): void => {
    setSelectedStyleId(style.id)
    heroTopRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    success(
      lang === 'en' ? `Selected style: ${style.label}` : `已选用「${style.label}」风格`
    )
  }

  const visibleGalleryStyles = showAllStyles
    ? filteredGalleryStyles
    : filteredGalleryStyles.slice(0, 39)
  const showUploadTemplateTile =
    galleryCategory === '__all__' && galleryQuery.trim().length === 0

  return (
    <div ref={heroTopRef} className="min-h-full w-full text-foreground">
      {/* 1. Pangmen-Style Clean Minimalist Creation Zone */}
      <section className="amy-dot-canvas border-b border-border/55 px-4 pb-12 pt-10 sm:px-8 sm:pt-14">
        <div className="mx-auto flex w-full max-w-[900px] flex-col items-center">
          {/* Crisp 1-Line Pangmen Headline — zero engineering boasts */}
          <h1 className="organic-serif text-center text-[30px] font-bold leading-[1.22] tracking-[-0.02em] text-foreground sm:text-[36px]">
            {lang === 'en'
              ? 'What presentation would you like to create today?'
              : '今天想做一份什么演示？'}
          </h1>
          <p className="mt-2.5 max-w-xl text-center text-[15px] leading-relaxed text-muted-foreground">
            {lang === 'en'
              ? 'Enter a topic, paste an outline, or drop a document to generate editable slides.'
              : '输入主题、粘贴大纲，或上传一份参考资料'}
          </p>

          {/* Attached Folder Tabs + Single Elevated Creation Card */}
          <div className="mt-8 w-full">
            {/* Seamless Attached Folder Tabs */}
            <div className="flex items-end gap-1">
              <button
                type="button"
                onClick={() => setActiveTab('generate')}
                className={cn(
                  'relative inline-flex items-center gap-2 rounded-t-[18px] border border-b-0 px-5 py-2.5 text-[13.5px] font-semibold transition-all',
                  activeTab === 'generate'
                    ? 'z-10 -mb-px border-border/90 bg-[var(--ui-surface-elevated)] text-primary after:pointer-events-none after:absolute after:inset-x-0 after:-bottom-[2px] after:h-[3px] after:bg-[var(--ui-surface-elevated)]'
                    : 'border-transparent bg-transparent text-muted-foreground hover:bg-[var(--ui-surface-elevated)]/60 hover:text-foreground'
                )}
              >
                <Sparkles className="h-4 w-4" />
                {lang === 'en' ? 'Quick Generate' : '快速生成'}
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('beautify')}
                className={cn(
                  'relative inline-flex items-center gap-2 rounded-t-[18px] border border-b-0 px-5 py-2.5 text-[13.5px] font-semibold transition-all',
                  activeTab === 'beautify'
                    ? 'z-10 -mb-px border-border/90 bg-[var(--ui-surface-elevated)] text-primary after:pointer-events-none after:absolute after:inset-x-0 after:-bottom-[2px] after:h-[3px] after:bg-[var(--ui-surface-elevated)]'
                    : 'border-transparent bg-transparent text-muted-foreground hover:bg-[var(--ui-surface-elevated)]/60 hover:text-foreground'
                )}
              >
                <FileUp className="h-4 w-4" />
                {lang === 'en' ? 'Beautify Existing PPT' : '美化已有 PPT'}
              </button>
              <Link
                to="/thinking"
                className="ml-auto hidden items-center gap-1 pb-2.5 pr-1 text-xs font-medium text-muted-foreground/85 transition-colors hover:text-primary sm:inline-flex"
              >
                <span>{lang === 'en' ? 'AI Outline Brainstorm' : 'AI 策划大纲'}</span>
                <ChevronRight className="h-3.5 w-3.5" />
              </Link>
            </div>

            {/* Main Elevated White Card */}
            <div
              onDragEnter={handleHeroDragEnter}
              onDragOver={(e) => {
                e.preventDefault()
              }}
              onDragLeave={handleHeroDragLeave}
              onDrop={handleHeroDrop}
              className={cn(
                'relative overflow-hidden rounded-[20px] border bg-[var(--ui-surface-elevated)] shadow-[0_1px_2px_rgb(var(--ui-shadow-color)/0.04),0_18px_46px_-14px_rgb(var(--ui-shadow-color)/0.11)] transition-all focus-within:border-primary/45 focus-within:ring-[3px] focus-within:ring-primary/10',
                activeTab === 'generate' && 'rounded-tl-none',
                dragActive ? 'border-primary ring-2 ring-primary/25' : 'border-border/90'
              )}
            >
              {/* Upfront Model-Readiness Strip when no model configured */}
              {settingsLoaded && !hasReadyModel && (
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-primary/15 bg-accent/55 px-6 py-2.5 text-xs">
                  <span className="inline-flex items-center gap-2 font-medium text-foreground">
                    <Cpu className="h-3.5 w-3.5 shrink-0 text-primary" />
                    {lang === 'en'
                      ? 'Connect an AI model to start generating presentations.'
                      : '连接 AI 模型后即可开始制作演示文稿'}
                  </span>
                  <button
                    type="button"
                    onClick={() => navigate('/settings?tab=model')}
                    className="inline-flex h-7 items-center gap-1 rounded-full bg-primary px-3 text-xs font-semibold text-primary-foreground transition-colors hover:bg-[var(--ui-action-hover)]"
                  >
                    {lang === 'en' ? 'Connect Model' : '立即连接'}
                    <ChevronRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}

              {activeTab === 'generate' ? (
                <div className="px-6 pb-4 pt-5">
                  {/* Unified Text / Paste Input */}
                  <textarea
                    value={inputText}
                    onChange={(e) => setInputText(e.target.value)}
                    onKeyDown={(e) => {
                      if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                        e.preventDefault()
                        if (!submitting && !uploadingDoc) {
                          void handleStartGenerate()
                        }
                      }
                    }}
                    rows={5}
                    placeholder={
                      lang === 'en'
                        ? 'e.g. Create an enterprise AI annual achievement review, or paste your full outline / drop a PDF, Word, or Markdown file here...'
                        : '例如：制作一份企业 AI 应用年度成果汇报，或直接粘贴大纲正文（支持拖入 PDF、Word、Markdown）...'
                    }
                    className="min-h-[132px] w-full resize-none bg-transparent text-[15px] leading-relaxed text-foreground outline-none placeholder:text-muted-foreground/65"
                  />

                  {/* Airy Attachment Trigger + Keyboard Shortcut Cue */}
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      {attachedFile ? (
                        <span className="inline-flex max-w-[340px] items-center gap-1.5 rounded-full border border-primary/25 bg-accent/65 px-3 py-1 text-xs font-medium text-primary">
                          <FileText className="h-3.5 w-3.5 shrink-0" />
                          <span className="truncate">{attachedFile.name}</span>
                          <button
                            type="button"
                            onClick={() => {
                              setAttachedFile(null)
                              setReferenceDocumentPath(null)
                            }}
                            className="ml-0.5 rounded-full p-0.5 hover:bg-primary/15"
                            aria-label="Remove file"
                          >
                            <X className="h-3 w-3" />
                          </button>
                        </span>
                      ) : (
                        <button
                          type="button"
                          disabled={uploadingDoc}
                          onClick={() => docInputRef.current?.click()}
                          className="inline-flex h-8 items-center gap-1.5 rounded-full border border-dashed border-border bg-transparent px-3.5 text-xs font-medium text-muted-foreground transition-colors hover:border-primary/45 hover:bg-accent/35 hover:text-primary"
                        >
                          {uploadingDoc ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" />
                          ) : (
                            <Paperclip className="h-3.5 w-3.5 text-primary/85" />
                          )}
                          <span>
                            {uploadingDoc
                              ? lang === 'en'
                                ? 'Parsing file...'
                                : '正在解析文档...'
                              : lang === 'en'
                                ? 'Add Reference (PDF / Word / MD)'
                                : '添加资料（PDF / Word / MD / TXT）'}
                          </span>
                        </button>
                      )}
                    </div>

                    <span className="hidden text-[11px] text-muted-foreground/65 sm:inline">
                      Ctrl + Enter {lang === 'en' ? 'to generate' : '快速开始'}
                    </span>
                  </div>
                </div>
              ) : (
                /* Tab 2: PPT Beautify / Import Dropzone */
                <div className="p-6">
                  <div className="mb-4 flex flex-wrap items-center justify-center gap-2">
                    <button
                      type="button"
                      onClick={() => setPptxImportMode('beautify')}
                      className={cn(
                        'rounded-full border px-4 py-1.5 text-xs font-semibold transition-colors',
                        pptxImportMode === 'beautify'
                          ? 'border-primary/30 bg-accent/80 text-primary'
                          : 'border-border/70 bg-transparent text-muted-foreground hover:bg-[var(--ui-hover)] hover:text-foreground'
                      )}
                    >
                      {lang === 'en' ? 'Import & AI Beautify Slides' : '导入原稿 · AI 焕新美化编辑'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setPptxImportMode('template')}
                      className={cn(
                        'rounded-full border px-4 py-1.5 text-xs font-semibold transition-colors',
                        pptxImportMode === 'template'
                          ? 'border-primary/30 bg-accent/80 text-primary'
                          : 'border-border/70 bg-transparent text-muted-foreground hover:bg-[var(--ui-hover)] hover:text-foreground'
                      )}
                    >
                      {lang === 'en' ? 'Save as Enterprise Template' : '导入为企业母版模板'}
                    </button>
                  </div>

                  <button
                    type="button"
                    disabled={importingPptx}
                    onClick={() => pptxInputRef.current?.click()}
                    className="flex w-full flex-col items-center justify-center gap-2.5 rounded-2xl border border-dashed border-[var(--ui-border-strong)] bg-background/55 px-6 py-10 text-center transition-colors hover:border-primary/60 hover:bg-accent/25 disabled:opacity-65"
                  >
                    <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-accent/80 text-primary">
                      {importingPptx ? (
                        <Loader2 className="h-6 w-6 animate-spin" />
                      ) : (
                        <Upload className="h-6 w-6" />
                      )}
                    </div>
                    <div className="text-sm font-semibold text-foreground">
                      {importingPptx
                        ? pptxImportProgress || t('home.importingPptx')
                        : pptxImportMode === 'template'
                          ? lang === 'en'
                            ? 'Click or drop a .pptx file to save as Enterprise Template'
                            : '点击或拖拽 .pptx 文件到此处，沉淀为企业模板与版式库'
                          : lang === 'en'
                            ? 'Click or drop a .pptx file to import & beautify'
                            : '点击或拖拽 .pptx 文件到此处，导入后一键 AI 美化与可视化编辑'}
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {lang === 'en'
                        ? `Supports .pptx up to ${MAX_PPTX_SIZE_MB}MB · Preserves text & visual structure`
                        : `支持 .pptx 格式（最大 ${MAX_PPTX_SIZE_MB}MB）· 完整保留内容并支持一键美化排版`}
                    </p>
                  </button>
                </div>
              )}

              {/* Bottom 3-Control Bar (Pangmen Signature Minimalism) */}
              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border/55 bg-[var(--ui-surface-solid)]/80 px-5 py-3.5">
                {/* Control 1 (Left): Design Style Picker Pill */}
                <button
                  type="button"
                  onClick={() => setStylePickerOpen(true)}
                  className="inline-flex h-10 max-w-[290px] items-center gap-2 rounded-full border border-border/80 bg-[var(--ui-surface-elevated)] px-4 text-xs font-semibold text-foreground shadow-[0_1px_2px_rgb(var(--ui-shadow-color)/0.04)] transition-all hover:border-primary/45 hover:bg-accent/35"
                >
                  <Palette className="h-4 w-4 shrink-0 text-primary" />
                  <span className="truncate">
                    {selectedStyle
                      ? selectedStyle.label
                      : autoMatchedStyle
                        ? lang === 'en'
                          ? `Auto · ${autoMatchedStyle.label}`
                          : `智能匹配 · ${autoMatchedStyle.label}`
                        : lang === 'en'
                          ? 'Design Style · Auto Match'
                          : '智能匹配风格'}
                  </span>
                </button>

                {/* Control 2 & 3 (Right): Compact Settings Popover (Tab 1 only) + Primary CTA */}
                <div className="flex items-center gap-2.5">
                  {activeTab === 'generate' && (
                    <Popover>
                      <PopoverTrigger asChild>
                        <button
                          type="button"
                          className="inline-flex h-10 items-center gap-2 rounded-full border border-border/80 bg-[var(--ui-surface-elevated)] px-4 text-xs font-medium text-foreground shadow-[0_1px_2px_rgb(var(--ui-shadow-color)/0.04)] transition-colors hover:border-[var(--ui-border-strong)] hover:bg-[var(--ui-hover)]"
                        >
                          <SlidersHorizontal className="h-3.5 w-3.5 text-primary" />
                          <span>
                            {pageCount} {lang === 'en' ? 'slides' : '页'} ·{' '}
                            {currentSlideSizePreset.label} · {getImagePolicyLabel(imagePolicy, lang)}
                          </span>
                        </button>
                      </PopoverTrigger>
                      <PopoverContent align="end" className="w-80 rounded-2xl p-4">
                        <div className="space-y-4">
                          {/* Page count */}
                          <div>
                            <div className="mb-2 flex items-center justify-between text-xs font-semibold text-foreground">
                              <span>{lang === 'en' ? 'Slide Count' : '目标页数'}</span>
                              <span className="text-primary">
                                {pageCount} {lang === 'en' ? 'pages' : '页'}
                              </span>
                            </div>
                            <div className="flex items-center gap-1.5">
                              {PAGE_COUNT_CHIPS.map((n) => (
                                <button
                                  key={n}
                                  type="button"
                                  onClick={() => setPageCount(n)}
                                  className={cn(
                                    'flex-1 rounded-full border py-1 text-xs font-medium transition-colors',
                                    pageCount === n
                                      ? 'border-primary bg-accent font-semibold text-primary'
                                      : 'border-border bg-card text-muted-foreground hover:text-foreground'
                                  )}
                                >
                                  {n}
                                </button>
                              ))}
                              <input
                                type="number"
                                min={1}
                                max={MAX_SLIDE_COUNT}
                                value={pageCount}
                                onChange={(e) =>
                                  setPageCount(
                                    Math.max(1, Math.min(MAX_SLIDE_COUNT, Number(e.target.value) || 1))
                                  )
                                }
                                className="h-7 w-14 rounded-full border border-border bg-card px-2 text-center text-xs outline-none focus:border-primary"
                              />
                            </div>
                          </div>

                          {/* Slide Ratio */}
                          <div>
                            <div className="mb-2 text-xs font-semibold text-foreground">
                              {lang === 'en' ? 'Canvas Ratio' : '画布比例'}
                            </div>
                            <div className="grid grid-cols-3 gap-1.5">
                              {SLIDE_SIZE_PRESETS.slice(0, 6).map((preset) => (
                                <button
                                  key={preset.id}
                                  type="button"
                                  onClick={() => setSlideSizeId(preset.id)}
                                  className={cn(
                                    'rounded-xl border px-2 py-1.5 text-[11px] font-medium transition-colors',
                                    slideSizeId === preset.id
                                      ? 'border-primary bg-accent font-semibold text-primary'
                                      : 'border-border bg-card text-muted-foreground hover:text-foreground'
                                  )}
                                >
                                  {preset.label}
                                </button>
                              ))}
                            </div>
                          </div>

                          {/* Image Policy (3 explicit choices matching 'none' default) */}
                          <div>
                            <div className="mb-2 text-xs font-semibold text-foreground">
                              {lang === 'en' ? 'Image Policy' : '配图方式'}
                            </div>
                            <div className="grid grid-cols-3 gap-1.5">
                              {(
                                [
                                  {
                                    id: 'none' as const,
                                    zh: '纯版式',
                                    en: 'Pure Layout',
                                    hint: lang === 'en' ? 'Text, charts & SVG' : '文字、图表与图示'
                                  },
                                  {
                                    id: 'placeholder' as const,
                                    zh: '图片占位',
                                    en: 'Placeholder',
                                    hint: lang === 'en' ? 'Reserve image slots' : '预留位置稍后替换'
                                  },
                                  {
                                    id: 'ai' as const,
                                    zh: 'AI 配图',
                                    en: 'AI Images',
                                    hint: lang === 'en' ? 'Generate visuals' : '按页自动生成插图'
                                  }
                                ] as const
                              ).map((opt) => (
                                <button
                                  key={opt.id}
                                  type="button"
                                  title={opt.hint}
                                  onClick={() => setImagePolicy(opt.id)}
                                  className={cn(
                                    'rounded-xl border px-2 py-1.5 text-[11px] font-medium transition-colors',
                                    imagePolicy === opt.id
                                      ? 'border-primary bg-accent font-semibold text-primary'
                                      : 'border-border bg-card text-muted-foreground hover:text-foreground'
                                  )}
                                >
                                  {lang === 'en' ? opt.en : opt.zh}
                                </button>
                              ))}
                            </div>
                          </div>

                          {/* Advanced preferences tucked neatly inside disclosure */}
                          <details className="group border-t border-border/70 pt-2.5">
                            <summary className="flex cursor-pointer list-none items-center justify-between text-xs font-medium text-muted-foreground hover:text-foreground">
                              <span>{lang === 'en' ? 'Advanced preferences' : '高级偏好（叙事 / 并发）'}</span>
                              <ChevronDown className="h-3.5 w-3.5 transition-transform group-open:rotate-180" />
                            </summary>
                            <div className="mt-3 space-y-3">
                              <div>
                                <div className="mb-1.5 text-[11px] font-semibold text-muted-foreground">
                                  {lang === 'en' ? 'Default Narrative' : '默认叙事模式'}
                                </div>
                                <div className="grid grid-cols-3 gap-1.5">
                                  {(
                                    [
                                      { id: 'auto', zh: '智能匹配', en: 'Auto' },
                                      { id: 'pyramid', zh: '金字塔', en: 'Pyramid' },
                                      { id: 'narrative', zh: '叙事弧', en: 'Story' },
                                      { id: 'instructional', zh: '教学拆解', en: 'Teach' },
                                      { id: 'showcase', zh: '展演发布', en: 'Showcase' },
                                      { id: 'briefing', zh: '精炼简报', en: 'Brief' }
                                    ] as const
                                  ).map((mode) => (
                                    <button
                                      key={mode.id}
                                      type="button"
                                      onClick={() => handleQuickNarrativeChange(mode.id)}
                                      className={cn(
                                        'rounded-xl border px-2 py-1 text-[11px] font-medium transition-colors',
                                        rules.narrativeMode === mode.id
                                          ? 'border-primary bg-accent font-semibold text-primary'
                                          : 'border-border bg-card text-muted-foreground hover:text-foreground'
                                      )}
                                    >
                                      {lang === 'en' ? mode.en : mode.zh}
                                    </button>
                                  ))}
                                </div>
                              </div>
                              <div>
                                <div className="mb-1.5 text-[11px] font-semibold text-muted-foreground">
                                  {lang === 'en' ? 'Default Concurrency' : '默认并发速度'}
                                </div>
                                <div className="grid grid-cols-4 gap-1.5">
                                  {(
                                    [
                                      { id: 'auto', zh: '智能3路', en: '3x' },
                                      { id: 'parallel', zh: '高速4路', en: '4x' },
                                      { id: 'turbo', zh: '极速6路', en: '6x' },
                                      { id: 'serial', zh: '逐页1路', en: '1x' }
                                    ] as const
                                  ).map((opt) => (
                                    <button
                                      key={opt.id}
                                      type="button"
                                      onClick={() => handleQuickConcurrencyChange(opt.id)}
                                      className={cn(
                                        'rounded-xl border px-1.5 py-1 text-[11px] font-medium transition-colors',
                                        currentConcurrency === opt.id
                                          ? 'border-primary bg-accent font-semibold text-primary'
                                          : 'border-border bg-card text-muted-foreground hover:text-foreground'
                                      )}
                                    >
                                      {lang === 'en' ? opt.en : opt.zh}
                                    </button>
                                  ))}
                                </div>
                              </div>
                            </div>
                          </details>

                          {/* Unified Rules & Advanced Create Links */}
                          <div className="space-y-1 border-t border-border/70 pt-2.5 text-xs">
                            <Link
                              to="/rules"
                              className="flex items-center justify-between rounded-xl px-2.5 py-1.5 font-medium text-primary hover:bg-accent/55"
                            >
                              <span className="flex items-center gap-1.5">
                                <ShieldCheck className="h-3.5 w-3.5" />
                                {lang === 'en'
                                  ? `Unified Rules (${activeBanCount}/7 active)`
                                  : `统一创作规则设置（${activeBanCount} 项防陋习已启用）`}
                              </span>
                              <ChevronRight className="h-3.5 w-3.5" />
                            </Link>
                            <Link
                              to="/create/session"
                              className="flex items-center justify-between rounded-xl px-2.5 py-1.5 text-muted-foreground hover:bg-[var(--ui-hover)] hover:text-foreground"
                            >
                              <span className="flex items-center gap-1.5">
                                <Settings2 className="h-3.5 w-3.5" />
                                {lang === 'en' ? 'Open Advanced Form' : '打开高级精细表单'}
                              </span>
                              <ChevronRight className="h-3.5 w-3.5" />
                            </Link>
                          </div>
                        </div>
                      </PopoverContent>
                    </Popover>
                  )}

                  {activeTab === 'generate' ? (
                    <button
                      type="button"
                      disabled={submitting || uploadingDoc}
                      onClick={() => void handleStartGenerate()}
                      className="inline-flex h-11 items-center gap-2 rounded-full bg-primary px-6 text-sm font-semibold text-primary-foreground shadow-[0_6px_16px_-4px_rgb(var(--ui-shadow-color)/0.28),inset_0_1px_0_rgb(255_255_255/0.18)] transition-all hover:-translate-y-[0.5px] hover:bg-[var(--ui-action-hover)] hover:shadow-[0_10px_22px_-6px_rgb(var(--ui-shadow-color)/0.32)] disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      {submitting ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <Wand2 className="h-4 w-4" />
                      )}
                      <span>
                        {submitting
                          ? lang === 'en'
                            ? 'Creating...'
                            : '正在启动...'
                          : lang === 'en'
                            ? 'Create PPT'
                            : '开始制作'}
                      </span>
                      {!submitting && <ArrowRight className="h-4 w-4" />}
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={importingPptx}
                      onClick={() => pptxInputRef.current?.click()}
                      className="inline-flex h-11 items-center gap-2 rounded-full bg-primary px-6 text-sm font-semibold text-primary-foreground shadow-[0_6px_16px_-4px_rgb(var(--ui-shadow-color)/0.28),inset_0_1px_0_rgb(255_255_255/0.18)] transition-all hover:-translate-y-[0.5px] hover:bg-[var(--ui-action-hover)] disabled:opacity-60"
                    >
                      {importingPptx ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <FileUp className="h-4 w-4" />
                      )}
                      <span>
                        {lang === 'en' ? 'Choose PPTX File' : '选择 PPTX 文件'}
                      </span>
                    </button>
                  )}
                </div>
              </div>
            </div>

            {/* Quick Scene Examples cleanly positioned BELOW the creation card */}
            {activeTab === 'generate' && (
              <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                {EXAMPLE_PROMPTS[lang].map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    onClick={() => handleApplyExamplePrompt(prompt)}
                    className="rounded-full border border-border/70 bg-[var(--ui-surface-elevated)]/85 px-3.5 py-1.5 text-xs text-muted-foreground transition-colors hover:border-primary/40 hover:bg-accent/35 hover:text-primary"
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </section>

      {/* 2. Pangmen-Style Adaptive Style Showcase Gallery */}
      <section className="mx-auto w-full max-w-[1320px] px-5 py-10 sm:px-8">
        <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex items-center gap-2.5">
              <h2 className="text-[20px] font-bold tracking-[-0.015em] text-foreground">
                {lang === 'en' ? 'Design Styles' : '精选设计风格'}
              </h2>
              {styles.length > 0 && (
                <span className="rounded-full border border-border/75 bg-[var(--ui-surface-elevated)] px-2.5 py-0.5 text-xs font-semibold text-muted-foreground">
                  {styles.length} {lang === 'en' ? 'styles' : '套'}
                </span>
              )}
            </div>
            <p className="mt-1 text-xs text-muted-foreground/90">
              {lang === 'en'
                ? 'Click any card to preview multi-slide layouts, or pick one to style your presentation.'
                : '点击任意卡片预览整套风格示例，或一键选用'}
            </p>
          </div>

          <div className="flex items-center gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
              <input
                type="text"
                value={galleryQuery}
                onChange={(e) => setGalleryQuery(e.target.value)}
                placeholder={lang === 'en' ? 'Filter styles...' : '搜索风格...'}
                className="h-9 w-48 rounded-full border border-border/80 bg-[var(--ui-surface-elevated)] pl-8 pr-3 text-xs text-foreground shadow-[0_1px_2px_rgb(var(--ui-shadow-color)/0.03)] outline-none transition-colors focus:border-primary/60 sm:w-56"
              />
            </div>
            <Link
              to="/styles"
              className="inline-flex h-9 items-center gap-1 rounded-full border border-border/80 bg-[var(--ui-surface-elevated)] px-3.5 text-xs font-medium text-foreground shadow-[0_1px_2px_rgb(var(--ui-shadow-color)/0.03)] transition-colors hover:border-[var(--ui-border-strong)] hover:bg-[var(--ui-hover)]"
            >
              {lang === 'en' ? 'Manage All' : '全部管理'}
              <ChevronRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        </div>

        {/* Category Filter Pills */}
        <div className="mb-6 flex items-center gap-2 overflow-x-auto pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {[
            { id: '__all__', label: lang === 'en' ? 'All Styles' : '全部风格' },
            { id: '__fav__', label: lang === 'en' ? 'Favorites' : '我的收藏' },
            ...galleryCategories.map((tag) => ({ id: tag, label: tag }))
          ].map((cat) => (
            <button
              key={cat.id}
              type="button"
              onClick={() => setGalleryCategory(cat.id)}
              className={cn(
                'shrink-0 rounded-full border px-3.5 py-1.5 text-xs font-medium transition-all',
                galleryCategory === cat.id
                  ? 'border-primary bg-primary text-primary-foreground shadow-[0_3px_10px_-2px_rgb(var(--ui-shadow-color)/0.22)]'
                  : 'border-border/75 bg-[var(--ui-surface-elevated)] text-muted-foreground hover:border-[var(--ui-border-strong)] hover:bg-[var(--ui-hover)] hover:text-foreground'
              )}
            >
              {cat.label}
            </button>
          ))}
        </div>

        {/* Adaptive Style Gallery Grid */}
        {visibleGalleryStyles.length === 0 && !showUploadTemplateTile ? (
          <div className="flex flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-border/80 bg-[var(--ui-surface-elevated)]/60 py-16 text-center">
            <Palette className="h-7 w-7 text-muted-foreground/60" />
            <p className="text-sm font-medium text-foreground">
              {galleryCategory === '__fav__'
                ? lang === 'en'
                  ? 'No favorite styles yet'
                  : '还没有收藏的设计风格'
                : lang === 'en'
                  ? 'No matching styles found'
                  : '没有找到匹配的设计风格'}
            </p>
            <p className="text-xs text-muted-foreground">
              {galleryCategory === '__fav__'
                ? lang === 'en'
                  ? 'Click the star icon on any style card to save it here.'
                  : '点击任意风格卡片右下角的星标即可加入收藏。'
                : lang === 'en'
                  ? 'Try clearing your search keyword or switching category.'
                  : '尝试清空搜索关键词或切换其他场景分类。'}
            </p>
            {(galleryQuery || galleryCategory !== '__all__') && (
              <button
                type="button"
                onClick={() => {
                  setGalleryQuery('')
                  setGalleryCategory('__all__')
                }}
                className="mt-2 rounded-full border border-border bg-[var(--ui-surface-elevated)] px-4 py-1.5 text-xs font-medium text-foreground hover:border-primary hover:text-primary"
              >
                {lang === 'en' ? 'Reset filters' : '查看全部风格'}
              </button>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-[repeat(auto-fill,minmax(272px,1fr))] gap-5">
            {/* First Card: + Upload Enterprise Template (shown only on unfiltered All view) */}
            {showUploadTemplateTile && (
              <button
                type="button"
                onClick={() => templatePptxInputRef.current?.click()}
                className="group flex h-full min-h-[212px] flex-col items-center justify-center gap-3 rounded-2xl border border-dashed border-[var(--ui-border-strong)]/85 bg-[var(--ui-surface-elevated)]/65 p-6 text-center transition-all duration-200 hover:-translate-y-0.5 hover:border-primary/65 hover:bg-accent/25 hover:shadow-[0_14px_30px_-10px_rgb(var(--ui-shadow-color)/0.12)]"
              >
                <div className="flex h-11 w-11 items-center justify-center rounded-2xl border border-primary/15 bg-[var(--ui-surface-elevated)] text-primary shadow-[0_2px_8px_rgb(var(--ui-shadow-color)/0.06)] transition-transform duration-200 group-hover:scale-105">
                  <Plus className="h-5 w-5" />
                </div>
                <div>
                  <p className="text-sm font-semibold text-foreground">
                    {lang === 'en' ? 'Upload Enterprise Template' : '上传企业模板'}
                  </p>
                  <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                    {lang === 'en'
                      ? 'Import .pptx brand deck to lock layout & brand DNA'
                      : '上传 .pptx 企业母版，锁定品牌版式规范'}
                  </p>
                </div>
                <span className="inline-flex items-center gap-1.5 rounded-full border border-primary/20 bg-[var(--ui-surface-elevated)] px-3 py-1 text-[11px] font-semibold text-primary">
                  <LayoutTemplate className="h-3 w-3" />
                  {lang === 'en' ? 'Import .PPTX' : '导入 PPTX 模板'}
                </span>
              </button>
            )}

            {/* Style Cards */}
            {visibleGalleryStyles.map((style) => {
              const isSelected = selectedStyleId === style.id
              const isFav = style.favoriteAt != null
              return (
                <div
                  key={style.id}
                  className={cn(
                    'group flex flex-col overflow-hidden rounded-2xl border bg-[var(--ui-surface-elevated)] shadow-[0_1px_2px_rgb(var(--ui-shadow-color)/0.04),0_6px_18px_-6px_rgb(var(--ui-shadow-color)/0.06)] transition-all duration-200 hover:-translate-y-0.5 hover:border-[var(--ui-border-strong)] hover:shadow-[0_14px_30px_-10px_rgb(var(--ui-shadow-color)/0.12)]',
                    isSelected ? 'border-primary ring-2 ring-primary/20' : 'border-border/75'
                  )}
                >
                  <div
                    className="relative aspect-video w-full cursor-pointer overflow-hidden border-b border-border/45 bg-[var(--ui-surface-muted)]"
                    onClick={() => setPreviewStyle(style)}
                  >
                    <StylePreviewThumbnail style={style} />

                    {isSelected && (
                      <span className="absolute left-2.5 top-2.5 inline-flex items-center gap-1 rounded-full bg-primary px-2.5 py-0.5 text-[10px] font-semibold text-primary-foreground shadow-sm">
                        <Check className="h-3 w-3" />
                        {lang === 'en' ? 'Selected' : '已选用'}
                      </span>
                    )}

                    <StyleBadgePill style={style} className="absolute right-2.5 top-2.5" />

                    {/* Focus-accessible + Hover Bottom-Up Overlay */}
                    <div className="absolute inset-0 flex items-end justify-center gap-2 bg-gradient-to-t from-black/60 via-black/15 to-transparent pb-3.5 opacity-0 transition-opacity duration-200 group-hover:opacity-100 group-focus-within:opacity-100">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation()
                          setPreviewStyle(style)
                        }}
                        className="inline-flex h-8 items-center gap-1.5 rounded-full bg-white/92 px-3.5 text-xs font-medium text-neutral-900 shadow-sm backdrop-blur-md transition-transform hover:scale-[1.02] hover:bg-white"
                      >
                        <Eye className="h-3.5 w-3.5" />
                        {lang === 'en' ? 'Preview' : '预览'}
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation()
                          handleSelectStyleAndScrollUp(style)
                        }}
                        className="inline-flex h-8 items-center gap-1 rounded-full bg-primary px-3.5 text-xs font-semibold text-primary-foreground shadow-sm transition-transform hover:scale-[1.02] hover:bg-[var(--ui-action-hover)]"
                      >
                        {lang === 'en' ? 'Use Style' : '使用风格'}
                      </button>
                    </div>
                  </div>

                  <div className="flex items-start justify-between gap-2 px-3.5 py-3">
                    <div className="min-w-0">
                      <h3 className="truncate text-[13.5px] font-semibold text-foreground">
                        {style.label}
                      </h3>
                      <p className="mt-0.5 line-clamp-1 text-xs text-muted-foreground/90">
                        {style.description}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleToggleFavorite(style)}
                      className="shrink-0 rounded-full p-1 text-muted-foreground/75 transition-colors hover:bg-[var(--ui-hover)] hover:text-primary"
                      aria-label="Favorite style"
                    >
                      <Star className={cn('h-4 w-4', isFav && 'fill-primary text-primary')} />
                    </button>
                  </div>
                </div>
              )
            })}
          </div>
        )}

        {!showAllStyles && filteredGalleryStyles.length > 39 && (
          <div className="mt-8 flex justify-center">
            <button
              type="button"
              onClick={() => setShowAllStyles(true)}
              className="inline-flex h-10 items-center gap-2 rounded-full border border-border bg-[var(--ui-surface-elevated)] px-6 text-xs font-semibold text-foreground shadow-sm transition-colors hover:border-primary hover:text-primary"
            >
              {lang === 'en'
                ? `Show All ${filteredGalleryStyles.length} Styles`
                : `展开查看全部 ${filteredGalleryStyles.length} 套风格`}
              <ChevronDown className="h-4 w-4" />
            </button>
          </div>
        )}
      </section>

      {/* Hidden File Inputs */}
      <input
        ref={docInputRef}
        type="file"
        accept=".pdf,.md,.txt,.text,.csv,.docx"
        multiple={false}
        className="hidden"
        onChange={(e) => void handleAttachDocumentFiles(e.target.files)}
      />
      <input
        ref={pptxInputRef}
        type="file"
        accept=".pptx"
        multiple={false}
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0]
          if (pptxInputRef.current) pptxInputRef.current.value = ''
          if (f) void handleImportPptxFile(f, pptxImportMode)
        }}
      />
      <input
        ref={templatePptxInputRef}
        type="file"
        accept=".pptx"
        multiple={false}
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0]
          if (templatePptxInputRef.current) templatePptxInputRef.current.value = ''
          if (f) void handleImportPptxFile(f, 'template')
        }}
      />

      {/* Modals */}
      <StylePickerModal
        open={stylePickerOpen}
        lang={lang}
        styles={styles}
        selectedStyleId={selectedStyleId}
        recommendations={recommendations}
        recommending={recommending}
        canRecommend={Boolean(inputText.trim() || attachedFile)}
        onRecommend={() => void handleRecommendStyles()}
        onSelect={(id) => setSelectedStyleId(id)}
        onPreview={(style) => setPreviewStyle(style)}
        onToggleFavorite={(style) => void handleToggleFavorite(style)}
        onClose={() => setStylePickerOpen(false)}
      />
      <StylePreviewModal
        style={previewStyle}
        lang={lang}
        onClose={() => setPreviewStyle(null)}
        onUse={(style) => handleSelectStyleAndScrollUp(style)}
        onToggleFavorite={(style) => void handleToggleFavorite(style)}
      />
    </div>
  )
}

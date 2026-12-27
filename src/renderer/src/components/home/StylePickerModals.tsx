import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Eye,
  LayoutGrid,
  Loader2,
  Palette,
  Search,
  Sparkles,
  Star,
  Wand2,
  X
} from 'lucide-react'
import { localAssetUrl } from '@shared/local-asset'
import { cn } from '@renderer/lib/utils'
import { parseStyleCases } from '@renderer/lib/style-case'
import {
  filterStyleCatalog,
  getStyleBadge,
  getStyleCategoryTabs,
  sortStylesFeaturedFirst
} from '@renderer/hooks/useStyleCatalog'
import { useLiveScaledPreview } from '@renderer/hooks/useLiveScaledPreview'
import type { StyleListItem } from '@renderer/lib/ipc/types'

export function StyleBadgePill({
  style,
  className
}: {
  style: Pick<StyleListItem, 'aliases' | 'category' | 'label'>
  className?: string
}): React.JSX.Element | null {
  const badge = getStyleBadge(style)
  if (!badge) return null
  const toneClass =
    badge.tone === 'hot'
      ? 'bg-[#EA580C] text-white shadow-[0_2px_8px_rgba(234,88,12,0.32)]'
      : badge.tone === 'noimg'
        ? 'bg-[#0F172A]/90 text-white backdrop-blur-sm'
        : badge.tone === 'brand'
          ? 'bg-[#1F2937]/88 text-white backdrop-blur-sm'
          : 'bg-primary text-primary-foreground shadow-sm'
  return (
    <span
      className={cn(
        'inline-flex items-center rounded-md px-2 py-0.5 text-[10px] font-semibold tracking-wide',
        toneClass,
        className
      )}
    >
      {badge.label}
    </span>
  )
}

export interface StyleRecommendationItem {
  styleId: string
  reason: string
}

function StyleFallbackTile({ label }: { label: string }): React.JSX.Element {
  return (
    <div className="flex h-full w-full flex-col items-center justify-center gap-1.5 bg-[linear-gradient(135deg,var(--ui-surface-muted),var(--ui-selected))] px-4 text-center">
      <Palette className="h-6 w-6 text-primary/70" />
      <span className="line-clamp-1 text-xs font-semibold text-foreground">{label}</span>
    </div>
  )
}

const MAX_CONCURRENT_STYLE_IFRAMES = 16
const activeStyleIframeIds = new Set<string>()
const iframeSlotListeners = new Set<() => void>()

function notifyIframeSlotListeners(): void {
  for (const listener of iframeSlotListeners) listener()
}

function useLiveIframeSlot(slotId: string, wanted: boolean): boolean {
  const [granted, setGranted] = useState(false)

  useEffect(() => {
    if (!wanted) {
      if (activeStyleIframeIds.delete(slotId)) {
        notifyIframeSlotListeners()
      }
      setGranted(false)
      return
    }
    const tryAcquire = (): void => {
      if (activeStyleIframeIds.has(slotId)) {
        setGranted(true)
        return
      }
      if (activeStyleIframeIds.size < MAX_CONCURRENT_STYLE_IFRAMES) {
        activeStyleIframeIds.add(slotId)
        setGranted(true)
      }
    }
    tryAcquire()
    iframeSlotListeners.add(tryAcquire)
    return () => {
      iframeSlotListeners.delete(tryAcquire)
      if (activeStyleIframeIds.delete(slotId)) {
        notifyIframeSlotListeners()
      }
    }
  }, [slotId, wanted])

  return granted
}

export function StylePreviewThumbnail({
  style,
  allowLiveIframe = true
}: {
  style: StyleListItem
  allowLiveIframe?: boolean
}): React.JSX.Element {
  const [imageError, setImageError] = useState(false)
  const [iframeLoaded, setIframeLoaded] = useState(false)

  useEffect(() => {
    setImageError(false)
    setIframeLoaded(false)
  }, [style.id, style.thumbnailPath])

  const shouldUseLiveIframe =
    allowLiveIframe &&
    (!style.thumbnailPath || imageError) &&
    Boolean(style.previewPath) &&
    import.meta.env.MODE !== 'test'

  const { containerRef, isVisible, scale } = useLiveScaledPreview({
    enabled: shouldUseLiveIframe,
    intrinsicWidth: 1600,
    intrinsicHeight: 900,
    rootMargin: '160px',
    fit: 'width'
  })

  const slotGranted = useLiveIframeSlot(
    `style-thumb:${style.id}`,
    shouldUseLiveIframe && isVisible
  )

  if (style.thumbnailPath && !imageError) {
    return (
      <img
        src={localAssetUrl(style.thumbnailPath)}
        alt={style.label}
        loading="lazy"
        decoding="async"
        onError={() => setImageError(true)}
        className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
      />
    )
  }

  if (shouldUseLiveIframe && style.previewPath) {
    return (
      <div
        ref={containerRef}
        className="relative h-full w-full overflow-hidden bg-[var(--ui-surface-muted)]"
      >
        {!iframeLoaded && <StyleFallbackTile label={style.label} />}
        {isVisible && slotGranted ? (
          <iframe
            src={localAssetUrl(style.previewPath)}
            title={style.label}
            sandbox=""
            tabIndex={-1}
            onLoad={() => setIframeLoaded(true)}
            className={cn(
              'pointer-events-none absolute left-0 top-0 h-[900px] w-[1600px] origin-top-left border-0 bg-white transition-opacity duration-200',
              iframeLoaded ? 'opacity-100' : 'opacity-0'
            )}
            style={{ transform: `scale(${scale})` }}
          />
        ) : null}
      </div>
    )
  }

  return <StyleFallbackTile label={style.label} />
}

const MULTI_SLIDE_VIEWS = [
  { id: 'cover', hash: '#slide-1', zh: '01 封面', en: '01 Cover' },
  { id: 'toc', hash: '#slide-2', zh: '02 目录', en: '02 TOC' },
  { id: 'divider', hash: '#slide-3', zh: '03 过渡页', en: '03 Section' },
  { id: 'data', hash: '#slide-4', zh: '04 数据图表', en: '04 Data' },
  { id: 'layout', hash: '#slide-5', zh: '05 核心版式', en: '05 Layout' },
  { id: 'overview', hash: '', zh: '全套总览', en: 'Overview' }
] as const

export function StylePreviewModal({
  style,
  lang,
  onClose,
  onUse,
  onToggleFavorite
}: {
  style: StyleListItem | null
  lang: 'zh' | 'en'
  onClose: () => void
  onUse: (style: StyleListItem) => void
  onToggleFavorite?: (style: StyleListItem) => void
}): React.JSX.Element | null {
  const [viewIndex, setViewIndex] = useState(0)
  const [iframeReady, setIframeReady] = useState(false)

  const supportsMultiSlide = Boolean(
    style && style.source === 'builtin' && style.previewPath && import.meta.env.MODE !== 'test'
  )

  useEffect(() => {
    setViewIndex(0)
    setIframeReady(false)
  }, [style?.id])

  const handlePrev = useCallback((): void => {
    setViewIndex((prev) => (prev - 1 + MULTI_SLIDE_VIEWS.length) % MULTI_SLIDE_VIEWS.length)
  }, [])

  const handleNext = useCallback((): void => {
    setViewIndex((prev) => (prev + 1) % MULTI_SLIDE_VIEWS.length)
  }, [])

  useEffect(() => {
    if (!style) return
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        onClose()
      } else if (supportsMultiSlide && event.key === 'ArrowLeft') {
        event.preventDefault()
        handlePrev()
      } else if (supportsMultiSlide && event.key === 'ArrowRight') {
        event.preventDefault()
        handleNext()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [handleNext, handlePrev, onClose, style, supportsMultiSlide])

  const { containerRef, scale } = useLiveScaledPreview({
    enabled: Boolean(style && supportsMultiSlide),
    intrinsicWidth: 1600,
    intrinsicHeight: 900,
    rootMargin: '200px',
    fit: 'width'
  })

  if (!style) return null
  const cases = parseStyleCases(style.styleCase)
  const isFav = style.favoriteAt != null
  const activeView = MULTI_SLIDE_VIEWS[viewIndex] || MULTI_SLIDE_VIEWS[0]
  const liveIframeSrc =
    supportsMultiSlide && style.previewPath
      ? `${localAssetUrl(style.previewPath)}${activeView.hash}`
      : ''

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--ui-overlay)] p-4 backdrop-blur-[3px]"
      onClick={onClose}
    >
      <div
        className="flex max-h-[94vh] w-full max-w-5xl flex-col overflow-hidden rounded-[22px] border border-border/90 bg-[var(--ui-surface-elevated)] shadow-[0_28px_70px_-18px_rgb(var(--ui-shadow-color)/0.32)]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-4 border-b border-border/65 bg-[var(--ui-surface-elevated)]/95 px-6 py-4 backdrop-blur-md">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="truncate text-lg font-bold tracking-[-0.01em] text-foreground">
                {style.label}
              </h3>
              <StyleBadgePill style={style} />
              {cases.slice(0, 3).map((tag) => (
                <span
                  key={tag}
                  className="rounded-full border border-border/70 bg-[var(--ui-surface-muted)] px-2.5 py-0.5 text-[11px] font-medium text-muted-foreground"
                >
                  {tag}
                </span>
              ))}
            </div>
            {style.description && (
              <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">{style.description}</p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-border/80 text-muted-foreground transition-colors hover:bg-[var(--ui-hover)] hover:text-foreground"
            aria-label="Close"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* 16:9 Stage + Multi-Slide Filmstrip */}
        <div className="flex-1 overflow-auto bg-[var(--ui-surface-muted)]/45 px-6 py-5">
          <div className="relative mx-auto w-full max-w-[880px]">
            <div
              ref={containerRef}
              className="relative aspect-video w-full overflow-hidden rounded-xl bg-white ring-1 ring-black/[0.08] shadow-[0_20px_50px_-14px_rgb(var(--ui-shadow-color)/0.22)]"
            >
              {supportsMultiSlide && liveIframeSrc ? (
                <>
                  {!iframeReady && <StyleFallbackTile label={style.label} />}
                  <iframe
                    src={liveIframeSrc}
                    title={`${style.label} - ${activeView.zh}`}
                    sandbox=""
                    tabIndex={-1}
                    onLoad={() => setIframeReady(true)}
                    className={cn(
                      'pointer-events-none absolute left-0 top-0 h-[900px] w-[1600px] origin-top-left border-0 bg-white transition-opacity duration-150',
                      iframeReady ? 'opacity-100' : 'opacity-0'
                    )}
                    style={{ transform: `scale(${scale})` }}
                  />
                </>
              ) : (
                <StylePreviewThumbnail style={style} allowLiveIframe />
              )}

              {supportsMultiSlide && (
                <>
                  <button
                    type="button"
                    onClick={handlePrev}
                    aria-label={lang === 'en' ? 'Previous slide' : '上一页示例'}
                    className="absolute left-3 top-1/2 z-10 inline-flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full border border-black/10 bg-white/90 text-neutral-800 shadow-md backdrop-blur-md transition-all hover:scale-105 hover:bg-white"
                  >
                    <ChevronLeft className="h-5 w-5" />
                  </button>
                  <button
                    type="button"
                    onClick={handleNext}
                    aria-label={lang === 'en' ? 'Next slide' : '下一页示例'}
                    className="absolute right-3 top-1/2 z-10 inline-flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full border border-black/10 bg-white/90 text-neutral-800 shadow-md backdrop-blur-md transition-all hover:scale-105 hover:bg-white"
                  >
                    <ChevronRight className="h-5 w-5" />
                  </button>
                </>
              )}
            </div>

            {/* Pangmen-style multi-page filmstrip switcher */}
            {supportsMultiSlide && (
              <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                {MULTI_SLIDE_VIEWS.map((view, idx) => {
                  const active = idx === viewIndex
                  return (
                    <button
                      key={view.id}
                      type="button"
                      onClick={() => setViewIndex(idx)}
                      className={cn(
                        'inline-flex h-8 items-center gap-1.5 rounded-full border px-3.5 text-xs font-medium transition-all',
                        active
                          ? 'border-primary bg-primary text-primary-foreground shadow-[0_3px_10px_-2px_rgb(var(--ui-shadow-color)/0.25)]'
                          : 'border-border/80 bg-[var(--ui-surface-elevated)] text-muted-foreground hover:border-primary/45 hover:text-foreground'
                      )}
                    >
                      {view.id === 'overview' && <LayoutGrid className="h-3.5 w-3.5" />}
                      {lang === 'en' ? view.en : view.zh}
                    </button>
                  )
                })}
              </div>
            )}
          </div>
        </div>

        {/* Footer Actions */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border/65 bg-[var(--ui-surface-elevated)] px-6 py-4">
          <div className="flex items-center gap-3">
            {supportsMultiSlide && (
              <span className="rounded-full border border-border/75 bg-[var(--ui-surface-muted)] px-2.5 py-1 text-xs font-semibold tabular-nums text-foreground">
                {viewIndex + 1} / {MULTI_SLIDE_VIEWS.length}{' '}
                <span className="font-normal text-muted-foreground">
                  {lang === 'en' ? 'Slides' : '风格示例'}
                </span>
              </span>
            )}
            {onToggleFavorite && (
              <button
                type="button"
                onClick={() => onToggleFavorite(style)}
                className={cn(
                  'inline-flex h-9 items-center gap-1.5 rounded-full border px-3.5 text-xs font-medium transition-colors',
                  isFav
                    ? 'border-primary/40 bg-accent text-primary'
                    : 'border-border bg-card text-muted-foreground hover:text-foreground'
                )}
              >
                <Star className={cn('h-3.5 w-3.5', isFav && 'fill-primary text-primary')} />
                {isFav
                  ? lang === 'en'
                    ? 'Favorited'
                    : '已收藏'
                  : lang === 'en'
                    ? 'Favorite'
                    : '收藏风格'}
              </button>
            )}
            <span className="hidden text-xs text-muted-foreground sm:inline">
              {lang === 'en'
                ? 'Automatically follows Amy-PPT Unified Anti-Habit Rules'
                : '自动服从 Amy-PPT 全局统一规则（零底部小字 · 零标题下小字）'}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="h-9 rounded-full border border-border bg-card px-4 text-xs font-medium text-foreground hover:bg-[var(--ui-hover)]"
            >
              {lang === 'en' ? 'Cancel' : '关闭'}
            </button>
            <button
              type="button"
              onClick={() => {
                onUse(style)
                onClose()
              }}
              className="inline-flex h-9 items-center gap-1.5 rounded-full bg-primary px-5 text-xs font-semibold text-primary-foreground shadow-[0_6px_16px_rgb(var(--ui-shadow-color)/0.2)] transition-colors hover:bg-[var(--ui-action-hover)]"
            >
              <Check className="h-3.5 w-3.5" />
              {lang === 'en' ? 'Use This Style' : '使用此风格'}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

export function StylePickerModal({
  open,
  lang,
  styles,
  selectedStyleId,
  recommendations,
  recommending,
  canRecommend,
  onRecommend,
  onSelect,
  onPreview,
  onToggleFavorite,
  onClose
}: {
  open: boolean
  lang: 'zh' | 'en'
  styles: StyleListItem[]
  selectedStyleId: string | null
  recommendations: StyleRecommendationItem[]
  recommending: boolean
  canRecommend: boolean
  onRecommend: () => void
  onSelect: (styleId: string | null) => void
  onPreview: (style: StyleListItem) => void
  onToggleFavorite: (style: StyleListItem) => void
  onClose: () => void
}): React.JSX.Element | null {
  const [query, setQuery] = useState('')
  const [activeCategory, setActiveCategory] = useState('__all__')

  const categoryTags = useMemo(() => getStyleCategoryTabs(styles, 12), [styles])

  const recommendMap = useMemo(
    () => new Map(recommendations.map((item) => [item.styleId, item.reason])),
    [recommendations]
  )

  const filteredStyles = useMemo(() => {
    const list = sortStylesFeaturedFirst(
      filterStyleCatalog(styles, {
        query,
        styleCase: activeCategory,
        favoriteOnly: activeCategory === '__fav__'
      })
    )
    if (recommendMap.size > 0) {
      return [...list].sort((a, b) => {
        const aRec = recommendMap.has(a.id) ? 1 : 0
        const bRec = recommendMap.has(b.id) ? 1 : 0
        return bRec - aRec
      })
    }
    return list
  }, [activeCategory, query, recommendMap, styles])

  if (!open) return null

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--ui-overlay)] p-4 backdrop-blur-[3px]"
      onClick={onClose}
    >
      <div
        className="flex h-[84vh] w-full max-w-5xl flex-col overflow-hidden rounded-[22px] border border-border/90 bg-[var(--ui-surface-elevated)] shadow-[0_28px_70px_-18px_rgb(var(--ui-shadow-color)/0.32)]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/65 bg-[var(--ui-surface-elevated)]/95 px-6 py-4 backdrop-blur-md">
          <div className="flex items-center gap-2.5">
            <Palette className="h-5 w-5 text-primary" />
            <h3 className="text-[17px] font-bold tracking-[-0.01em] text-foreground">
              {lang === 'en' ? 'Choose Design Style' : '选择设计风格'}
            </h3>
            <span className="rounded-full border border-border/70 bg-[var(--ui-surface-muted)] px-2.5 py-0.5 text-xs font-medium text-muted-foreground">
              {styles.length} {lang === 'en' ? 'styles' : '套'}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* AI Recommend Button */}
            <button
              type="button"
              disabled={recommending || !canRecommend}
              onClick={onRecommend}
              title={
                canRecommend
                  ? lang === 'en'
                    ? 'Recommend best styles for your topic'
                    : '根据已输入的主题或文档智能推荐最匹配的 3 套风格'
                  : lang === 'en'
                    ? 'Enter a topic first to get AI recommendations'
                    : '请先在首页输入主题或粘贴内容'
              }
              className="inline-flex h-8 items-center gap-1.5 rounded-full border border-primary/25 bg-accent/65 px-3.5 text-xs font-semibold text-primary transition-colors hover:border-primary/40 hover:bg-accent disabled:cursor-not-allowed disabled:opacity-45"
            >
              {recommending ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Wand2 className="h-3.5 w-3.5" />
              )}
              {lang === 'en' ? 'AI Recommend' : 'AI 智能推荐'}
            </button>

            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={lang === 'en' ? 'Search styles...' : '搜索风格名称或场景...'}
                className="h-8 w-48 rounded-full border border-border/80 bg-[var(--ui-surface-solid)] pl-8 pr-3 text-xs text-foreground outline-none transition-colors focus:border-primary/60"
              />
            </div>

            <button
              type="button"
              onClick={onClose}
              className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-border/80 text-muted-foreground transition-colors hover:bg-[var(--ui-hover)] hover:text-foreground"
              aria-label="Close"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Category Pills — Auto Match selection mode cleanly distinguished from category filter */}
        <div className="flex items-center gap-2 overflow-x-auto border-b border-border/55 bg-[var(--ui-surface-solid)]/75 px-6 py-2.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          <button
            type="button"
            onClick={() => {
              onSelect(null)
              onClose()
            }}
            className={cn(
              'inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold transition-colors',
              selectedStyleId === null
                ? 'border-primary bg-primary text-primary-foreground shadow-[0_2px_8px_rgb(var(--ui-shadow-color)/0.18)]'
                : 'border-border/80 bg-[var(--ui-surface-elevated)] text-foreground hover:border-primary/40 hover:text-primary'
            )}
          >
            <Sparkles className="h-3 w-3" />
            {lang === 'en' ? 'Auto Match' : '智能自动匹配'}
          </button>
          <span className="h-4 w-px shrink-0 bg-border/80" />
          {[
            { id: '__all__', label: lang === 'en' ? 'All' : '全部' },
            { id: '__fav__', label: lang === 'en' ? 'Favorites' : '我的收藏' },
            ...categoryTags.map((tag) => ({ id: tag, label: tag }))
          ].map((cat) => (
            <button
              key={cat.id}
              type="button"
              onClick={() => setActiveCategory(cat.id)}
              className={cn(
                'shrink-0 rounded-full px-3 py-1 text-xs font-medium transition-colors',
                activeCategory === cat.id
                  ? 'bg-foreground/10 font-semibold text-foreground'
                  : 'text-muted-foreground hover:bg-[var(--ui-hover)] hover:text-foreground'
              )}
            >
              {cat.label}
            </button>
          ))}
        </div>

        {/* 4-column Style Grid */}
        <div className="flex-1 overflow-y-auto p-6">
          {filteredStyles.length === 0 ? (
            <div className="flex h-48 items-center justify-center text-sm text-muted-foreground">
              {lang === 'en' ? 'No matching styles found.' : '没有找到匹配的设计风格。'}
            </div>
          ) : (
            <div className="grid grid-cols-[repeat(auto-fill,minmax(220px,1fr))] gap-4">
              {filteredStyles.map((style) => {
                const isSelected = selectedStyleId === style.id
                const recReason = recommendMap.get(style.id)
                const isFav = style.favoriteAt != null
                return (
                  <div
                    key={style.id}
                    className={cn(
                      'group relative flex flex-col overflow-hidden rounded-2xl border bg-[var(--ui-surface-elevated)] shadow-[0_1px_2px_rgb(var(--ui-shadow-color)/0.04)] transition-all duration-200 hover:-translate-y-0.5 hover:border-[var(--ui-border-strong)] hover:shadow-[0_14px_28px_-10px_rgb(var(--ui-shadow-color)/0.14)]',
                      isSelected
                        ? 'border-primary ring-2 ring-primary/20'
                        : recReason
                          ? 'border-primary/45'
                          : 'border-border/75'
                    )}
                  >
                    <div
                      className="relative aspect-video w-full cursor-pointer overflow-hidden border-b border-border/45 bg-[var(--ui-surface-muted)]"
                      onClick={() => {
                        onSelect(style.id)
                        onClose()
                      }}
                    >
                      <StylePreviewThumbnail style={style} />

                      {recReason && (
                        <span className="absolute left-2 top-2 inline-flex items-center gap-1 rounded-full bg-primary px-2 py-0.5 text-[10px] font-semibold text-primary-foreground shadow-sm">
                          <Sparkles className="h-2.5 w-2.5" />
                          {lang === 'en' ? 'AI Pick' : 'AI 推荐'}
                        </span>
                      )}

                      {isSelected ? (
                        <span className="absolute right-2 top-2 inline-flex h-6 w-6 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-sm">
                          <Check className="h-3.5 w-3.5" />
                        </span>
                      ) : (
                        <StyleBadgePill style={style} className="absolute right-2 top-2" />
                      )}

                      <div className="absolute inset-0 flex items-end justify-center gap-2 bg-gradient-to-t from-black/60 via-black/15 to-transparent pb-3 opacity-0 transition-opacity duration-200 group-hover:opacity-100">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation()
                            onPreview(style)
                          }}
                          className="inline-flex h-7 items-center gap-1 rounded-full bg-white/92 px-3 text-xs font-medium text-neutral-900 shadow-sm backdrop-blur-md transition-transform hover:scale-[1.02] hover:bg-white"
                        >
                          <Eye className="h-3.5 w-3.5" />
                          {lang === 'en' ? 'Preview' : '预览'}
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation()
                            onSelect(style.id)
                            onClose()
                          }}
                          className="inline-flex h-7 items-center gap-1 rounded-full bg-primary px-3 text-xs font-semibold text-primary-foreground shadow-sm transition-transform hover:scale-[1.02] hover:bg-[var(--ui-action-hover)]"
                        >
                          {lang === 'en' ? 'Select' : '选用'}
                        </button>
                      </div>
                    </div>

                    <div className="flex items-start justify-between gap-2 p-3">
                      <div className="min-w-0">
                        <p className="truncate text-xs font-semibold text-foreground">
                          {style.label}
                        </p>
                        <p className="mt-0.5 line-clamp-1 text-[11px] text-muted-foreground/90">
                          {recReason || style.description}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => onToggleFavorite(style)}
                        className="shrink-0 rounded-full p-1 text-muted-foreground/75 transition-colors hover:bg-[var(--ui-hover)] hover:text-primary"
                        aria-label="Favorite"
                      >
                        <Star className={cn('h-3.5 w-3.5', isFav && 'fill-primary text-primary')} />
                      </button>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

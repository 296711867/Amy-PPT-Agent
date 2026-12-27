import { memo, useEffect, useRef, useState } from 'react'
import { CircleAlert, Loader2, RotateCcw } from 'lucide-react'
import { PreviewIframe } from '@renderer/components/preview/PreviewIframe'
import { cn } from '@renderer/lib/utils'
import type { GenerationPreviewPage } from './types'
import type { SlideSizePreset } from '@shared/slide-size'

function compactFailureReason(raw?: string | null): string {
  const cleaned = String(raw || '').replace(/\s+/g, ' ').trim()
  if (!cleaned) return '生成未完成'
  if (/连续返回空回合|empty turn/i.test(cleaned)) return '模型未返回有效内容'
  if (/timeout|timed out|超时/i.test(cleaned)) return '模型响应超时'
  if (/429|rate.?limit|限流/i.test(cleaned)) return '模型服务限流'
  if (/校验|验证|validat|HTML/i.test(cleaned)) return '排版检查未通过'
  return cleaned.length > 44 ? `${cleaned.slice(0, 44)}…` : cleaned
}

export const GenerationThumbnail = memo(function GenerationThumbnail({
  page,
  previewEnabled = true,
  slideSize,
  canRetrySinglePage = false,
  retryLabel = '重试此页',
  onRetryPage
}: {
  page: GenerationPreviewPage
  previewEnabled?: boolean
  slideSize: SlideSizePreset | null
  canRetrySinglePage?: boolean
  retryLabel?: string
  onRetryPage?: (page: GenerationPreviewPage) => void
}): React.JSX.Element {
  const cardRef = useRef<HTMLDivElement | null>(null)
  const [inViewport, setInViewport] = useState(true)

  useEffect(() => {
    const el = cardRef.current
    if (!el || typeof IntersectionObserver === 'undefined') {
      setInViewport(true)
      return
    }
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0]
        if (entry) {
          setInViewport(entry.isIntersecting)
        }
      },
      { rootMargin: '320px 0px' }
    )
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  if (!slideSize) {
    return <div className="h-[195px] w-full rounded-2xl bg-[var(--ui-surface-muted)]" />
  }
  const thumbnailFitStyle =
    slideSize.width >= slideSize.height
      ? { width: '100%', aspectRatio: `${slideSize.width}/${slideSize.height}` }
      : { height: '100%', aspectRatio: `${slideSize.width}/${slideSize.height}` }
  const hasPreview =
    previewEnabled && inViewport && page.status === 'completed' && (page.htmlPath || page.sourceUrl)

  return (
    <div
      ref={cardRef}
      className={cn(
        'group relative flex w-full min-w-0 flex-col overflow-hidden rounded-2xl border bg-[var(--ui-surface-elevated)] p-2 shadow-[0_1px_2px_rgb(var(--ui-shadow-color)/0.04),0_8px_22px_-8px_rgb(var(--ui-shadow-color)/0.09)] transition-all duration-300',
        page.status === 'completed' && 'border-border/80 opacity-100',
        page.status === 'generating' &&
          'border-primary/60 ring-2 ring-primary/15',
        page.status === 'failed' && 'border-[var(--ui-danger)]/45 bg-[var(--ui-danger-soft)]/50',
        page.status === 'pending' && 'border-border/60 opacity-80'
      )}
    >
      <div
        className="relative flex h-[180px] w-full min-w-0 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-[var(--ui-surface-muted)]/85"
        style={{ contain: 'paint' }}
      >
        <div className="relative max-h-full max-w-full overflow-hidden" style={thumbnailFitStyle}>
          {hasPreview ? (
            <PreviewIframe
              key={`generating-thumb-${page.id}-${page.previewVersion ?? 0}`}
              src={page.sourceUrl}
              htmlPath={page.htmlPath}
              pageId={page.pageId}
              title={`generating-page-${page.pageNumber}`}
              slideSize={slideSize}
              inspectable={false}
              thumbnail
            />
          ) : (
            <div
              className={cn(
                'flex h-full w-full flex-col justify-between p-3.5',
                page.status === 'generating'
                  ? 'bg-accent/50'
                  : page.status === 'failed'
                    ? 'bg-[var(--ui-danger-soft)]'
                    : 'bg-[var(--ui-surface-muted)]'
              )}
            >
              <div className="flex items-center justify-between">
                <span className="h-2 w-16 rounded-full bg-foreground/10" />
                <span className="h-5 w-5 rounded-md border border-border/70 bg-background/60" />
              </div>
              <div className="space-y-2">
                <span className="block h-3 w-3/4 rounded-full bg-foreground/12" />
                <span className="block h-2 w-11/12 rounded-full bg-foreground/8" />
                <span className="block h-2 w-7/12 rounded-full bg-foreground/8" />
              </div>
              <div className="grid grid-cols-3 gap-2">
                <span className="h-7 rounded-md bg-background/55" />
                <span className="h-7 rounded-md bg-background/40" />
                <span className="h-7 rounded-md bg-background/55" />
              </div>
            </div>
          )}
        </div>

        {page.status === 'generating' && (
          <div className="absolute inset-0 rounded-xl border-2 border-primary/55">
            <div className="absolute right-2 top-2 inline-flex items-center gap-1 rounded-full border border-primary/20 bg-[var(--ui-surface-elevated)]/95 px-2 py-0.5 text-[10px] font-medium text-primary shadow-sm">
              <Loader2 className="h-3 w-3 animate-spin" />
              <span>{page.retrying ? '重试中' : '制作中'}</span>
            </div>
          </div>
        )}

        {page.status === 'failed' && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-[var(--ui-surface-elevated)]/92 px-3 text-center backdrop-blur-[1px]">
            <CircleAlert className="h-5 w-5 text-destructive" />
            <div className="space-y-0.5">
              <p className="text-xs font-semibold text-foreground">此页生成失败</p>
              <p className="line-clamp-2 text-[11px] text-muted-foreground">
                {compactFailureReason(page.error)}
              </p>
            </div>
            {onRetryPage && (
              <button
                type="button"
                disabled={!canRetrySinglePage || Boolean(page.retrying)}
                onClick={() => onRetryPage(page)}
                className="inline-flex h-7 items-center gap-1 rounded-full border border-primary/35 bg-primary px-3 text-[11px] font-semibold text-primary-foreground shadow-sm transition-colors hover:bg-[var(--ui-action-hover)] disabled:cursor-not-allowed disabled:opacity-50"
              >
                {page.retrying ? (
                  <Loader2 className="h-3 w-3 animate-spin" />
                ) : (
                  <RotateCcw className="h-3 w-3" />
                )}
                <span>{retryLabel}</span>
              </button>
            )}
          </div>
        )}
      </div>

      <div className="flex w-full min-w-0 items-center justify-between gap-2 px-1 pb-0.5 pt-2">
        <span
          className={cn(
            'shrink-0 rounded-md px-1.5 py-0.5 text-[10px] font-semibold',
            page.status === 'failed'
              ? 'bg-[var(--ui-danger-soft)] text-destructive'
              : 'bg-primary/10 text-primary'
          )}
        >
          P{page.pageNumber}
        </span>
        <span className="min-w-0 flex-1 truncate text-xs font-medium text-foreground" title={page.title}>
          {page.title}
        </span>
      </div>
    </div>
  )
})

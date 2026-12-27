import { memo } from 'react'
import { Loader2 } from 'lucide-react'
import { cn } from '@renderer/lib/utils'
import { Tooltip, TooltipContent, TooltipTrigger } from '../../ui/Tooltip'
import { PreviewIframe } from '../../preview/PreviewIframe'
import type { SessionPreviewPage } from '../shared/types'
import { useT } from '@renderer/i18n'
import { useSessionStore } from '@renderer/store'
import { trySessionSlideSize } from '@shared/slide-size'

export const PageThumbnail = memo(function PageThumbnail({
  page,
  isSelected,
  previewVersion,
  renderPreview = true,
  onSelect,
  actions,
  failureOverlay
}: {
  page: SessionPreviewPage
  isSelected: boolean
  previewVersion: number
  renderPreview?: boolean
  onSelect?: (pageId: string) => void
  actions?: React.ReactNode
  failureOverlay?: React.ReactNode
}): React.JSX.Element {
  const t = useT()
  const currentSession = useSessionStore((state) => state.currentSession)
  const slideSize = trySessionSlideSize(currentSession)
  const isGeneratingPlaceholder = page.status === 'generating' || page.status === 'pending'
  if (!slideSize) {
    return <div className="h-[154px] w-full rounded-[1.25rem] bg-[var(--ui-workspace-surface-muted)]/50" />
  }
  const thumbnailFitStyle =
    slideSize.width >= slideSize.height
      ? { width: '100%', aspectRatio: `${slideSize.width}/${slideSize.height}` }
      : { height: '100%', aspectRatio: `${slideSize.width}/${slideSize.height}` }

  const pageInfoTooltip = (
    <TooltipContent side="right" align="start">
      <div className="max-w-[240px]">
        <div className="text-[10px] font-semibold uppercase tracking-[0.12em] text-[var(--ui-workspace-text-muted)]">
          {t('sessionDetail.pageNumber', { pageNumber: page.pageNumber })}
        </div>
        <div className="mt-0.5 text-sm font-medium text-[var(--ui-workspace-text)]">{page.title}</div>
      </div>
    </TooltipContent>
  )

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={onSelect ? () => onSelect(page.id) : undefined}
      aria-disabled={!onSelect}
      className={cn(
        'group relative block w-full min-w-0 overflow-hidden rounded-2xl border p-1.5 text-left transition-all duration-150',
        onSelect ? 'cursor-pointer' : 'cursor-default opacity-60',
        isSelected
          ? 'border-[var(--ui-workspace-selected)]/60 bg-[var(--ui-workspace-selected-soft)]/55 ring-1 ring-[var(--ui-workspace-selected)]/20'
          : 'border-transparent bg-transparent hover:border-border/65 hover:bg-[var(--ui-workspace-surface)]/70'
      )}
    >
      <div
        className={cn(
          'relative flex h-[138px] w-full items-center justify-center overflow-hidden rounded-xl border bg-[var(--ui-workspace-surface)]/92 p-1 shadow-[0_1px_3px_rgb(var(--ui-workspace-shadow-color)/0.06)]',
          isSelected
            ? 'border-[var(--ui-workspace-selected)]/35 shadow-[0_4px_12px_-3px_rgb(var(--ui-workspace-shadow-color)/0.14)]'
            : 'border-border/70 group-hover:border-[var(--ui-border-strong)]'
        )}
        style={{
          contain: 'paint'
        }}
      >
        <div
          className="relative max-h-full max-w-full overflow-hidden rounded-[6px] ring-1 ring-black/[0.06]"
          style={thumbnailFitStyle}
        >
          {isGeneratingPlaceholder ? (
            <div
              className="flex h-full w-full flex-col items-center justify-center gap-2 bg-[var(--ui-workspace-surface)] text-[var(--ui-workspace-selected)]"
              aria-live="polite"
            >
              <Loader2 className="h-4 w-4 animate-spin" />
              <span className="text-[10px] font-semibold">
                {t('sessionDetail.activityProcessing')}
              </span>
            </div>
          ) : renderPreview ? (
            <PreviewIframe
              key={`thumb-${page.id}-${previewVersion}`}
              src={page.sourceUrl}
              htmlPath={page.htmlPath}
              pageId={page.pageId}
              title={`filmstrip-page-${page.pageNumber}`}
              slideSize={slideSize}
              inspectable={false}
              thumbnail
            />
          ) : (
            <div className="flex h-full w-full items-center justify-center bg-[var(--ui-workspace-surface-muted)]/60 text-[10px] font-semibold uppercase tracking-[0.12em] text-[var(--ui-workspace-text-muted)]">
              P{page.pageNumber}
            </div>
          )}
        </div>
        {failureOverlay}
      </div>
      <Tooltip>
        <TooltipTrigger asChild>
          <div className="relative min-w-0 px-0.5">
            <div className="mt-1.5 flex items-center justify-between gap-1">
              <span
                className={cn(
                  'text-[10px] font-semibold tracking-[0.06em]',
                  isSelected
                    ? 'text-[var(--ui-workspace-selected)]'
                    : 'text-[var(--ui-workspace-text-muted)]'
                )}
              >
                P{page.pageNumber}
              </span>
              {isSelected ? (
                <span className="rounded-full bg-[var(--ui-workspace-selected)] px-1.5 py-0.5 text-[9px] font-semibold leading-none text-[var(--ui-workspace-on-selected)]">
                  {t('sessionDetail.current')}
                </span>
              ) : null}
            </div>
            <div
              className="mt-0.5 block w-full min-w-0 max-w-full overflow-hidden whitespace-normal break-words text-[11px] font-medium leading-4 text-[var(--ui-workspace-text)]"
              style={{
                display: '-webkit-box',
                WebkitLineClamp: 2,
                WebkitBoxOrient: 'vertical'
              }}
            >
              {page.title}
            </div>
          </div>
        </TooltipTrigger>
        {pageInfoTooltip}
      </Tooltip>
      {actions}
    </div>
  )
})

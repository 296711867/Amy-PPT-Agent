import type React from 'react'
import dayjs from 'dayjs'
import { CircleAlert, Loader2, PauseCircle, Sparkles } from 'lucide-react'
import { ScrollArea } from '@renderer/components/ui/ScrollArea'
import type { GenerationLogEvent, GenerationRunStatus } from './types'

export function GenerationLogPanel({
  events,
  status,
  pageCountLabel,
  growingLabel,
  failedLabel,
  pausedLabel = '生成已暂停',
  logTitle,
  viewportRef,
  onViewportScroll
}: {
  events: GenerationLogEvent[]
  status: GenerationRunStatus
  pageCountLabel: string
  growingLabel: string
  failedLabel: string
  pausedLabel?: string
  logTitle: string
  viewportRef?: React.Ref<HTMLDivElement>
  onViewportScroll?: React.UIEventHandler<HTMLDivElement>
}): React.JSX.Element {
  return (
    <section className="relative flex min-h-0 flex-1 flex-col rounded-2xl border border-border/80 bg-[var(--ui-surface-elevated)] p-3 shadow-[0_1px_2px_rgb(var(--ui-shadow-color)/0.04),0_8px_22px_-10px_rgb(var(--ui-shadow-color)/0.09)]">
      <div className="mb-2.5 flex min-h-7 items-center pr-14">
        <div className="flex min-w-0 items-center gap-1.5 text-xs font-semibold text-foreground">
          <Sparkles className="h-3.5 w-3.5 text-primary" />
          <span className="min-w-0 truncate">{logTitle}</span>
        </div>
        <span
          className="absolute right-3 top-3 z-20 inline-flex h-6 min-w-10 items-center justify-center rounded-full border border-border/80 bg-[var(--ui-surface-muted)] px-2 text-[11px] font-semibold tabular-nums text-foreground"
          title={pageCountLabel}
        >
          {pageCountLabel}
        </span>
      </div>

      <ScrollArea
        className="min-h-0 flex-1 rounded-xl border border-border/60 bg-[var(--ui-surface-solid)]/70"
        viewportRef={viewportRef}
        onViewportScroll={onViewportScroll}
        viewportClassName="px-2.5 py-2"
      >
        <div className="space-y-1.5">
          {events.map((event, index) => (
            <div
              key={`${event.text}-${index}`}
              className="rounded-xl border border-border/60 bg-[var(--ui-surface-elevated)] px-2.5 py-1.5 text-xs leading-5 text-foreground"
            >
              {event.time && (
                <div className="mb-0.5 text-[10px] leading-4 text-muted-foreground">
                  {dayjs(event.time).format('HH:mm:ss')}
                </div>
              )}
              <div className="break-words">{event.text}</div>
            </div>
          ))}

          {status === 'queued' || status === 'running' ? (
            <div className="flex items-center gap-2 rounded-xl border border-primary/20 bg-accent/45 px-2.5 py-1.5 text-xs text-primary">
              <Loader2 className="h-3 w-3 shrink-0 animate-spin" />
              <span className="min-w-0 truncate">{growingLabel}</span>
            </div>
          ) : status === 'paused' ? (
            <div className="flex items-center gap-2 rounded-xl border border-warning/40 bg-warning/15 px-2.5 py-1.5 text-xs text-warning">
              <PauseCircle className="h-3.5 w-3.5 shrink-0" />
              <span className="min-w-0 truncate">{pausedLabel}</span>
            </div>
          ) : status === 'failed' || status === 'cancelled' ? (
            <div className="flex items-center gap-2 rounded-xl border border-[var(--ui-danger)]/40 bg-[var(--ui-danger-soft)] px-2.5 py-1.5 text-xs text-destructive">
              <CircleAlert className="h-3.5 w-3.5 shrink-0" />
              <span className="min-w-0 truncate">{failedLabel}</span>
            </div>
          ) : null}
        </div>
      </ScrollArea>
    </section>
  )
}

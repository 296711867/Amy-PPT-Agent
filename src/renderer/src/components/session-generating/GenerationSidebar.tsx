import type React from 'react'
import { Home } from 'lucide-react'
import { GenerationLogPanel } from './GenerationLogPanel'
import type { GenerationLogEvent, GenerationRunStatus } from './types'

export function GenerationSidebar({
  title,
  backHomeLabel,
  logTitle,
  pageCountLabel,
  growingLabel,
  failedLabel,
  events,
  status,
  onBackHome,
  viewportRef,
  onViewportScroll
}: {
  title: string
  backHomeLabel: string
  logTitle: string
  pageCountLabel: string
  growingLabel: string
  failedLabel: string
  events: GenerationLogEvent[]
  status: GenerationRunStatus
  onBackHome: () => void
  viewportRef?: React.Ref<HTMLDivElement>
  onViewportScroll?: React.UIEventHandler<HTMLDivElement>
}): React.JSX.Element {
  return (
    <aside className="flex min-h-0 w-full shrink-0 flex-col gap-3 lg:w-[252px]">
      <section className="rounded-2xl border border-border/80 bg-[var(--ui-surface-elevated)] p-3 text-foreground shadow-[0_1px_2px_rgb(var(--ui-shadow-color)/0.04),0_8px_22px_-10px_rgb(var(--ui-shadow-color)/0.1)]">
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={onBackHome}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-border/80 bg-[var(--ui-surface-solid)] text-foreground transition-colors hover:border-primary/40 hover:bg-accent/55 hover:text-primary"
            aria-label={backHomeLabel}
            title={backHomeLabel}
          >
            <Home className="h-4 w-4" />
          </button>
          <div className="flex min-h-8 min-w-0 flex-1 items-center">
            <h1 className="truncate text-[14.5px] font-semibold leading-5 text-foreground" title={title}>
              {title}
            </h1>
          </div>
        </div>
      </section>

      <GenerationLogPanel
        events={events}
        status={status}
        pageCountLabel={pageCountLabel}
        growingLabel={growingLabel}
        failedLabel={failedLabel}
        logTitle={logTitle}
        viewportRef={viewportRef}
        onViewportScroll={onViewportScroll}
      />
    </aside>
  )
}

import type React from 'react'
import { ArrowRight, CheckCircle2, CircleAlert, Clock3, Loader2, PauseCircle, Settings } from 'lucide-react'
import { Button } from '@renderer/components/ui/Button'
import { ModelSplitButton } from '@renderer/components/model/ModelActionButton'
import { cn } from '@renderer/lib/utils'
import type { ModelActionState } from '@renderer/hooks/useModelAction'
import type { GenerationRunStatus, GenerationStageKey } from './types'

function formatElapsed(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds))
  const mins = Math.floor(safe / 60)
  const secs = safe % 60
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`
}

export function GenerationStatusPanel({
  status,
  progress,
  stages,
  stageLabels,
  currentStage,
  completedPageCount,
  failedPageCount = 0,
  totalPages,
  elapsedSeconds,
  error,
  technicalError,
  pendingPageCount,
  pausedLabel,
  pausedProgressLabel,
  pageUnitLabel,
  errorDetailsLabel,
  reconnectLabel,
  interruptedLabel,
  enterEditorLabel,
  continueRemainingLabel,
  regenerateLabel,
  checkSettingsLabel,
  cancelLabel,
  isCancelling,
  hasRetryablePages,
  canEnterEditor,
  showEditorShortcut,
  modelAction,
  onEnterEditor,
  onContinueRemaining,
  onRegenerate,
  onOpenSettings,
  onCancel
}: {
  status: GenerationRunStatus
  progress: number
  stages: readonly GenerationStageKey[]
  stageLabels: Record<GenerationStageKey, string>
  currentStage: string
  completedPageCount: number
  failedPageCount?: number
  totalPages: number
  elapsedSeconds?: number
  error: string | null
  technicalError?: string | null
  pendingPageCount?: number
  pausedLabel?: string
  pausedProgressLabel?: string
  pageUnitLabel?: string
  errorDetailsLabel?: string
  reconnectLabel?: string
  interruptedLabel: string
  enterEditorLabel: string
  continueRemainingLabel: string
  regenerateLabel: string
  checkSettingsLabel?: string
  cancelLabel: string
  isCancelling?: boolean
  hasRetryablePages: boolean
  canEnterEditor: boolean
  showEditorShortcut: boolean
  modelAction: ModelActionState
  onEnterEditor: () => void
  onContinueRemaining: (modelConfigId: string) => void
  onRegenerate: (modelConfigId: string) => void
  onOpenSettings?: () => void
  onCancel: () => void
}): React.JSX.Element {
  if (status === 'paused' || status === 'failed' || status === 'cancelled') {
    const isPaused = status === 'paused'
    const isPartialSuccess = completedPageCount > 0
    return (
      <div
        className={cn(
          'mb-4 shrink-0 rounded-2xl border px-4 py-3.5 shadow-[0_8px_22px_-10px_rgb(var(--ui-shadow-color)/0.14)]',
          isPaused
            ? 'border-warning/40 bg-warning/12 text-warning'
            : isPartialSuccess
              ? 'border-primary/25 bg-[var(--ui-surface-elevated)] text-foreground'
              : 'border-[var(--ui-danger)]/40 bg-[var(--ui-danger-soft)] text-destructive'
        )}
      >
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex min-w-0 items-start gap-2.5">
            {isPaused ? (
              <PauseCircle className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
            ) : (
              <CircleAlert
                className={cn(
                  'mt-0.5 h-4 w-4 shrink-0',
                  isPartialSuccess ? 'text-primary' : 'text-destructive'
                )}
              />
            )}
            <span
              className={cn(
                'shrink-0 rounded-md border px-2 py-0.5 text-xs font-semibold',
                isPaused
                  ? 'border-warning/40 bg-warning/15 text-warning'
                  : isPartialSuccess
                    ? 'border-primary/25 bg-accent/80 text-primary'
                    : 'border-[var(--ui-danger)]/40 bg-[var(--ui-danger-soft)] text-destructive'
              )}
            >
              {isPaused
                ? pausedLabel || '生成已暂停'
                : isPartialSuccess
                  ? `${pausedProgressLabel || '已完成'} ${completedPageCount}/${totalPages}`
                  : interruptedLabel}
            </span>
            <div className="min-w-0 text-xs">
              <div className="font-medium text-foreground">
                {isPartialSuccess && failedPageCount > 0
                  ? `已完成 ${completedPageCount} ${pageUnitLabel || '页'}，另有 ${failedPageCount} ${pageUnitLabel || '页'}可单独重试；已完成内容已保存`
                  : error}
              </div>
              {isPartialSuccess && error && failedPageCount > 0 && (
                <div className="mt-0.5 text-muted-foreground">{error}</div>
              )}
              {isPaused && (
                <div className="mt-1 text-muted-foreground">
                  {pausedProgressLabel || '已完成'} {completedPageCount}/{totalPages}{' '}
                  {pageUnitLabel || '页'}
                  {typeof pendingPageCount === 'number' && pendingPageCount > 0
                    ? `，${pendingPageCount} 页等待继续`
                    : ''}
                </div>
              )}
              {technicalError && (
                <details className="mt-1.5 max-w-2xl text-[11px] text-muted-foreground">
                  <summary className="cursor-pointer select-none">
                    {errorDetailsLabel || '错误详情'}
                  </summary>
                  <div className="mt-1 max-h-24 overflow-auto whitespace-pre-wrap break-all rounded-lg border border-border bg-[var(--ui-surface-solid)] p-2 font-mono text-foreground">
                    {technicalError}
                  </div>
                </details>
              )}
            </div>
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-2">
            {canEnterEditor && (
              <Button
                size="sm"
                className="h-8 rounded-full bg-primary px-3.5 text-xs font-semibold text-primary-foreground shadow-sm hover:bg-[var(--ui-action-hover)]"
                onClick={onEnterEditor}
              >
                {enterEditorLabel}
                <ArrowRight className="ml-1 h-3.5 w-3.5" />
              </Button>
            )}
            {isPaused && onOpenSettings && (
              <Button
                size="sm"
                variant="outline"
                className="h-8 rounded-full px-3 text-xs shadow-none"
                onClick={onOpenSettings}
              >
                <Settings className="mr-1.5 h-3.5 w-3.5" />
                {checkSettingsLabel || '检查模型设置'}
              </Button>
            )}
            <ModelSplitButton
              modelAction={modelAction}
              label={
                isPaused && hasRetryablePages
                  ? reconnectLabel || '重新连接并继续'
                  : hasRetryablePages
                    ? continueRemainingLabel
                    : regenerateLabel
              }
              tone="subtle"
              size="sm"
              onRun={(modelConfigId) => {
                if (hasRetryablePages) {
                  onContinueRemaining(modelConfigId)
                } else {
                  onRegenerate(modelConfigId)
                }
              }}
            />
          </div>
        </div>
      </div>
    )
  }

  const activeStageIndex = stages.indexOf(currentStage as GenerationStageKey)

  return (
    <div className="mb-4 shrink-0 rounded-2xl border border-border/85 bg-[var(--ui-surface-elevated)] px-4 py-3 text-foreground shadow-[0_1px_2px_rgb(var(--ui-shadow-color)/0.04),0_10px_28px_-12px_rgb(var(--ui-shadow-color)/0.12)]">
      <div className="flex flex-col gap-2 lg:flex-row lg:items-end lg:gap-4">
        <div className="min-w-0 flex-1">
          <div className="mb-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
            <span className="flex min-w-0 flex-wrap items-center gap-3 text-[11px] text-muted-foreground">
              {stages.map((stage, index) => {
                const isActive = index === activeStageIndex
                const isDone = index < activeStageIndex || status === 'completed'
                return (
                  <span
                    key={stage}
                    className={cn(
                      'inline-flex items-center gap-1 leading-4',
                      isDone && 'font-medium text-primary',
                      isActive && 'font-semibold text-foreground',
                      !isDone && !isActive && 'text-muted-foreground/75'
                    )}
                  >
                    {isDone && <CheckCircle2 className="h-3.5 w-3.5" />}
                    {isActive && (status === 'queued' || status === 'running') && (
                      <span className="h-1.5 w-1.5 rounded-full bg-primary" />
                    )}
                    {stage === 'rendering' && completedPageCount > 0
                      ? `${stageLabels[stage]} ${completedPageCount}/${totalPages}`
                      : stageLabels[stage]}
                  </span>
                )
              })}
            </span>
            <span className="ml-auto inline-flex shrink-0 items-center gap-2.5 font-medium">
              {typeof elapsedSeconds === 'number' && elapsedSeconds > 0 && (
                <span className="inline-flex items-center gap-1 font-mono text-[11px] text-muted-foreground tabular-nums">
                  <Clock3 className="h-3 w-3" />
                  {formatElapsed(elapsedSeconds)}
                </span>
              )}
              <span className="font-semibold text-primary tabular-nums">{progress}%</span>
              {showEditorShortcut && (
                <Button
                  size="sm"
                  className="h-7 rounded-full px-3 text-[11px] shadow-none"
                  onClick={onEnterEditor}
                >
                  {enterEditorLabel}
                </Button>
              )}
              {(status === 'queued' || status === 'running') && (
                <Button
                  size="sm"
                  variant="outline"
                  className="h-7 rounded-full px-2.5 text-[11px] shadow-none"
                  disabled={isCancelling}
                  aria-busy={isCancelling || undefined}
                  onClick={onCancel}
                >
                  {isCancelling && <Loader2 className="mr-1 h-3 w-3 animate-spin" />}
                  {cancelLabel}
                </Button>
              )}
            </span>
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-[var(--ui-surface-muted)]">
            <div
              className="h-full rounded-full bg-[linear-gradient(90deg,var(--primary)_0%,var(--ui-action-hover)_55%,var(--primary)_100%)] bg-[length:200%_100%] transition-[width] duration-500"
              style={{
                width: `${Math.max(2, progress)}%`,
                animation: 'gen-shimmer-move 2.4s linear infinite'
              }}
            />
          </div>
        </div>
      </div>
    </div>
  )
}

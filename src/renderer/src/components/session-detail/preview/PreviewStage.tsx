import { useCallback, useEffect, forwardRef, useRef, useState } from 'react'
import { Loader2, Sparkles } from 'lucide-react'
import {
  isStyleSwitchPageLocked,
  useGenerateStore,
  useSessionDetailUiStore,
  useSessionStore
} from '@renderer/store'
import { PreviewIframe, type PreviewIframeHandle } from '../../preview/PreviewIframe'
import type {
  EditModeMovePayload,
  EditSelectionPayload
} from '@arcsin1/presentation-editor-runtime'
import type { SessionPreviewPage } from '../shared/types'
import { useT } from '@renderer/i18n'
import { EDITOR_INSET, EditorGuidesOverlay } from './EditorGuidesOverlay'
import { trySessionSlideSize } from '@shared/slide-size'

export const PreviewStage = forwardRef<
  PreviewIframeHandle,
  {
    selectedPage: SessionPreviewPage | null
    sessionTitle?: string | null
    previewRefreshKey?: number
    onElementMoved: (payload: EditModeMovePayload) => void
    onElementSelected: (payload: EditSelectionPayload) => void
    onCancelElementEdit: () => void
    onDiscardAllEdits: () => void
    onUndo: () => void
    onRedo: () => void
    onReplayPendingEdits: () => void
    onDeleteRequest?: (selector: string) => void
  }
>(function PreviewStage(
  {
    selectedPage,
    previewRefreshKey = 0,
    onElementMoved,
    onElementSelected,
    onCancelElementEdit,
    onDiscardAllEdits,
    onUndo,
    onRedo,
    onReplayPendingEdits,
    onDeleteRequest
  },
  ref
) {
  const t = useT()
  const previewIframeRef = useRef<PreviewIframeHandle>(null)
  const frameRef = useRef<HTMLDivElement>(null)
  const canvasHostRef = useRef<HTMLDivElement>(null)
  const wasEditingRef = useRef(false)
  const previewIdentityRef = useRef('')
  const animationPreviewIdentityRef = useRef('')
  const restoreTimerRef = useRef<number | null>(null)
  const [previewReloadSignal, setPreviewReloadSignal] = useState(0)
  const previewKey = useSessionDetailUiStore((state) => state.previewKey)
  const currentSession = useSessionStore((state) => state.currentSession)
  const slideSize = trySessionSlideSize(currentSession)
  const interactionMode = useSessionDetailUiStore((state) => state.interactionMode)
  const pageEditJob = useGenerateStore((state) =>
    currentSession ? state.pageEditJobs[currentSession.id] || null : null
  )
  const pageBeautifyJob = useGenerateStore((state) =>
    currentSession ? state.pageBeautifyJobs[currentSession.id] || null : null
  )
  const isDeckEditing = useGenerateStore((state) =>
    currentSession ? Boolean(state.deckEditJobs[currentSession.id]) : false
  )
  const styleSwitchJob = useGenerateStore((state) =>
    currentSession ? state.styleSwitchJobs[currentSession.id] || null : null
  )
  const setInteractionMode = useSessionDetailUiStore((state) => state.setInteractionMode)
  const setWorkspaceTab = useSessionDetailUiStore((state) => state.setWorkspaceTab)
  const editSelectedSelector = useSessionDetailUiStore((state) => state.editSelectedSelector)
  const selectedSelector = useSessionDetailUiStore((state) => state.selectedSelector)
  const setSelectedElement = useSessionDetailUiStore((state) => state.setSelectedElement)
  const clearSelectedElement = useSessionDetailUiStore((state) => state.clearSelectedElement)
  const isEditing = interactionMode === 'edit'
  const isAnimationSelecting = interactionMode === 'animation-select'
  const isInspecting = interactionMode === 'ai-inspect' || isAnimationSelecting
  const isPageEditing = pageEditJob?.pageId === selectedPage?.pageId
  const isPageBeautifying = pageBeautifyJob?.pageId === selectedPage?.pageId
  const isGeneratingPlaceholder =
    selectedPage?.status === 'generating' || selectedPage?.status === 'pending'
  const isStyleSwitchLocked = isStyleSwitchPageLocked(styleSwitchJob, selectedPage?.pageId)
  const isStyleSwitchPageRunning = styleSwitchJob?.pages.some(
    (page) => page.pageId === selectedPage?.pageId && page.status === 'running'
  )

  const setPreviewIframeHandle = useCallback(
    (handle: PreviewIframeHandle | null): void => {
      previewIframeRef.current = handle
      if (typeof ref === 'function') {
        ref(handle)
        return
      }
      if (ref) {
        ref.current = handle
      }
    },
    [ref]
  )

  const restoreEditSelection = useCallback((selector: string): void => {
    if (restoreTimerRef.current !== null) {
      window.clearTimeout(restoreTimerRef.current)
      restoreTimerRef.current = null
    }

    let attempts = 0
    const tryRestore = (): void => {
      attempts += 1
      window.requestAnimationFrame(() => {
        const restorePromise = previewIframeRef.current?.restoreEditModeSelection(selector)
        void restorePromise?.then((restored) => {
          if (restored || attempts >= 3) return
          restoreTimerRef.current = window.setTimeout(tryRestore, 50)
        })
      })
    }

    restoreTimerRef.current = window.setTimeout(tryRestore, 0)
  }, [])

  const restoreAnimationSelection = useCallback((selector: string): void => {
    if (restoreTimerRef.current !== null) {
      window.clearTimeout(restoreTimerRef.current)
      restoreTimerRef.current = null
    }

    let attempts = 0
    const tryRestore = (): void => {
      attempts += 1
      window.requestAnimationFrame(() => {
        const restorePromise = previewIframeRef.current?.restoreInspectorSelection(selector)
        void restorePromise?.then((restored) => {
          if (restored || attempts >= 3) return
          restoreTimerRef.current = window.setTimeout(tryRestore, 50)
        })
      })
    }

    restoreTimerRef.current = window.setTimeout(tryRestore, 0)
  }, [])

  useEffect(() => {
    return () => {
      if (restoreTimerRef.current !== null) {
        window.clearTimeout(restoreTimerRef.current)
        restoreTimerRef.current = null
      }
    }
  }, [])

  const handleDidReload = useCallback((): void => {
    onReplayPendingEdits()
    setPreviewReloadSignal((value) => value + 1)
    if (isEditing && editSelectedSelector) {
      restoreEditSelection(editSelectedSelector)
      return
    }
    if (isAnimationSelecting && selectedSelector) {
      restoreAnimationSelection(selectedSelector)
    }
  }, [
    editSelectedSelector,
    isAnimationSelecting,
    isEditing,
    onReplayPendingEdits,
    restoreAnimationSelection,
    restoreEditSelection,
    selectedSelector
  ])

  useEffect(() => {
    const previewIdentity = `${selectedPage?.pageId || ''}:${previewKey}:${previewRefreshKey}`
    const enteredEditMode = isEditing && !wasEditingRef.current
    const previewChangedWhileEditing = isEditing && previewIdentity !== previewIdentityRef.current

    wasEditingRef.current = isEditing
    previewIdentityRef.current = previewIdentity

    if (!isEditing || !editSelectedSelector) return
    if (!enteredEditMode && !previewChangedWhileEditing) return

    restoreEditSelection(editSelectedSelector)
    return () => {
      if (restoreTimerRef.current !== null) {
        window.clearTimeout(restoreTimerRef.current)
        restoreTimerRef.current = null
      }
    }
  }, [
    editSelectedSelector,
    isEditing,
    restoreEditSelection,
    selectedPage?.pageId,
    previewKey,
    previewRefreshKey
  ])

  useEffect(() => {
    if (!isAnimationSelecting || !selectedSelector) return
    const previewIdentity = `${selectedPage?.pageId || ''}:${previewKey}:${previewRefreshKey}`
    if (previewIdentity === animationPreviewIdentityRef.current) return
    animationPreviewIdentityRef.current = previewIdentity
    restoreAnimationSelection(selectedSelector)
  }, [
    isAnimationSelecting,
    previewKey,
    previewRefreshKey,
    restoreAnimationSelection,
    selectedPage?.pageId,
    selectedSelector
  ])

  useEffect(() => {
    if (isPageEditing || isStyleSwitchLocked) return
    if (interactionMode === 'preview') return
    const onKeyDown = (event: KeyboardEvent): void => {
      const target = event.target
      const isEditableTarget =
        target instanceof Element &&
        Boolean(
          target.closest('input, textarea, select, [contenteditable="true"], [contenteditable=""]')
        )
      if (isEditing && !isEditableTarget && (event.metaKey || event.ctrlKey)) {
        const key = event.key.toLowerCase()
        if (key === 'z') {
          event.preventDefault()
          if (event.shiftKey) onRedo()
          else onUndo()
          return
        }
        if (key === 'y') {
          event.preventDefault()
          onRedo()
          return
        }
      }
      if (event.key === 'Escape') {
        if (isEditing) {
          onDiscardAllEdits()
        } else if (isAnimationSelecting && selectedSelector) {
          clearSelectedElement()
        } else {
          setInteractionMode('preview')
          setWorkspaceTab('preview')
          onCancelElementEdit()
        }
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [
    interactionMode,
    isPageEditing,
    isStyleSwitchLocked,
    clearSelectedElement,
    isAnimationSelecting,
    isEditing,
    onDiscardAllEdits,
    onCancelElementEdit,
    onUndo,
    onRedo,
    selectedSelector,
    setInteractionMode,
    setWorkspaceTab
  ])

  if (!slideSize) {
    return <div className="min-h-0 flex-1 bg-background" />
  }

  return (
    <main className="flex min-h-0 flex-1 flex-col p-3.5">
      <div className="relative min-h-0 flex-1 overflow-hidden rounded-2xl border border-border/60 bg-[var(--ui-surface-muted)]/50 p-4 sm:p-5">
        {selectedPage ? (
          <div ref={frameRef} className="relative h-full w-full">
            {isGeneratingPlaceholder ? (
              <div
                className="absolute inset-0 flex flex-col items-center justify-center gap-3 rounded-xl bg-card/85 text-center text-primary"
                aria-live="polite"
              >
                <Loader2 className="h-7 w-7 animate-spin" />
                <div className="max-w-sm px-6 text-sm font-medium">
                  {t('sessionDetail.activityProcessing')}
                </div>
              </div>
            ) : (
              <div
                ref={canvasHostRef}
                className={
                  isEditing
                    ? 'absolute bottom-2 right-2 overflow-visible'
                    : 'absolute inset-0 overflow-visible'
                }
                style={isEditing ? { left: EDITOR_INSET, top: EDITOR_INSET } : undefined}
              >
                <PreviewIframe
                  ref={setPreviewIframeHandle}
                  key={`preview-${selectedPage.pageId}-${previewKey}-${previewRefreshKey}`}
                  src={selectedPage.sourceUrl}
                  htmlPath={selectedPage.htmlPath}
                  pageId={selectedPage.pageId}
                  title={`preview-page-${selectedPage.pageNumber}`}
                  slideSize={slideSize}
                  inspectable={!isPageEditing && !isDeckEditing && !isStyleSwitchLocked}
                  interactionMode={interactionMode}
                  inspecting={
                    isInspecting && !isPageEditing && !isDeckEditing && !isStyleSwitchLocked
                  }
                  editMode={
                    isEditing &&
                    !isPageEditing &&
                    !isPageBeautifying &&
                    !isDeckEditing &&
                    !isStyleSwitchLocked
                  }
                  onSelectorSelected={setSelectedElement}
                  onElementMoved={onElementMoved}
                  onElementSelected={onElementSelected}
                  onInspectExit={() => {
                    if (isAnimationSelecting && selectedSelector) {
                      clearSelectedElement()
                      return
                    }
                    setInteractionMode('preview')
                    setWorkspaceTab('preview')
                    onCancelElementEdit()
                  }}
                  onDidReload={handleDidReload}
                  onDeleteRequest={onDeleteRequest}
                />
              </div>
            )}

            {isEditing && !isPageEditing && !isPageBeautifying && (
              <EditorGuidesOverlay
                selectedPageId={selectedPage.pageId}
                frameRef={frameRef}
                canvasHostRef={canvasHostRef}
                previewIframeRef={previewIframeRef}
                reloadSignal={previewReloadSignal}
                slideSize={slideSize}
              />
            )}
            {isStyleSwitchPageRunning && (
              <div
                className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-3 bg-background/75 text-center text-primary backdrop-blur-[1px]"
                aria-live="polite"
              >
                <Loader2 className="h-7 w-7 animate-spin" />
                <div className="max-w-sm px-6 text-sm font-medium">
                  {t('sessionDetail.styleSwitching')}
                </div>
              </div>
            )}
            {pageEditJob && isPageEditing && (
              <div
                className="absolute inset-0 z-30 flex flex-col items-center justify-center gap-3 bg-background/75 text-center text-primary backdrop-blur-[1px]"
                aria-live="polite"
              >
                <Loader2 className="h-7 w-7 animate-spin" />
                <div className="max-w-sm px-6 text-sm font-medium">
                  {pageEditJob.label || t('sessionDetail.activityProcessing')}
                </div>
                <div className="text-xs tabular-nums text-primary">
                  {Math.round(pageEditJob.progress)}%
                </div>
              </div>
            )}
            {pageBeautifyJob && isPageBeautifying && (
              <div
                className="absolute inset-0 z-30 flex flex-col items-center justify-center gap-3 bg-background/75 text-center text-primary backdrop-blur-[1px]"
                aria-live="polite"
              >
                <Loader2 className="h-7 w-7 animate-spin" />
                <div className="max-w-sm px-6 text-sm font-medium">
                  {pageBeautifyJob.label || t('sessionDetail.pageBeautifying')}
                </div>
                <div className="text-xs tabular-nums text-primary">
                  {Math.round(pageBeautifyJob.progress)}%
                </div>
              </div>
            )}
            {selectedPage.status === 'failed' && (
              <div className="absolute bottom-5 left-5 z-20 max-w-[520px] rounded-md bg-[var(--ui-danger-soft)] px-3 py-2 text-xs text-destructive shadow-[0_10px_24px_rgb(var(--ui-shadow-color)/0.12)] backdrop-blur-sm">
                {t('sessionDetail.failedPageHint')}
              </div>
            )}
          </div>
        ) : (
          <div className="relative flex h-full min-h-[420px] flex-col items-center justify-center gap-4 rounded-md bg-background/85 text-center text-primary shadow-[inset_0_0_0_1px_var(--ui-border)]">
            <Sparkles className="h-7 w-7 text-primary" />
            <div className="space-y-1">
              <p className="text-base font-medium text-foreground">
                {t('sessionDetail.emptyPreviewTitle')}
              </p>
              <p className="text-sm">{t('sessionDetail.briefHint')}</p>
            </div>
          </div>
        )}
      </div>
    </main>
  )
})

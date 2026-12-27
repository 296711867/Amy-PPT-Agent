import { useCallback, useEffect, useMemo, useRef, useState, forwardRef, useImperativeHandle } from 'react'
import { AlertTriangle, Loader2, RefreshCw } from 'lucide-react'
import {
  EDIT_MODE_CONSOLE_PREFIX,
  INSPECTOR_CONSOLE_PREFIX,
  type EditableElementSnapshot,
  type EditModeMovePayload,
  type EditSnapPoints,
  type EditSnapSettings,
  type EditTextTarget,
  type EditSelectionPayload,
  type PresentationEditorOperation,
  type PresentationEditorOperationResult,
  type PresentationElementSnapshot
} from '@arcsin1/presentation-editor-runtime'
import { ipc } from '@renderer/lib/ipc'
import {
  normalizeEditModeLayoutIsland,
  type EditModeLayoutIsland
} from '@renderer/lib/presentation-layout-island'
import { useT } from '@renderer/i18n'
import { useHtmlEditorStore } from '../../store/htmlEditorStore'
import { Button } from '../ui/Button'
import { useWebviewLoadError } from '../../hooks/useWebviewLoadError'
import {
  resolvePageHtmlPath,
  useResolvedPreviewUrl
} from '../presentation-webview/webview-utils'
import { usePresentationWebviewRuntime } from '../presentation-webview/usePresentationWebviewRuntime'
import { createWebviewCommands } from '../preview/webview-commands'
import {
  HtmlEditorGuidesOverlay,
  type GuidesSnapBridge,
  EDITOR_INSET
} from './HtmlEditorGuidesOverlay'
import type { InteractionMode } from '@renderer/store'
import type { InsertChartSeries } from '../session-detail/workspace/insert-charts'

export interface HtmlEditorCanvasHandle {
  patchPageContent: (pageId: string, newHtml: string) => void
  liveUpdateElement: (
    selector: string,
    patch: {
      html?: string
      text?: string
      textTarget?: EditTextTarget
      formula?: {
        latex: string
        html: string
        displayMode: boolean
        originalLatex?: string
      }
      chart?: {
        type: string
        title: string
        labels: string[]
        values: number[]
        series: InsertChartSeries[]
        primaryColor: string
        accentColor: string
        textColor: string
        smooth: boolean
        horizontal: boolean
        stacked: boolean
        areaFill: boolean
        showPoints: boolean
        showLegend: boolean
        doughnutCutout: number
        radarFill: boolean
        configJson: string
      }
      style?: { color?: string; fontSize?: string; fontWeight?: string; textAlign?: string }
    }
  ) => void
  applyElementProperties: (
    selector: string,
    patch: {
      style?: {
        zIndex?: number
        opacity?: number
        backgroundColor?: string
        color?: string
        fontSize?: string
        fontWeight?: string
        textAlign?: string
        objectFit?: string
      }
      attrs?: {
        alt?: string
        poster?: string
        controls?: boolean
        muted?: boolean
        loop?: boolean
        autoplay?: boolean
        playsInline?: boolean
        preload?: string
      }
    }
  ) => void
  setElementLayout: (
    selector: string,
    layout: { x?: number; y?: number; width?: number; height?: number }
  ) => void
  restoreEditModeSelection: (selector: string) => Promise<boolean>
  restoreInspectorSelection: (selector: string) => Promise<boolean>
  clearEditModeSelection: () => void
  hideElement: (selector: string) => void
  showElement: (selector: string) => void
  applyDragStyle: (
    selector: string,
    style: {
      x: number
      y: number
      width?: number
      height?: number
      isAbsoluteMode?: boolean
    }
  ) => void
  applyLayoutIsland: (layoutIsland: EditModeLayoutIsland) => void
  applyZIndex: (selector: string, zIndex: number) => void
  copyElement: (
    selector: string,
    newBlockId: string
  ) => Promise<{ selector: string; htmlFragment: string } | null>
  ensureChartJs: () => Promise<boolean>
  readElementHtml: (selector: string) => Promise<string>
  readElementSnapshot: (selector: string) => Promise<EditableElementSnapshot | null>
  inspectElement: (selector: string) => Promise<PresentationElementSnapshot | null>
  applyElementOperations: (
    selector: string,
    operations: PresentationEditorOperation[]
  ) => Promise<PresentationEditorOperationResult[]>
  readElementLayout: (selector: string) => Promise<{
    isAbsoluteMode: boolean
    x: number
    y: number
    width: number
    height: number
    visualX?: number
    visualY?: number
    layoutIsland?: EditModeLayoutIsland
  } | null>
  applyChildUpdates: (
    selector: string,
    childUpdates: Array<{ path: number[]; width?: number; height?: number }>
  ) => void
  injectElement: (
    parentSelector: string,
    htmlFragment: string,
    insertIndex?: number,
    selectAfterInsert?: boolean
  ) => Promise<boolean>
  setEditSnapSettings: (settings: EditSnapSettings) => Promise<boolean>
  readEditSnapPoints: () => Promise<EditSnapPoints>
}

export const HtmlEditorCanvas = forwardRef<
  HtmlEditorCanvasHandle,
  {
    html?: string
    src?: string
    title: string
    htmlPath?: string
    pageId?: string
    inspecting?: boolean
    inspectable?: boolean
    editMode?: boolean
    thumbnail?: boolean
    interactionMode?: InteractionMode
    designWidth?: number
    reloadSignal?: number
    onSelectorSelected?: (
      selector: string,
      label: string,
      elementTag?: string,
      elementText?: string
    ) => void
    onElementMoved?: (payload: EditModeMovePayload) => void
    onElementSelected?: (payload: EditSelectionPayload) => void
    onInspectExit?: () => void
    onDidReload?: () => void
    onDeleteRequest?: (selector: string) => void
  }
>(function HtmlEditorCanvas(
  {
    src,
    title,
    htmlPath,
    pageId,
    inspecting = false,
    inspectable = false,
    editMode = false,
    thumbnail = false,
    interactionMode,
    designWidth = 1280,
    reloadSignal = 0,
    onSelectorSelected,
    onElementMoved,
    onElementSelected,
    onInspectExit,
    onDidReload,
    onDeleteRequest
  },
  ref
) {
  const t = useT()
  const containerRef = useRef<HTMLDivElement | null>(null)
  const inspectorInjectedRef = useRef(false)
  const editModeInjectedRef = useRef(false)
  const previewScaleRef = useRef(1)
  const [transform, setTransform] = useState('scale(1)')
  const [previewScale, setPreviewScale] = useState(1)
  const [contentHeight, setContentHeight] = useState(720)
  const [revisionKey, setRevisionKey] = useState(0)
  const wrapperRef = useRef<HTMLDivElement | null>(null)
  const rootRef = useRef<HTMLDivElement | null>(null)
  const snapBridgeRef = useRef<GuidesSnapBridge | null>(null)

  useEffect(() => {
    previewScaleRef.current = previewScale
  }, [previewScale])

  const pageHtmlPath = resolvePageHtmlPath(htmlPath, pageId)
  const resolvedPreview = useResolvedPreviewUrl({
    pageHtmlPath,
    src,
    pageId,
    thumbnail,
    revision: `${reloadSignal}-${revisionKey}`,
    bridge: true
  })

  const {
    iframeRef,
    iframeElement,
    iframeReady,
    handleIframeRef: handleRuntimeIframeRef,
    sendCommand,
    postCommand,
    subscribeConsoleMessage,
    waitForIframeReady,
    reloadIgnoringCache: runtimeReload
  } = usePresentationWebviewRuntime('HtmlEditorCanvas', resolvedPreview.origin)

  const handleRetry = useCallback(() => {
    setRevisionKey((n) => n + 1)
    runtimeReload()
  }, [runtimeReload])

  const previewLoad = useWebviewLoadError(
    iframeElement,
    resolvedPreview.url,
    resolvedPreview.error,
    handleRetry
  )

  const currentInteractionMode: InteractionMode =
    interactionMode || (editMode ? 'edit' : inspecting ? 'ai-inspect' : 'preview')
  const pointerEnabled = inspectable

  const ensureAnchoredAnchor = useCallback(
    async (args: {
      selector: string
      elementTag?: string
      elementText?: string
      reason: 'inspect' | 'drag' | 'text-edit'
      formula?: EditableElementSnapshot['formula']
    }): Promise<{ selector: string; blockId?: string }> => {
      if (!pageHtmlPath || !pageId) {
        throw new Error('Cannot anchor element without page path and page id')
      }
      const existingBlockId = args.selector.match(/\[data-block-id="([^"]+)"\]/)?.[1]
      if (existingBlockId) return { selector: args.selector, blockId: existingBlockId }
      try {
        const result = await ipc.ensureHtmlAnchor({
          html: useHtmlEditorStore.getState().html,
          pageId,
          selector: args.selector,
          elementTag: args.elementTag,
          formula: args.formula
        })
        if (result.changed) {
          useHtmlEditorStore.getState().setHtml(result.html)
        }
        if (result.changed && result.blockId) {
          postCommand('cmd:ensureBlockAnchor', {
            selector: args.selector,
            blockId: result.blockId,
            latex: args.formula?.latex || ''
          })
        }
        return { selector: result.selector || args.selector, blockId: result.blockId }
      } catch {
        throw new Error('Failed to anchor selected element')
      }
    },
    [pageHtmlPath, pageId, postCommand]
  )

  const handleIframeRef = useCallback(
    (node: HTMLIFrameElement | null): void => {
      inspectorInjectedRef.current = false
      editModeInjectedRef.current = false
      handleRuntimeIframeRef(node)
    },
    [handleRuntimeIframeRef]
  )

  const baseCommands = useMemo(
    () => createWebviewCommands({ sendCommand, postCommand }),
    [sendCommand, postCommand]
  )

  useImperativeHandle(
    ref,
    () => ({
      ...baseCommands,
      async ensureChartJs(): Promise<boolean> {
        const iframe = await waitForIframeReady()
        if (!iframe) return false
        try {
          return Boolean(await sendCommand<boolean>('cmd:ensureChartJs'))
        } catch {
          return false
        }
      },
      async injectElement(
        parentSelector: string,
        htmlFragment: string,
        insertIndex = -1,
        selectAfterInsert = true
      ): Promise<boolean> {
        const iframe = await waitForIframeReady()
        if (!iframe) return false
        try {
          return Boolean(
            await sendCommand<boolean>('cmd:injectElement', {
              parentSelector,
              htmlFragment,
              insertIndex,
              selectAfterInsert
            })
          )
        } catch {
          return false
        }
      }
    }),
    [baseCommands, sendCommand, waitForIframeReady]
  )

  useEffect(() => {
    if (!iframeElement || !inspectable || !iframeReady) return
    if (inspecting) {
      postCommand('runtime:initInspector', {
        mode: currentInteractionMode === 'animation-select' ? 'animation-select' : 'inspect'
      })
      inspectorInjectedRef.current = true
    } else if (inspectorInjectedRef.current) {
      postCommand('runtime:cleanupInspector')
      inspectorInjectedRef.current = false
    }
    return () => {
      if (!inspectorInjectedRef.current) return
      postCommand('runtime:cleanupInspector')
      inspectorInjectedRef.current = false
    }
  }, [inspectable, inspecting, currentInteractionMode, iframeReady, resolvedPreview.url, iframeElement, postCommand])

  const onDidReloadRef = useRef(onDidReload)
  onDidReloadRef.current = onDidReload

  useEffect(() => {
    if (!iframeElement || !inspectable || !iframeReady) return
    if (editMode) {
      postCommand('runtime:initEditMode', { previewScale: previewScaleRef.current })
      editModeInjectedRef.current = true
      onDidReloadRef.current?.()
    } else if (editModeInjectedRef.current) {
      postCommand('runtime:cleanupEditMode')
      editModeInjectedRef.current = false
    }
    return () => {
      if (!editModeInjectedRef.current) return
      postCommand('runtime:cleanupEditMode')
      editModeInjectedRef.current = false
    }
  }, [inspectable, editMode, iframeReady, resolvedPreview.url, iframeElement, postCommand])

  useEffect(() => {
    if (!iframeElement || !inspectable || !editMode || !iframeReady) return
    postCommand('runtime:setPreviewScale', { previewScale })
  }, [editMode, inspectable, previewScale, iframeReady, iframeElement, postCommand])

  const onSelectorSelectedRef = useRef(onSelectorSelected)
  onSelectorSelectedRef.current = onSelectorSelected
  const onElementMovedRef = useRef(onElementMoved)
  onElementMovedRef.current = onElementMoved
  const movedChainRef = useRef<Promise<unknown>>(Promise.resolve())
  const onElementSelectedRef = useRef(onElementSelected)
  onElementSelectedRef.current = onElementSelected
  const onInspectExitRef = useRef(onInspectExit)
  onInspectExitRef.current = onInspectExit
  const onDeleteRequestRef = useRef(onDeleteRequest)
  onDeleteRequestRef.current = onDeleteRequest

  useEffect(() => {
    const iframe = iframeElement
    if (!iframe || !inspectable) return

    const handleConsoleMessage = (payloadText: string): void => {
      if (typeof payloadText !== 'string') return
      const isInspectorMessage = payloadText.startsWith(INSPECTOR_CONSOLE_PREFIX)
      const isEditModeMessage = payloadText.startsWith(EDIT_MODE_CONSOLE_PREFIX)
      if (!isInspectorMessage && !isEditModeMessage) return
      const prefixLength = isInspectorMessage
        ? INSPECTOR_CONSOLE_PREFIX.length
        : EDIT_MODE_CONSOLE_PREFIX.length
      const raw = payloadText.slice(prefixLength).trim()
      if (!raw) return
      try {
        const parsed = JSON.parse(raw) as Record<string, any>

        if (isInspectorMessage && parsed.type === 'selected' && parsed.selector) {
          if (parsed.mode === 'animation-select' && parsed.formula) {
            void (async () => {
              const anchor = await ensureAnchoredAnchor({
                selector: parsed.selector || '',
                elementTag: parsed.elementTag,
                elementText: parsed.elementText,
                reason: 'inspect',
                formula: parsed.formula
              })
              if (iframeRef.current !== iframe) return
              onSelectorSelectedRef.current?.(
                anchor.selector,
                anchor.selector,
                parsed.elementTag,
                parsed.elementText
              )
            })().catch(() => {})
            return
          }
          if (iframeRef.current !== iframe) return
          onSelectorSelectedRef.current?.(
            parsed.selector,
            parsed.label || parsed.selector,
            parsed.elementTag,
            parsed.elementText
          )
          return
        }

        if (isEditModeMessage && parsed.type === 'selected' && parsed.selector) {
          void (async () => {
            const anchor = await ensureAnchoredAnchor({
              selector: parsed.selector || '',
              elementTag: parsed.elementTag,
              elementText: parsed.elementText,
              reason: 'drag',
              formula: parsed.snapshot?.formula
            })
            if (iframeRef.current !== iframe) return
            const textTarget =
              parsed.textTarget && parsed.textTarget.parentSelector === parsed.selector
                ? { ...parsed.textTarget, parentSelector: anchor.selector }
                : parsed.textTarget
            onElementSelectedRef.current?.({
              selector: anchor.selector,
              blockId: anchor.blockId || parsed.blockId,
              label: anchor.selector,
              elementTag: parsed.elementTag || '',
              elementText: parsed.elementText || '',
              kind: parsed.kind,
              capabilities: parsed.capabilities,
              snapshot: parsed.snapshot
                ? {
                    ...parsed.snapshot,
                    selector: anchor.selector,
                    blockId: anchor.blockId || parsed.snapshot.blockId || parsed.blockId
                  }
                : parsed.snapshot,
              isText: Boolean(parsed.isText),
              text: typeof parsed.text === 'string' ? parsed.text : '',
              html: typeof parsed.html === 'string' ? parsed.html : '',
              textTarget,
              style: parsed.style || {},
              bounds: parsed.bounds,
              translateX: Number(parsed.translateX || 0),
              translateY: Number(parsed.translateY || 0),
              zIndex: typeof parsed.zIndex === 'number' ? parsed.zIndex : undefined,
              editability: parsed.editability || undefined
            })
          })().catch(() => {})
          return
        }

        if (isEditModeMessage && parsed.type === 'pre-anchor' && parsed.selector) {
          void (async () => {
            let anchorResult: { selector: string; blockId?: string }
            try {
              anchorResult = await ensureAnchoredAnchor({
                selector: parsed.selector || '',
                elementTag: parsed.elementTag,
                reason: 'drag',
                formula: parsed.snapshot?.formula
              })
            } catch {
              return
            }
            if (iframeRef.current !== iframe) return
            postCommand('cmd:resolveEditModeAnchor', { anchorResult })
          })().catch(() => {})
          return
        }

        if (isEditModeMessage && parsed.type === 'moved' && parsed.selector) {
          movedChainRef.current = movedChainRef.current
            .catch(() => {})
            .then(() =>
              (async () => {
                const anchor = await ensureAnchoredAnchor({
                  selector: parsed.selector || '',
                  elementTag: parsed.elementTag,
                  reason: 'drag',
                  formula: parsed.snapshot?.formula
                })
                if (iframeRef.current !== iframe) return
                onElementMovedRef.current?.({
                  selector: anchor.selector,
                  blockId: anchor.blockId || parsed.blockId,
                  label: anchor.selector,
                  elementTag: parsed.elementTag || '',
                  layoutMode: parsed.layoutMode,
                  x: Number(parsed.x || 0),
                  y: Number(parsed.y || 0),
                  deltaX: Number(parsed.deltaX || 0),
                  deltaY: Number(parsed.deltaY || 0),
                  visualX: parsed.visualX === undefined ? undefined : Number(parsed.visualX),
                  visualY: parsed.visualY === undefined ? undefined : Number(parsed.visualY),
                  width: parsed.width === undefined ? undefined : Number(parsed.width),
                  height: parsed.height === undefined ? undefined : Number(parsed.height),
                  layoutIsland: normalizeEditModeLayoutIsland(parsed.layoutIsland),
                  childUpdates: Array.isArray(parsed.childUpdates)
                    ? parsed.childUpdates
                        .map((item: { path?: unknown; width?: unknown; height?: unknown }) => ({
                          path: Array.isArray(item.path)
                            ? item.path
                                .map((value) => Number(value))
                                .filter((value) => Number.isInteger(value) && value >= 0)
                            : [],
                          width: item.width === undefined ? undefined : Number(item.width),
                          height: item.height === undefined ? undefined : Number(item.height)
                        }))
                        .filter(
                          (item: { path: number[]; width?: number; height?: number }) =>
                            item.path.length > 0 &&
                            (item.width !== undefined || item.height !== undefined)
                        )
                    : undefined
                })
              })()
            )
            .catch(() => {})
          return
        }

        if (parsed.type === 'exit') {
          onInspectExitRef.current?.()
        }

        if (isEditModeMessage && parsed.type === 'delete-request' && parsed.selector) {
          onDeleteRequestRef.current?.(parsed.selector)
        }
      } catch {
        // ignore parse error
      }
    }

    return subscribeConsoleMessage(handleConsoleMessage)
  }, [inspectable, iframeElement, iframeRef, ensureAnchoredAnchor, postCommand, subscribeConsoleMessage])

  useEffect(() => {
    const el = containerRef.current
    if (!el) return
    const updateScale = (): void => {
      const { width } = el.getBoundingClientRect()
      const nextScaleRaw = width / designWidth
      const nextScale = Number.isFinite(nextScaleRaw) && nextScaleRaw > 0 ? nextScaleRaw : 1
      setPreviewScale(nextScale)
      setTransform(`scale(${nextScale})`)
    }
    updateScale()
    const observer = new ResizeObserver(updateScale)
    observer.observe(el)
    return () => observer.disconnect()
  }, [designWidth])

  useEffect(() => {
    if (!iframeReady) return
    const measure = async (): Promise<void> => {
      try {
        const h = await sendCommand<number>('cmd:measureContentHeight')
        if (typeof h === 'number' && h > 0) {
          setContentHeight((prev) => (Math.abs(prev - h) > 1 ? h : prev))
        }
      } catch {
        // ignore
      }
    }
    void measure()
    const id = window.setInterval(() => void measure(), 1000)
    return () => window.clearInterval(id)
  }, [iframeReady, sendCommand])

  snapBridgeRef.current = {
    setEditSnapSettings: baseCommands.setEditSnapSettings,
    readEditSnapPoints: baseCommands.readEditSnapPoints
  }

  return (
    <div ref={rootRef} className="relative h-full w-full rounded-[inherit] bg-[#f5f1e8]">
      <div
        ref={containerRef}
        className={`absolute overflow-x-hidden overflow-y-auto transition-opacity duration-150 ${
          iframeReady ? 'opacity-100' : 'opacity-0'
        }`}
        style={
          editMode ? { top: EDITOR_INSET, left: EDITOR_INSET, right: 0, bottom: 0 } : { inset: 0 }
        }
      >
        {resolvedPreview.url ? (
          <div
            ref={wrapperRef}
            style={{ position: 'relative', width: '100%', height: contentHeight * previewScale }}
          >
            <iframe
              ref={handleIframeRef}
              src={resolvedPreview.url}
              tabIndex={thumbnail ? -1 : 0}
              title={title}
              sandbox="allow-scripts allow-same-origin"
              className={`absolute left-0 top-0 origin-top-left border-0 ${
                pointerEnabled ? 'pointer-events-auto' : 'pointer-events-none'
              } ${editMode ? 'cursor-move' : inspecting ? 'cursor-crosshair' : ''}`}
              style={{ width: designWidth, height: contentHeight, transform }}
            />
          </div>
        ) : null}
      </div>
      {previewLoad.error ? (
        <div
          className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 bg-[#f5f1e8]/95 px-6 text-center text-[#7c786b]"
          role="alert"
        >
          <AlertTriangle className="h-5 w-5 text-[#a86d52]" aria-hidden="true" />
          <p className="text-sm font-medium text-[#514d43]">
            {t('sessionDetail.htmlEditorLoadFailed')}
          </p>
          <p className="max-w-[min(78%,520px)] text-xs leading-5 text-[#7c786b]">
            {previewLoad.error}
          </p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={previewLoad.retry}
            className="gap-2"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            {t('sessionDetail.retryHtmlEditor')}
          </Button>
        </div>
      ) : resolvedPreview.url && !iframeReady ? (
        <div
          className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-5 bg-[#f5f1e8] text-[#7c786b]"
          aria-busy="true"
          aria-live="polite"
        >
          <Loader2 className="h-5 w-5 animate-spin text-[#d9685a]" aria-hidden="true" />
          <span className="text-sm">{t('common.loading')}</span>
        </div>
      ) : null}
      {editMode && resolvedPreview.url ? (
        <HtmlEditorGuidesOverlay
          rootRef={rootRef}
          scrollRef={containerRef}
          hostRef={wrapperRef}
          previewIframeRef={snapBridgeRef}
          designWidth={designWidth}
          contentHeight={contentHeight}
          scale={previewScale}
          selectedPageId={pageId ?? ''}
          reloadSignal={reloadSignal}
        />
      ) : null}
    </div>
  )
})

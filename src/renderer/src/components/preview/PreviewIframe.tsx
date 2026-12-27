import { useCallback, useEffect, useMemo, useRef, useState, forwardRef, useImperativeHandle } from 'react'
import { AlertTriangle, RefreshCw } from 'lucide-react'
import type { EditModeMovePayload, EditSelectionPayload } from '@arcsin1/presentation-editor-runtime'
import type { InteractionMode } from '@renderer/store'
import type { SelectedElementRuntimeContext } from '@shared/generation'
import { requireSlideSize, type SlideSizePreset } from '@shared/slide-size'
import { useT } from '@renderer/i18n'
import { Button } from '../ui/Button'
import { useWebviewLoadError } from '../../hooks/useWebviewLoadError'
import {
  resolvePageHtmlPath,
  useResolvedPreviewUrl
} from '../presentation-webview/webview-utils'
import { usePresentationWebviewRuntime } from '../presentation-webview/usePresentationWebviewRuntime'
import {
  createWebviewCommands,
  inspectPresentationElement,
  type PreviewIframeHandle
} from './webview-commands'
import { usePreviewConsoleRouter } from './usePreviewConsoleRouter'
import { isCurrentInspectorSelectionRequest } from './PreviewIframeHelpers'

export type { PreviewIframeHandle } from './webview-commands'
export { isCurrentInspectorSelectionRequest }

export const PreviewIframe = forwardRef<
  PreviewIframeHandle,
  {
    html?: string
    src?: string
    title: string
    htmlPath?: string
    sessionId?: string
    pageId?: string
    inspecting?: boolean
    inspectable?: boolean
    editMode?: boolean
    thumbnail?: boolean
    interactionMode?: InteractionMode
    slideSize: SlideSizePreset
    onSelectorSelected?: (
      selector: string,
      label: string,
      elementTag?: string,
      elementText?: string,
      selectedElementContext?: SelectedElementRuntimeContext | null
    ) => void
    onElementMoved?: (payload: EditModeMovePayload) => void
    onElementSelected?: (payload: EditSelectionPayload) => void
    onInspectExit?: () => void
    onDidReload?: () => void
    onDeleteRequest?: (selector: string) => void
  }
>(function PreviewIframe(
  {
    src,
    title,
    htmlPath,
    sessionId,
    pageId,
    inspecting = false,
    inspectable = false,
    editMode = false,
    thumbnail = false,
    interactionMode,
    slideSize: slideSizeInput,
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
  const slideSize = requireSlideSize(slideSizeInput)
  const containerRef = useRef<HTMLDivElement | null>(null)
  const inspectorInjectedRef = useRef(false)
  const editModeInjectedRef = useRef(false)
  const inspectorSelectionRequestRef = useRef(0)
  const inspectorActiveRef = useRef(inspecting)
  const previewScaleRef = useRef(1)
  const [previewScale, setPreviewScale] = useState(1)
  const [frameBox, setFrameBox] = useState({ offsetX: 0, offsetY: 0, width: 0, height: 0 })

  useEffect(() => {
    previewScaleRef.current = previewScale
  }, [previewScale])

  const pageHtmlPath = resolvePageHtmlPath(htmlPath, pageId)
  const [revisionKey, setRevisionKey] = useState(0)

  const resolvedPreview = useResolvedPreviewUrl({
    pageHtmlPath,
    src,
    sessionId,
    pageId,
    thumbnail,
    revision: revisionKey,
    bridge: !thumbnail
  })

  const {
    iframeRef,
    iframeElement,
    iframeReady,
    handleIframeRef: handleRuntimeIframeRef,
    sendCommand,
    postCommand,
    subscribeConsoleMessage,
    reloadIgnoringCache: runtimeReload
  } = usePresentationWebviewRuntime('PreviewIframe', resolvedPreview.origin, () => {
    inspectorSelectionRequestRef.current += 1
  })

  const reloadIgnoringCache = useCallback((): void => {
    setRevisionKey((n) => n + 1)
    runtimeReload()
  }, [runtimeReload])

  const previewLoad = useWebviewLoadError(
    iframeElement,
    resolvedPreview.url,
    resolvedPreview.error,
    reloadIgnoringCache
  )

  const currentInteractionMode: InteractionMode =
    interactionMode || (editMode ? 'edit' : inspecting ? 'ai-inspect' : 'preview')
  const inspectorInteractionModeRef = useRef(currentInteractionMode)
  inspectorActiveRef.current = inspecting
  inspectorInteractionModeRef.current = currentInteractionMode
  const pointerEnabled = inspectable

  const handleIframeRef = useCallback(
    (node: HTMLIFrameElement | null): void => {
      inspectorSelectionRequestRef.current += 1
      inspectorInjectedRef.current = false
      editModeInjectedRef.current = false
      handleRuntimeIframeRef(node)
    },
    [handleRuntimeIframeRef]
  )

  const inspectElementInIframe = useCallback(
    (selector: string) => inspectPresentationElement(sendCommand, selector),
    [sendCommand]
  )

  const commands = useMemo(
    () => createWebviewCommands({ sendCommand, postCommand }),
    [sendCommand, postCommand]
  )

  useImperativeHandle(
    ref,
    () => ({
      reloadIgnoringCache,
      ...commands
    }),
    [commands, reloadIgnoringCache]
  )

  usePreviewConsoleRouter({
    iframeElement,
    inspectable,
    pageHtmlPath,
    pageId,
    iframeRef,
    postCommand,
    subscribeConsoleMessage,
    inspectorSelectionRequestRef,
    inspectorActiveRef,
    inspectorInteractionModeRef,
    inspectPresentationElement: inspectElementInIframe,
    onSelectorSelected,
    onElementMoved,
    onElementSelected,
    onInspectExit,
    onDeleteRequest
  })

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
      inspectorSelectionRequestRef.current += 1
      if (!inspectorInjectedRef.current) return
      postCommand('runtime:cleanupInspector')
      inspectorInjectedRef.current = false
    }
  }, [
    inspectable,
    inspecting,
    currentInteractionMode,
    iframeReady,
    resolvedPreview.url,
    iframeElement,
    postCommand
  ])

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

  useEffect(() => {
    const el = containerRef.current
    if (!el) return

    const updateScale = (): void => {
      const { width, height } = el.getBoundingClientRect()
      const nextScaleRaw = Math.min(width / slideSize.width, height / slideSize.height)
      const nextScale = Number.isFinite(nextScaleRaw) && nextScaleRaw > 0 ? nextScaleRaw : 1
      const offsetX = Math.max(0, (width - slideSize.width * nextScale) / 2)
      const offsetY = Math.max(0, (height - slideSize.height * nextScale) / 2)
      setPreviewScale(nextScale)
      setFrameBox({
        offsetX,
        offsetY,
        width: slideSize.width * nextScale,
        height: slideSize.height * nextScale
      })
    }

    updateScale()
    const observer = new ResizeObserver(updateScale)
    observer.observe(el)
    return () => observer.disconnect()
  }, [slideSize.height, slideSize.width])

  return (
    <div
      ref={containerRef}
      className={
        thumbnail
          ? 'relative h-full w-full overflow-hidden rounded-[inherit] bg-[var(--ui-surface-muted)]/40'
          : 'relative h-full w-full overflow-visible bg-transparent'
      }
    >
      {resolvedPreview.url ? (
        <div
          className={
            thumbnail
              ? 'absolute overflow-hidden bg-white'
              : 'absolute overflow-hidden rounded-[6px] bg-white ring-1 ring-black/[0.08] shadow-[0_20px_50px_-14px_rgb(var(--ui-shadow-color)/0.22),0_4px_14px_-4px_rgb(var(--ui-shadow-color)/0.08)]'
          }
          style={{
            left: frameBox.offsetX,
            top: frameBox.offsetY,
            width: frameBox.width || '100%',
            height: frameBox.height || '100%'
          }}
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
            style={{
              width: slideSize.width,
              height: slideSize.height,
              transform: `scale(${previewScale})`
            }}
          />
        </div>
      ) : null}
      {previewLoad.error ? (
        <div
          className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 rounded-xl bg-[var(--ui-surface-solid)]/95 px-6 text-center text-muted-foreground"
          role="alert"
        >
          <AlertTriangle className="h-5 w-5 text-warning" aria-hidden="true" />
          <p className="text-sm font-medium text-foreground">{t('sessionDetail.previewLoadFailed')}</p>
          <p className="max-w-[min(78%,520px)] text-xs leading-5 text-muted-foreground">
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
            {t('sessionDetail.retryPreview')}
          </Button>
        </div>
      ) : null}
    </div>
  )
})

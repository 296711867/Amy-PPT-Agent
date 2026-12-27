/** PreviewIframe 的事件消息路由：通过隔离预览源受控消息接收选中/移动/删除事件并锚定分发。 */
import { useEffect, useRef } from 'react'
import {
  EDIT_MODE_CONSOLE_PREFIX,
  INSPECTOR_CONSOLE_PREFIX,
  type EditableElementSnapshot,
  type EditModeMovePayload,
  type EditTextTarget,
  type EditSelectionPayload,
  type PresentationElementSnapshot
} from '@arcsin1/presentation-editor-runtime'
import type { PreviewCommandType } from '@shared/preview-protocol'
import { ipc } from '@renderer/lib/ipc'
import { buildSelectedElementRuntimeContext } from '@renderer/lib/presentation-element-context'
import { normalizeEditModeLayoutIsland } from '@renderer/lib/presentation-layout-island'
import type { InteractionMode } from '@renderer/store'
import type { SelectedElementRuntimeContext } from '@shared/generation'
import { isCurrentInspectorSelectionRequest } from './PreviewIframeHelpers'

export type PreviewConsoleRouterArgs = {
  iframeElement: HTMLIFrameElement | null
  inspectable: boolean
  pageHtmlPath?: string
  pageId?: string
  iframeRef: { current: HTMLIFrameElement | null }
  postCommand: (command: PreviewCommandType, payload?: Record<string, unknown>) => void
  subscribeConsoleMessage: (listener: (message: string) => void) => () => void
  inspectorSelectionRequestRef: { current: number }
  inspectorActiveRef: { current: boolean }
  inspectorInteractionModeRef: { current: InteractionMode }
  inspectPresentationElement: (selector: string) => Promise<PresentationElementSnapshot | null>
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
  onDeleteRequest?: (selector: string) => void
}

export const usePreviewConsoleRouter = (args: PreviewConsoleRouterArgs): void => {
  const {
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
    inspectPresentationElement
  } = args

  const onSelectorSelectedRef = useRef(args.onSelectorSelected)
  onSelectorSelectedRef.current = args.onSelectorSelected
  const onElementMovedRef = useRef(args.onElementMoved)
  onElementMovedRef.current = args.onElementMoved
  const movedChainRef = useRef<Promise<unknown>>(Promise.resolve())
  const onElementSelectedRef = useRef(args.onElementSelected)
  onElementSelectedRef.current = args.onElementSelected
  const onInspectExitRef = useRef(args.onInspectExit)
  onInspectExitRef.current = args.onInspectExit
  const onDeleteRequestRef = useRef(args.onDeleteRequest)
  onDeleteRequestRef.current = args.onDeleteRequest

  useEffect(() => {
    const iframe = iframeElement
    if (!iframe || !inspectable) return

    const ensureAnchoredAnchor = async (anchorArgs: {
      selector: string
      elementTag?: string
      elementText?: string
      reason: 'inspect' | 'drag' | 'text-edit'
      formula?: EditableElementSnapshot['formula']
    }): Promise<{ selector: string; blockId?: string }> => {
      if (!pageHtmlPath || !pageId) {
        throw new Error('Cannot anchor element without page path and page id')
      }
      const existingBlockId = anchorArgs.selector.match(/\[data-block-id="([^"]+)"\]/)?.[1]
      if (existingBlockId) return { selector: anchorArgs.selector, blockId: existingBlockId }
      try {
        const result = await ipc.ensureElementAnchor({
          htmlPath: pageHtmlPath,
          pageId,
          selector: anchorArgs.selector,
          elementTag: anchorArgs.elementTag,
          elementText: anchorArgs.elementText,
          reason: anchorArgs.reason,
          formula: anchorArgs.formula
        })
        if (result.changed && result.blockId) {
          postCommand('cmd:ensureBlockAnchor', {
            selector: anchorArgs.selector,
            blockId: result.blockId,
            latex: anchorArgs.formula?.latex || ''
          })
        }
        return { selector: result.selector || anchorArgs.selector, blockId: result.blockId }
      } catch {
        throw new Error('Failed to anchor selected element')
      }
    }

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
        const parsed = JSON.parse(raw) as {
          type?: string
          mode?: 'inspect' | 'text-edit' | 'animation-select'
          selector?: string
          blockId?: string
          label?: string
          elementTag?: string
          elementText?: string
          formula?: EditableElementSnapshot['formula']
          kind?: EditSelectionPayload['kind']
          capabilities?: EditSelectionPayload['capabilities']
          snapshot?: EditSelectionPayload['snapshot']
          isText?: boolean
          layoutMode?: EditModeMovePayload['layoutMode']
          x?: number
          y?: number
          deltaX?: number
          deltaY?: number
          visualX?: number
          visualY?: number
          width?: number
          height?: number
          layoutIsland?: unknown
          childUpdates?: Array<{
            path: number[]
            width?: number
            height?: number
          }>
          text?: string
          html?: string
          textTarget?: EditTextTarget
          style?: EditSelectionPayload['style']
          bounds?: EditSelectionPayload['bounds']
          translateX?: number
          translateY?: number
          zIndex?: number
          editability?: EditSelectionPayload['editability']
        }

        if (isInspectorMessage && parsed.type === 'selected' && parsed.selector) {
          const selectedSelector = parsed.selector
          const requestId = ++inspectorSelectionRequestRef.current
          const selectionInteractionMode = inspectorInteractionModeRef.current
          if (parsed.mode === 'animation-select' && parsed.formula) {
            void (async () => {
              const anchor = await ensureAnchoredAnchor({
                selector: selectedSelector,
                elementTag: parsed.elementTag,
                elementText: parsed.elementText,
                reason: 'inspect',
                formula: parsed.formula
              })
              if (
                iframeRef.current !== iframe ||
                !isCurrentInspectorSelectionRequest({
                  requestId,
                  latestRequestId: inspectorSelectionRequestRef.current,
                  isInspectorActive: inspectorActiveRef.current,
                  selectionInteractionMode,
                  currentInteractionMode: inspectorInteractionModeRef.current
                })
              ) {
                return
              }
              onSelectorSelectedRef.current?.(
                anchor.selector,
                anchor.selector,
                parsed.elementTag,
                parsed.elementText
              )
            })().catch(() => {})
            return
          }
          void (async () => {
            const snapshot = await inspectPresentationElement(selectedSelector)
            if (
              iframeRef.current !== iframe ||
              !isCurrentInspectorSelectionRequest({
                requestId,
                latestRequestId: inspectorSelectionRequestRef.current,
                isInspectorActive: inspectorActiveRef.current,
                selectionInteractionMode,
                currentInteractionMode: inspectorInteractionModeRef.current
              })
            ) {
              return
            }
            onSelectorSelectedRef.current?.(
              selectedSelector,
              parsed.label || selectedSelector,
              parsed.elementTag,
              parsed.elementText,
              snapshot ? buildSelectedElementRuntimeContext(snapshot) : null
            )
          })().catch(() => {})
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
                        .map((item) => ({
                          path: Array.isArray(item.path)
                            ? item.path
                                .map((value) => Number(value))
                                .filter((value) => Number.isInteger(value) && value >= 0)
                            : [],
                          width: item.width === undefined ? undefined : Number(item.width),
                          height: item.height === undefined ? undefined : Number(item.height)
                        }))
                        .filter(
                          (item) =>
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
  }, [
    inspectable,
    pageHtmlPath,
    pageId,
    iframeElement,
    iframeRef,
    postCommand,
    subscribeConsoleMessage,
    inspectorSelectionRequestRef,
    inspectorActiveRef,
    inspectorInteractionModeRef,
    inspectPresentationElement
  ])
}

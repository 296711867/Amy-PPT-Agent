/** Typed postMessage protocol between the main Web App origin and the isolated Preview iframe origin. */

export const AMY_PREVIEW_PROTOCOL = 'amy-preview-v1' as const

export type PreviewCommandType =
  | 'runtime:initInspector'
  | 'runtime:cleanupInspector'
  | 'runtime:initEditMode'
  | 'runtime:cleanupEditMode'
  | 'runtime:setPreviewScale'
  | 'cmd:patchPageContent'
  | 'cmd:liveUpdateElement'
  | 'cmd:applyElementProperties'
  | 'cmd:setElementLayout'
  | 'cmd:setEditSnapSettings'
  | 'cmd:readEditSnapPoints'
  | 'cmd:readPageLayoutAudit'
  | 'cmd:restoreEditModeSelection'
  | 'cmd:restoreInspectorSelection'
  | 'cmd:clearEditModeSelection'
  | 'cmd:hideElement'
  | 'cmd:showElement'
  | 'cmd:applyDragStyle'
  | 'cmd:applyLayoutIsland'
  | 'cmd:applyZIndex'
  | 'cmd:copyElement'
  | 'cmd:readElementHtml'
  | 'cmd:readElementSnapshot'
  | 'cmd:inspectElement'
  | 'cmd:applyElementOperations'
  | 'cmd:readElementLayout'
  | 'cmd:applyChildUpdates'
  | 'cmd:injectElement'
  | 'cmd:ensureBlockAnchor'
  | 'cmd:resolveEditModeAnchor'
  | 'cmd:measureContentHeight'
  | 'cmd:ensureChartJs'
  | 'cmd:ensureImages'
  | 'cmd:ping'

export interface PreviewCommandMessage {
  protocol: typeof AMY_PREVIEW_PROTOCOL
  kind: 'command'
  requestId: string
  command: PreviewCommandType
  payload?: Record<string, unknown>
}

export interface PreviewResponseMessage {
  protocol: typeof AMY_PREVIEW_PROTOCOL
  kind: 'response'
  requestId: string
  ok: boolean
  result?: unknown
  error?: string
}

export interface PreviewEventMessage {
  protocol: typeof AMY_PREVIEW_PROTOCOL
  kind: 'event'
  event:
    | 'bridge-ready'
    | 'console-message'
    | 'content-height'
    | 'thumbnail-guard-ready'
    | 'thumbnail-media-ready'
    | 'thumbnail-media-error'
  message?: string
  height?: number
}

export type PreviewBridgeMessage =
  | PreviewCommandMessage
  | PreviewResponseMessage
  | PreviewEventMessage

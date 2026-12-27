/** PreviewIframe 的受控命令层：通过隔离预览源的 postMessage 协议发送类型化命令。 */
import { nanoid } from 'nanoid'
import type {
  EditableElementSnapshot,
  EditSnapPoints,
  EditSnapSettings,
  EditTextTarget,
  PresentationEditorOperation,
  PresentationEditorOperationResult,
  PresentationElementSnapshot
} from '@arcsin1/presentation-editor-runtime'
import type { PreviewCommandType } from '@shared/preview-protocol'
import type { EditModeLayoutIsland } from '@renderer/lib/presentation-layout-island'
import { normalizeEditModeLayoutIsland } from '@renderer/lib/presentation-layout-island'
import type { InsertChartSeries } from '../session-detail/workspace/insert-charts'

export interface PreviewIframeHandle {
  reloadIgnoringCache: () => void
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
  readElementHtml: (selector: string) => Promise<string>
  readElementSnapshot: (selector: string) => Promise<EditableElementSnapshot | null>
  inspectElement: (selector: string) => Promise<PresentationElementSnapshot | null>
  applyElementOperations: (
    selector: string,
    operations: PresentationEditorOperation[]
  ) => Promise<PresentationEditorOperationResult[]>
  readElementLayout: (
    selector: string
  ) => Promise<{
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
  ) => void
  setEditSnapSettings: (settings: EditSnapSettings) => Promise<boolean>
  readEditSnapPoints: () => Promise<EditSnapPoints>
  readPageLayoutAudit: () => Promise<string | null>
}

export type PreviewCommandRuntime = {
  sendCommand: <T = unknown>(
    command: PreviewCommandType,
    payload?: Record<string, unknown>,
    timeoutMs?: number
  ) => Promise<T>
  postCommand: (command: PreviewCommandType, payload?: Record<string, unknown>) => void
}

export const inspectPresentationElement = async (
  sendCommand: PreviewCommandRuntime['sendCommand'],
  selector: string
): Promise<PresentationElementSnapshot | null> => {
  try {
    const result = await sendCommand<PresentationElementSnapshot | null>('cmd:inspectElement', {
      selector
    })
    return result || null
  } catch {
    return null
  }
}

export const createWebviewCommands = (runtime: PreviewCommandRuntime) => {
  const { sendCommand, postCommand } = runtime

  return {
    patchPageContent(targetPageId: string, newHtml: string): void {
      postCommand('cmd:patchPageContent', { pageId: targetPageId, newHtml })
    },
    liveUpdateElement(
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
        zIndex?: number
      }
    ): void {
      postCommand('cmd:liveUpdateElement', { selector, patch })
    },
    applyElementProperties(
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
    ): void {
      postCommand('cmd:applyElementProperties', { selector, patch })
    },
    setElementLayout(
      selector: string,
      layout: { x?: number; y?: number; width?: number; height?: number }
    ): void {
      postCommand('cmd:setElementLayout', { selector, layout })
    },
    async setEditSnapSettings(settings: EditSnapSettings): Promise<boolean> {
      try {
        return Boolean(await sendCommand<boolean>('cmd:setEditSnapSettings', { settings }))
      } catch {
        return false
      }
    },
    async readEditSnapPoints(): Promise<EditSnapPoints> {
      try {
        const result = (await sendCommand<Partial<EditSnapPoints> | null>(
          'cmd:readEditSnapPoints'
        ))
        return {
          x: Array.isArray(result?.x) ? result.x.filter(Number.isFinite) : [],
          y: Array.isArray(result?.y) ? result.y.filter(Number.isFinite) : []
        }
      } catch {
        return { x: [], y: [] }
      }
    },
    async readPageLayoutAudit(): Promise<string | null> {
      try {
        const report = await sendCommand<string>('cmd:readPageLayoutAudit')
        if (typeof report !== 'string') return null
        const normalized = report.trim().slice(0, 6000)
        return normalized || null
      } catch {
        return null
      }
    },
    async restoreEditModeSelection(selector: string): Promise<boolean> {
      try {
        return Boolean(await sendCommand<boolean>('cmd:restoreEditModeSelection', { selector }))
      } catch {
        return false
      }
    },
    async restoreInspectorSelection(selector: string): Promise<boolean> {
      try {
        return Boolean(await sendCommand<boolean>('cmd:restoreInspectorSelection', { selector }))
      } catch {
        return false
      }
    },
    clearEditModeSelection(): void {
      postCommand('cmd:clearEditModeSelection')
    },
    hideElement(selector: string): void {
      postCommand('cmd:hideElement', { selector })
    },
    showElement(selector: string): void {
      postCommand('cmd:showElement', { selector })
    },
    applyDragStyle(
      selector: string,
      style: {
        x: number
        y: number
        width?: number
        height?: number
        isAbsoluteMode?: boolean
      }
    ): void {
      postCommand('cmd:applyDragStyle', { selector, style })
    },
    applyLayoutIsland(layoutIsland: EditModeLayoutIsland): void {
      postCommand('cmd:applyLayoutIsland', { layoutIsland })
    },
    applyZIndex(selector: string, zIndex: number): void {
      postCommand('cmd:applyZIndex', { selector, zIndex })
    },
    async copyElement(
      selector: string,
      newBlockId: string
    ): Promise<{ selector: string; htmlFragment: string } | null> {
      try {
        const childIds = Array.from({ length: 20 }, () => 'select-arcsin1-' + nanoid(8))
        const copyResult = await sendCommand<{ selector?: string; htmlFragment?: string } | null>(
          'cmd:copyElement',
          { selector, newBlockId, childIds }
        )
        if (!copyResult?.selector || !copyResult.htmlFragment) return null
        return { selector: copyResult.selector, htmlFragment: copyResult.htmlFragment }
      } catch {
        return null
      }
    },
    async readElementHtml(selector: string): Promise<string> {
      try {
        return (await sendCommand<string>('cmd:readElementHtml', { selector })) || ''
      } catch {
        return ''
      }
    },
    async readElementSnapshot(selector: string): Promise<EditableElementSnapshot | null> {
      try {
        return (
          (await sendCommand<EditableElementSnapshot | null>('cmd:readElementSnapshot', {
            selector
          })) || null
        )
      } catch {
        return null
      }
    },
    async inspectElement(selector: string): Promise<PresentationElementSnapshot | null> {
      return inspectPresentationElement(sendCommand, selector)
    },
    async applyElementOperations(
      selector: string,
      operations: PresentationEditorOperation[]
    ): Promise<PresentationEditorOperationResult[]> {
      if (operations.length === 0) return []
      try {
        const result = await sendCommand<PresentationEditorOperationResult[]>(
          'cmd:applyElementOperations',
          { selector, operations }
        )
        return Array.isArray(result) ? result : []
      } catch {
        return []
      }
    },
    async readElementLayout(
      selector: string
    ): Promise<{
      isAbsoluteMode: boolean
      x: number
      y: number
      width: number
      height: number
      visualX?: number
      visualY?: number
      layoutIsland?: EditModeLayoutIsland
    } | null> {
      try {
        const layout = await sendCommand<{
          isAbsoluteMode: boolean
          x: number
          y: number
          width: number
          height: number
          visualX?: number
          visualY?: number
          layoutIsland?: unknown
        } | null>('cmd:readElementLayout', { selector })
        if (!layout) return null
        return {
          ...layout,
          layoutIsland: normalizeEditModeLayoutIsland(layout.layoutIsland)
        }
      } catch {
        return null
      }
    },
    applyChildUpdates(
      selector: string,
      childUpdates: Array<{ path: number[]; width?: number; height?: number }>
    ): void {
      if (childUpdates.length === 0) return
      postCommand('cmd:applyChildUpdates', { selector, childUpdates })
    },
    injectElement(
      parentSelector: string,
      htmlFragment: string,
      insertIndex = -1,
      selectAfterInsert = true
    ): void {
      postCommand('cmd:injectElement', {
        parentSelector,
        htmlFragment,
        insertIndex,
        selectAfterInsert
      })
    }
  }
}

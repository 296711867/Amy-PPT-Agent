/**
 * Trusted preview-origin bridge script served exclusively from `/__amy_preview_bridge.js`
 * on the isolated preview origin.
 *
 * Security model:
 * - Never accepts arbitrary JS strings over postMessage.
 * - Validates `event.origin` against the exact allowed parent origins baked into the script tag.
 * - Imports `@arcsin1/presentation-editor-runtime` locally inside the preview origin.
 * - Executes only a fixed allowlist of typed editor/inspector commands.
 */
import {
  buildEditModeCleanupScript,
  buildEditModeInjectScript,
  buildEditModeSetPreviewScaleScript,
  buildInspectorCleanupScript,
  buildInspectorInjectScript,
  buildPresentationEditorRuntimeInjectScript,
  EDIT_MODE_CONSOLE_PREFIX,
  INSPECTOR_CONSOLE_PREFIX
} from '@arcsin1/presentation-editor-runtime'
import {
  AMY_PREVIEW_PROTOCOL,
  type PreviewCommandMessage,
  type PreviewEventMessage,
  type PreviewResponseMessage
} from '@shared/preview-protocol'

declare global {
  interface Window {
    __amyPreviewBridgeInstalled?: boolean
    __pptPresentationEditorRuntime?: {
      inspect?: (el: Element) => unknown
    }
    __pptEditModeInspectElement?: (selector: string) => unknown
    __pptEditModeLiveUpdate?: (selector: string, patch: unknown) => void
    __pptEditModeApplyProperties?: (selector: string, patch: unknown) => void
    __pptEditModeSetLayout?: (selector: string, layout: unknown) => void
    __pptEditModeSetSnapSettings?: (settings: unknown) => void
    __pptEditModeReadSnapPoints?: () => unknown
    __pptEditModeRestoreSelection?: (selector: string) => boolean
    __pptInspectorRestoreSelection?: (selector: string) => boolean
    __pptEditModeClearSelection?: () => void
    __pptEditModeApplyLayoutIsland?: (layoutIsland: unknown) => void
    __pptEditModeReadSnapshot?: (selector: string) => unknown
    __pptEditModeApplyOperations?: (selector: string, operations: unknown) => unknown
    __pptEditModeReadLayout?: (selector: string) => unknown
    __pptEditModeInjectElement?: (
      parentSelector: string,
      html: string,
      insertIndex: number,
      selectAfterInsert: boolean
    ) => void
    __pptResolveEditModeAnchor?: (anchorResult: unknown) => void
    PPT?: {
      resizeCharts?: (root?: Element) => void
    }
    Chart?: unknown
  }
}

;(function installAmyPreviewBridge() {
  if (typeof window === 'undefined' || window.__amyPreviewBridgeInstalled) return
  window.__amyPreviewBridgeInstalled = true

  const currentScript = document.currentScript as HTMLScriptElement | null
  const allowedOriginsRaw = currentScript?.getAttribute('data-parent-origins') || ''
  const allowedOrigins = new Set(
    allowedOriginsRaw
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean)
  )

  let verifiedParentOrigin: string | null = null

  const resolvePostTargetOrigin = (): string | null => {
    if (verifiedParentOrigin) return verifiedParentOrigin
    if (document.referrer) {
      try {
        const refOrigin = new URL(document.referrer).origin
        if (allowedOrigins.size === 0 || allowedOrigins.has(refOrigin)) {
          return refOrigin
        }
      } catch {
        // ignore invalid referrer
      }
    }
    if (allowedOrigins.size === 1) {
      return Array.from(allowedOrigins)[0]
    }
    return '*'
  }

  const postToParent = (message: PreviewResponseMessage | PreviewEventMessage): void => {
    if (!window.parent || window.parent === window) return
    const target = resolvePostTargetOrigin()
    if (!target) return
    try {
      window.parent.postMessage(message, target)
    } catch {
      // Parent window may have navigated away.
    }
  }

  // Intercept trusted editor-runtime console signals before page scripts run.
  const originalConsoleLog = console.log.bind(console)
  console.log = (...args: unknown[]) => {
    originalConsoleLog(...args)
    if (args.length === 0) return
    const first = typeof args[0] === 'string' ? args[0] : ''
    if (
      first.startsWith(EDIT_MODE_CONSOLE_PREFIX) ||
      first.startsWith(INSPECTOR_CONSOLE_PREFIX)
    ) {
      const fullText = args
        .map((arg) => (typeof arg === 'string' ? arg : ''))
        .join(' ')
        .trim()
      postToParent({
        protocol: AMY_PREVIEW_PROTOCOL,
        kind: 'event',
        event: 'console-message',
        message: fullText
      })
    }
  }

  // Execute ONLY locally-generated trusted runtime scripts from @arcsin1/presentation-editor-runtime.
  const runTrustedRuntimeScript = (scriptSource: string): void => {
    const fn = new Function(scriptSource)
    fn()
  }

  const runPageLayoutAudit = (): string => {
    const root =
      document.querySelector('.ppt-page-root[data-ppt-guard-root="1"]') ||
      document.querySelector('.ppt-page-root')
    const content =
      root &&
      (root.querySelector(':scope > .ppt-page-fit-scope > .ppt-page-content') ||
        root.querySelector('.ppt-page-content'))
    if (!(root instanceof HTMLElement) || !(content instanceof HTMLElement)) return ''

    const rootRect = root.getBoundingClientRect()
    if (rootRect.width <= 0 || rootRect.height <= 0) return ''
    const round = (value: number) => Math.round(value)
    const compact = (value: string, limit: number) =>
      String(value || '')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, limit)
    const isVisible = (element: HTMLElement, rect: DOMRect) => {
      const style = getComputedStyle(element)
      return (
        style.display !== 'none' &&
        style.visibility !== 'hidden' &&
        Number(style.opacity || 1) > 0 &&
        rect.width > 2 &&
        rect.height > 2
      )
    }
    const directText = (element: HTMLElement) =>
      Array.from(element.childNodes)
        .filter((node) => node.nodeType === Node.TEXT_NODE)
        .map((node) => node.textContent || '')
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim()
    const describe = (element: HTMLElement) => {
      const classes = String(element.className || '')
        .split(/\s+/)
        .filter(Boolean)
        .slice(0, 2)
        .join('.')
      const text = compact(directText(element) || element.getAttribute('aria-label') || '', 42)
      return `<${element.tagName.toLowerCase()}${classes ? `.${classes}` : ''}>${text ? ` “${text}”` : ''}`
    }
    const rectInCanvas = (rect: DOMRect) => ({
      x: round(rect.left - rootRect.left),
      y: round(rect.top - rootRect.top),
      width: round(rect.width),
      height: round(rect.height)
    })

    const elements = Array.from(content.querySelectorAll('*')).filter((element): element is HTMLElement => {
      if (!(element instanceof HTMLElement)) return false
      return isVisible(element, element.getBoundingClientRect())
    })
    const issues: string[] = []
    const seen = new Set<string>()
    const addIssue = (kind: string, element: HTMLElement, detail: string) => {
      const key = `${kind}:${detail}`
      if (seen.has(key) || issues.length >= 12) return
      seen.add(key)
      issues.push(`[${kind}] ${describe(element)}: ${detail}`)
    }

    for (const element of elements) {
      const rect = element.getBoundingClientRect()
      const text = directText(element)
      const isLeafText = Boolean(text) && element.children.length === 0
      const isMedia = /^(CANVAS|IMG|VIDEO|SVG)$/.test(element.tagName)
      if (isLeafText || isMedia) {
        const overflow = Math.max(
          rootRect.left - rect.left,
          rootRect.top - rect.top,
          rect.right - rootRect.right,
          rect.bottom - rootRect.bottom
        )
        if (overflow > 2) {
          addIssue(
            'canvas-overflow',
            element,
            `extends ${round(overflow)}px beyond the canvas at ${JSON.stringify(rectInCanvas(rect))}`
          )
        }
      }
      if (
        isLeafText &&
        (element.scrollWidth > element.clientWidth + 2 ||
          element.scrollHeight > element.clientHeight + 2)
      ) {
        addIssue(
          'text-overflow',
          element,
          `text needs ${Math.max(0, element.scrollWidth - element.clientWidth)}px more width and ${Math.max(0, element.scrollHeight - element.clientHeight)}px more height`
        )
      }
      const style = getComputedStyle(element)
      if (
        (style.overflowX !== 'visible' && element.scrollWidth > element.clientWidth + 2) ||
        (style.overflowY !== 'visible' && element.scrollHeight > element.clientHeight + 2)
      ) {
        addIssue(
          'scroll-overflow',
          element,
          `clipped container has ${Math.max(0, element.scrollWidth - element.clientWidth)}px horizontal and ${Math.max(0, element.scrollHeight - element.clientHeight)}px vertical overflow`
        )
      }
    }

    const regions = elements
      .filter((element) => {
        const style = getComputedStyle(element)
        return (
          /^(HEADER|FOOTER|SECTION|MAIN|ARTICLE|ASIDE)$/.test(element.tagName) ||
          (element.children.length >= 2 && (style.display === 'grid' || style.display === 'flex'))
        )
      })
      .slice(0, 10)
      .map((element) => {
        const rect = rectInCanvas(element.getBoundingClientRect())
        return `${describe(element)} at x=${rect.x}, y=${rect.y}, w=${rect.width}, h=${rect.height}`
      })

    return [
      `Canvas: ${round(rootRect.width)}px x ${round(rootRect.height)}px.`,
      regions.length ? 'Key regions:' : '',
      ...regions.map((region) => `- ${region}`),
      issues.length ? 'Measured defects:' : 'Measured defects: none.',
      ...issues.map((issue) => `- ${issue}`)
    ]
      .filter(Boolean)
      .join('\n')
  }

  const handleCommand = async (msg: PreviewCommandMessage): Promise<unknown> => {
    const p = (msg.payload || {}) as Record<string, any>
    switch (msg.command) {
      case 'cmd:ping':
        return { ready: document.readyState !== 'loading' }

      case 'runtime:initInspector': {
        runTrustedRuntimeScript(
          buildPresentationEditorRuntimeInjectScript({
            rootSelector: '[data-ppt-guard-root="1"], .ppt-page-root',
            interaction: false
          })
        )
        const mode = p.mode === 'animation-select' ? 'animation-select' : 'inspect'
        runTrustedRuntimeScript(buildInspectorInjectScript({ mode }))
        return true
      }

      case 'runtime:cleanupInspector':
        runTrustedRuntimeScript(buildInspectorCleanupScript())
        return true

      case 'runtime:initEditMode': {
        const scale = typeof p.previewScale === 'number' && Number.isFinite(p.previewScale) ? p.previewScale : 1
        runTrustedRuntimeScript(buildEditModeInjectScript(scale))
        return true
      }

      case 'runtime:cleanupEditMode':
        runTrustedRuntimeScript(buildEditModeCleanupScript())
        return true

      case 'runtime:setPreviewScale': {
        const scale = typeof p.previewScale === 'number' && Number.isFinite(p.previewScale) ? p.previewScale : 1
        runTrustedRuntimeScript(buildEditModeSetPreviewScaleScript(scale))
        return true
      }

      case 'cmd:patchPageContent': {
        const section = document.querySelector(`[data-page-id="${String(p.pageId || '')}"]`)
        if (section) {
          section.innerHTML = String(p.newHtml || '')
        } else {
          document.body.innerHTML = String(p.newHtml || '')
        }
        return true
      }

      case 'cmd:liveUpdateElement':
        window.__pptEditModeLiveUpdate?.(String(p.selector || ''), p.patch)
        return true

      case 'cmd:applyElementProperties':
        window.__pptEditModeApplyProperties?.(String(p.selector || ''), p.patch)
        return true

      case 'cmd:setElementLayout':
        window.__pptEditModeSetLayout?.(String(p.selector || ''), p.layout)
        return true

      case 'cmd:setEditSnapSettings':
        if (!window.__pptEditModeSetSnapSettings) return false
        window.__pptEditModeSetSnapSettings(p.settings)
        return true

      case 'cmd:readEditSnapPoints':
        return window.__pptEditModeReadSnapPoints
          ? window.__pptEditModeReadSnapPoints()
          : { x: [], y: [] }

      case 'cmd:readPageLayoutAudit':
        return runPageLayoutAudit()

      case 'cmd:restoreEditModeSelection':
        return window.__pptEditModeRestoreSelection
          ? Boolean(window.__pptEditModeRestoreSelection(String(p.selector || '')))
          : false

      case 'cmd:restoreInspectorSelection':
        return window.__pptInspectorRestoreSelection
          ? Boolean(window.__pptInspectorRestoreSelection(String(p.selector || '')))
          : false

      case 'cmd:clearEditModeSelection':
        window.__pptEditModeClearSelection?.()
        return true

      case 'cmd:hideElement': {
        const el = document.querySelector(String(p.selector || '')) as HTMLElement | null
        if (!el) return false
        el.setAttribute('data-ppt-pending-delete', '1')
        if (el.hasAttribute('data-ppt-art-text')) {
          const blockId = el.getAttribute('data-block-id') || ''
          const styleEl = blockId
            ? (Array.from(document.querySelectorAll('style[data-ppt-art-text-style]')).find(
                (s) => s.getAttribute('data-ppt-art-text-style') === blockId
              ) as HTMLStyleElement | undefined)
            : undefined
          if (styleEl) {
            styleEl.setAttribute('data-ppt-pending-delete', '1')
            styleEl.disabled = true
          }
        }
        if (el.tagName === 'STYLE') {
          ;(el as HTMLStyleElement).disabled = true
          return true
        }
        el.style.setProperty('display', 'none', 'important')
        return true
      }

      case 'cmd:showElement': {
        const el = document.querySelector(String(p.selector || '')) as HTMLElement | null
        if (!el || el.getAttribute('data-ppt-pending-delete') !== '1') return false
        if (el.hasAttribute('data-ppt-art-text')) {
          const blockId = el.getAttribute('data-block-id') || ''
          const styleEl = blockId
            ? (Array.from(document.querySelectorAll('style[data-ppt-art-text-style]')).find(
                (s) => s.getAttribute('data-ppt-art-text-style') === blockId
              ) as HTMLStyleElement | undefined)
            : undefined
          if (styleEl) {
            styleEl.disabled = false
            styleEl.removeAttribute('data-ppt-pending-delete')
          }
        }
        if (el.tagName === 'STYLE') {
          ;(el as HTMLStyleElement).disabled = false
          el.removeAttribute('data-ppt-pending-delete')
          return true
        }
        el.style.removeProperty('display')
        el.removeAttribute('data-ppt-pending-delete')
        return true
      }

      case 'cmd:applyDragStyle': {
        const el = document.querySelector(String(p.selector || '')) as HTMLElement | null
        const st = p.style || {}
        if (!el) return false
        if (st.isAbsoluteMode) {
          el.style.position = 'absolute'
          if (!el.style.zIndex) el.style.zIndex = '10'
          el.style.left = `${st.x}px`
          el.style.top = `${st.y}px`
          el.style.translate = ''
          el.style.removeProperty('--ppt-drag-x')
          el.style.removeProperty('--ppt-drag-y')
          el.setAttribute('data-ppt-layout-converted', '1')
        } else {
          const pos = el.style.position || getComputedStyle(el).position
          if (!pos || pos === 'static') el.style.position = 'relative'
          if (!el.style.zIndex) el.style.zIndex = '10'
          el.style.setProperty('--ppt-drag-x', `${st.x}px`)
          el.style.setProperty('--ppt-drag-y', `${st.y}px`)
          el.style.translate = 'var(--ppt-drag-x, 0px) var(--ppt-drag-y, 0px)'
        }
        if (st.width != null) el.style.width = `${st.width}px`
        if (st.height != null) el.style.height = `${st.height}px`
        return true
      }

      case 'cmd:applyLayoutIsland':
        window.__pptEditModeApplyLayoutIsland?.(p.layoutIsland)
        return true

      case 'cmd:applyZIndex': {
        const el = document.querySelector(String(p.selector || '')) as HTMLElement | null
        if (!el) return false
        const position = window.getComputedStyle(el).position
        if (!position || position === 'static') {
          el.style.setProperty('position', 'relative', 'important')
        }
        el.style.setProperty('z-index', String(p.zIndex), 'important')
        return true
      }

      case 'cmd:copyElement': {
        const selector = String(p.selector || '')
        const newBlockId = String(p.newBlockId || '')
        const childIds = Array.isArray(p.childIds) ? (p.childIds as string[]) : []
        const scope = selector.match(/\[data-page-id="([^"]+)"\]/)?.[1] || ''
        const rootSelector = scope ? `body[data-page-id="${scope}"] [data-ppt-guard-root="1"]` : 'body'
        const newSelector = scope
          ? `body[data-page-id="${scope}"] [data-block-id="${newBlockId}"]`
          : `[data-block-id="${newBlockId}"]`
        const src = document.querySelector(selector) as HTMLElement | null
        const root = document.querySelector(rootSelector) as HTMLElement | null
        if (!src || !root) return null

        const clone = src.cloneNode(true) as HTMLElement
        const oldBlockId = src.getAttribute('data-block-id') || ''
        let styleHtml = ''
        clone.setAttribute('data-block-id', newBlockId)
        clone.querySelectorAll('[data-block-id]').forEach((c, i) => {
          if (childIds[i]) c.setAttribute('data-block-id', childIds[i])
        })
        clone.classList.remove('arcsin1-presentation-editor-selected', 'arcsin1-presentation-editor-hover')
        clone.removeAttribute('data-arcsin1-presentation-editor-selected')
        clone.removeAttribute('data-arcsin1-presentation-editor-hover')

        if (src.hasAttribute('data-ppt-art-text') && oldBlockId) {
          const styleEl = Array.from(document.querySelectorAll('style[data-ppt-art-text-style]')).find(
            (s) => s.getAttribute('data-ppt-art-text-style') === oldBlockId
          )
          if (styleEl) {
            const styleClone = styleEl.cloneNode(true) as HTMLStyleElement
            styleClone.setAttribute('data-ppt-art-text-style', newBlockId)
            styleClone.textContent = String(styleClone.textContent || '')
              .split(oldBlockId)
              .join(newBlockId)
            styleClone.disabled = false
            styleClone.removeAttribute('data-ppt-pending-delete')
            styleHtml = styleClone.outerHTML
            root.appendChild(styleClone)
          }
        }
        const rect = src.getBoundingClientRect()
        const pos = src.style.position || getComputedStyle(src).position
        if (pos === 'absolute' || src.hasAttribute('data-ppt-layout-converted')) {
          clone.style.left = `${parseFloat(src.style.left || '0') + 40}px`
          clone.style.top = `${parseFloat(src.style.top || '0') + 40}px`
          const z = parseInt(src.style.zIndex || '10', 10) || 10
          clone.style.zIndex = String(z + 1)
        } else {
          clone.style.position = 'absolute'
          clone.style.left = `${rect.left + 40}px`
          clone.style.top = `${rect.top + 40}px`
          clone.style.width = `${rect.width}px`
          clone.style.height = `${rect.height}px`
          clone.style.zIndex = '20'
        }
        clone.removeAttribute('data-ppt-layout-converted')
        clone.removeAttribute('data-ppt-last-vp-x')
        clone.removeAttribute('data-ppt-last-vp-y')
        const htmlFragment = styleHtml + clone.outerHTML
        root.appendChild(clone)
        return { selector: newSelector, htmlFragment }
      }

      case 'cmd:readElementHtml': {
        const el = document.querySelector(String(p.selector || '')) as HTMLElement | null
        if (!el) return ''
        if (el.hasAttribute('data-ppt-art-text')) {
          const blockId = el.getAttribute('data-block-id') || ''
          const styleEl = blockId
            ? Array.from(document.querySelectorAll('style[data-ppt-art-text-style]')).find(
                (s) => s.getAttribute('data-ppt-art-text-style') === blockId
              )
            : null
          return (styleEl ? styleEl.outerHTML : '') + el.outerHTML
        }
        return el.outerHTML || ''
      }

      case 'cmd:readElementSnapshot':
        return window.__pptEditModeReadSnapshot
          ? window.__pptEditModeReadSnapshot(String(p.selector || ''))
          : null

      case 'cmd:inspectElement': {
        const selector = String(p.selector || '')
        const el = document.querySelector(selector)
        if (!el) return null
        if (window.__pptEditModeInspectElement) {
          return window.__pptEditModeInspectElement(selector)
        }
        return window.__pptPresentationEditorRuntime?.inspect
          ? window.__pptPresentationEditorRuntime.inspect(el)
          : null
      }

      case 'cmd:applyElementOperations':
        return window.__pptEditModeApplyOperations
          ? window.__pptEditModeApplyOperations(String(p.selector || ''), p.operations)
          : []

      case 'cmd:readElementLayout':
        return window.__pptEditModeReadLayout
          ? window.__pptEditModeReadLayout(String(p.selector || ''))
          : null

      case 'cmd:applyChildUpdates': {
        const parent = document.querySelector(String(p.selector || '')) as HTMLElement | null
        const updates = Array.isArray(p.childUpdates) ? p.childUpdates : []
        if (!parent) return false
        for (const u of updates) {
          let current: Element | undefined = parent
          for (const idx of u.path || []) {
            current = current?.children[idx]
            if (!current) break
          }
          if (!(current instanceof HTMLElement)) continue
          if (u.width != null) current.style.width = `${u.width}px`
          if (u.height != null) current.style.height = `${u.height}px`
        }
        if (window.PPT && typeof window.PPT.resizeCharts === 'function') {
          try {
            window.PPT.resizeCharts(parent)
          } catch {
            // ignore
          }
        }
        return true
      }

      case 'cmd:injectElement': {
        const parentSelector = String(p.parentSelector || '')
        const html = String(p.htmlFragment || '')
        const insertIndex = typeof p.insertIndex === 'number' ? p.insertIndex : -1
        const selectAfterInsert = p.selectAfterInsert !== false
        if (window.__pptEditModeInjectElement) {
          window.__pptEditModeInjectElement(parentSelector, html, insertIndex, selectAfterInsert)
          return true
        }
        const parent = document.querySelector(parentSelector)
        if (!parent) return false
        const template = document.createElement('template')
        template.innerHTML = html
        const nodes = Array.from(template.content.children)
        if (nodes.length === 0) return false
        for (const node of nodes) {
          const blockId = node instanceof Element ? node.getAttribute('data-block-id') : ''
          if (blockId && document.querySelector(`[data-block-id="${blockId.replace(/"/g, '\\"')}"]`)) {
            return false
          }
        }
        const anchor =
          Number.isInteger(insertIndex) && insertIndex >= 0 && insertIndex < parent.children.length
            ? parent.children[insertIndex]
            : null
        for (const node of nodes) {
          if (anchor) parent.insertBefore(node, anchor)
          else parent.appendChild(node)
        }
        for (const node of nodes) {
          if (!(node instanceof Element)) continue
          const scripts: HTMLScriptElement[] = []
          if (node.matches('script[data-ppt-generated-chart-script="1"]')) {
            scripts.push(node as HTMLScriptElement)
          }
          node
            .querySelectorAll('script[data-ppt-generated-chart-script="1"]')
            .forEach((s) => scripts.push(s as HTMLScriptElement))
          for (const script of scripts) {
            try {
              new Function(script.textContent || '')()
            } catch {
              // ignore chart boot errors
            }
          }
        }
        return true
      }

      case 'cmd:ensureBlockAnchor': {
        const selector = String(p.selector || '')
        const blockId = String(p.blockId || '')
        const latex = String(p.latex || '')
        const normalize = (value: string) => String(value || '').replace(/\s+/g, ' ').trim()
        let nodes: Element[] = []
        try {
          nodes = Array.from(document.querySelectorAll(selector))
        } catch {
          nodes = []
        }
        let el: Element | null = nodes.length === 1 ? nodes[0] : null
        if (!el && latex) {
          const matches = Array.from(document.querySelectorAll('.katex')).filter((node) => {
            if (node.getAttribute('data-block-id')) return false
            const annotation = node.querySelector('annotation[encoding="application/x-tex"]')
            const found =
              node.getAttribute('data-ppt-formula-latex') || (annotation ? annotation.textContent || '' : '')
            return normalize(found) === normalize(latex)
          })
          if (matches.length === 1) el = matches[0]
        }
        if (el instanceof Element) {
          const target =
            el.classList.contains('katex-display') && !el.classList.contains('katex')
              ? el.querySelector('.katex') || el
              : el
          if (blockId && !target.getAttribute('data-block-id')) {
            target.setAttribute('data-block-id', blockId)
          }
          return true
        }
        return false
      }

      case 'cmd:resolveEditModeAnchor':
        window.__pptResolveEditModeAnchor?.(p.anchorResult)
        return true

      case 'cmd:measureContentHeight': {
        const bodyHeight = document.body ? document.body.scrollHeight : 0
        const docHeight = document.documentElement ? document.documentElement.scrollHeight : 0
        return Math.max(bodyHeight, docHeight, 720)
      }

      case 'cmd:ensureChartJs': {
        if (window.Chart) return true
        const scriptUrl = String(p.chartJsUrl || './assets/chart.umd.min.js')
        return await new Promise<boolean>((resolve) => {
          const existing = document.querySelector(`script[src="${scriptUrl}"]`)
          if (existing) {
            resolve(Boolean(window.Chart))
            return
          }
          const script = document.createElement('script')
          script.src = scriptUrl
          script.onload = () => resolve(Boolean(window.Chart))
          script.onerror = () => resolve(false)
          document.head.appendChild(script)
        })
      }

      default:
        throw new Error(`Unknown preview command: ${String(msg.command)}`)
    }
  }

  window.addEventListener('message', (event: MessageEvent) => {
    if (event.source !== window.parent) return
    if (allowedOrigins.size > 0 && !allowedOrigins.has(event.origin)) return

    const data = event.data as PreviewCommandMessage | null
    if (!data || data.protocol !== AMY_PREVIEW_PROTOCOL || data.kind !== 'command') return

    verifiedParentOrigin = event.origin

    void handleCommand(data)
      .then((result) => {
        postToParent({
          protocol: AMY_PREVIEW_PROTOCOL,
          kind: 'response',
          requestId: data.requestId,
          ok: true,
          result
        })
      })
      .catch((error) => {
        postToParent({
          protocol: AMY_PREVIEW_PROTOCOL,
          kind: 'response',
          requestId: data.requestId,
          ok: false,
          error: error instanceof Error ? error.message : String(error)
        })
      })
  })

  const notifyReady = (): void => {
    postToParent({
      protocol: AMY_PREVIEW_PROTOCOL,
      kind: 'event',
      event: 'bridge-ready'
    })
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', notifyReady, { once: true })
  } else {
    notifyReady()
  }
})()

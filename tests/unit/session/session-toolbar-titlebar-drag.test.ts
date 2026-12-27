/**
 * @vitest-environment happy-dom
 */
import React, { act } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { TooltipProvider } from '../../../src/renderer/src/components/ui/Tooltip'
import { SessionToolbar } from '../../../src/renderer/src/components/session-detail/toolbar/SessionToolbar'
import { useSessionDetailRuntimeStore } from '../../../src/renderer/src/store'

vi.mock('../../../src/renderer/src/i18n', () => ({
  useLang: () => ({ lang: 'zh', t: (key: string) => key }),
  useT: () => (key: string) => key
}))

vi.mock('../../../src/renderer/src/components/session-detail/toolbar/useSessionToolbarController', () => ({
  useSessionToolbarController: () => ({
    hasPages: true,
    isGenerating: false,
    historyDisabled: false,
    selectedPageHasPendingEdits: false,
    canPreview: true,
    canRevealFile: true,
    sessionTitle: 'Quarterly Plan',
    saveTemplateOpen: false,
    savingTemplate: false,
    saveAsNewSessionOpen: false,
    savingAsNewSession: false,
    saveAsNewSessionDisabled: false,
    defaultTemplateName: 'Quarterly Plan',
    defaultSaveAsNewSessionName: 'Quarterly Plan copy',
    setSaveTemplateOpen: vi.fn(),
    setSaveAsNewSessionOpen: vi.fn(),
    handleSaveTemplate: vi.fn(),
    handleSaveAsNewSession: vi.fn(),
    exportActions: {
      canExportPptx: true,
      canExportVideo: false,
      videoExportUnavailableReason: 'FFmpeg is unavailable',
      exportPptx: vi.fn(),
      exportPng: vi.fn(),
      exportVideo: vi.fn(),
      exportPdf: vi.fn(),
      exportSlidePack: vi.fn(),
      exportSessionZip: vi.fn(),
      openProjectPreview: vi.fn(),
      openPresentation: vi.fn(),
      revealSelectedPageFile: vi.fn()
    },
    openHistory: vi.fn()
  })
}))

async function renderToolbar(): Promise<{ container: HTMLDivElement; root: Root }> {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)

  await act(async () => {
    root.render(
      React.createElement(
        MemoryRouter,
        null,
        React.createElement(
          TooltipProvider,
          { delayDuration: 0 },
          React.createElement(
            'header',
            null,
            React.createElement(
              'div',
              { className: 'flex-1' },
              React.createElement(SessionToolbar, { sessionId: 'session-1' })
            )
          )
        )
      )
    )
  })

  return { container, root }
}

async function cleanupRoot(root: Root, container: HTMLDivElement): Promise<void> {
  await act(async () => {
    root.unmount()
  })
  container.remove()
}

describe('SessionToolbar pure-Web header controls', () => {
  afterEach(() => {
    useSessionDetailRuntimeStore.getState().setWorkspaceRibbonActions(null)
    document.body.innerHTML = ''
  })

  it('renders session title, linear mode switcher, unified rules link, and presentation button', async () => {
    useSessionDetailRuntimeStore.getState().setWorkspaceRibbonActions({
      onUndo: vi.fn(),
      onRedo: vi.fn(),
      onSaveCurrentPage: vi.fn(),
      onDiscardAllEdits: vi.fn(),
      onBackToSessions: vi.fn(),
      onAddFromLibrary: vi.fn(),
      onAddFromLocal: vi.fn(),
      onAddText: vi.fn(),
      onAddArtText: vi.fn()
    })
    const { container, root } = await renderToolbar()

    try {
      const title = container.querySelector('.truncate')
      expect(title?.textContent).toBe('Quarterly Plan')
      expect(container.textContent).toContain('单页视图')
      expect(container.textContent).toContain('网格浏览')
      expect(container.textContent).toContain('换风格')
      expect(container.textContent).toContain('sessionDetail.toolbarExport')
      expect(container.querySelector('.app-no-drag')).toBeNull()

      // Unified rules entry is tucked cleanly inside the More dropdown to keep toolbar uncluttered
      const buttons = Array.from(container.querySelectorAll('button'))
      const moreButton = buttons[buttons.length - 1]
      await act(async () => {
        moreButton?.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0 }))
      })
      await act(async () => {
        await Promise.resolve()
      })
      expect(document.body.textContent).toContain('统一创作规则')
    } finally {
      await cleanupRoot(root, container)
    }
  })

  it('shows the MP4 unavailable reason while keeping the menu item disabled', async () => {
    const { container, root } = await renderToolbar()

    try {
      const exportButton = Array.from(container.querySelectorAll('button')).find((button) =>
        button.textContent?.includes('sessionDetail.toolbarExport')
      )
      expect(exportButton).toBeTruthy()
      await act(async () => {
        exportButton?.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0 }))
      })
      await act(async () => {
        await Promise.resolve()
      })

      const videoItem = Array.from(document.querySelectorAll('[role="menuitem"]')).find((item) =>
        item.textContent?.includes('FFmpeg is unavailable')
      )
      expect(videoItem).toBeTruthy()
      expect(videoItem?.getAttribute('data-disabled')).toBe('')
    } finally {
      await cleanupRoot(root, container)
    }
  })
})

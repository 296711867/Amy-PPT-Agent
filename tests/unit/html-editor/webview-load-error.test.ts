/**
 * @vitest-environment happy-dom
 */
import React, { act } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { useWebviewLoadError } from '../../../src/renderer/src/hooks/useWebviewLoadError'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true

function Probe({
  iframe,
  resolveError,
  onRetry
}: {
  iframe: HTMLIFrameElement
  resolveError?: string | null
  onRetry: () => void
}): React.JSX.Element {
  const { error, retry } = useWebviewLoadError(iframe, 'http://127.0.0.1:3211/editor.html', resolveError, onRetry)
  return React.createElement(
    'div',
    null,
    React.createElement('output', null, error || ''),
    React.createElement('button', { onClick: retry }, 'retry')
  )
}

describe('HtmlEditorCanvas iframe load recovery', () => {
  let root: Root | null = null
  let container: HTMLDivElement | null = null

  afterEach(async () => {
    if (root) await act(async () => root?.unmount())
    root = null
    container?.remove()
    container = null
  })

  it('shows an iframe load error and triggers retry callback', async () => {
    const iframe = document.createElement('iframe')
    const onRetry = vi.fn()
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)

    await act(async () => root?.render(React.createElement(Probe, { iframe, onRetry })))
    await act(async () => {
      iframe.dispatchEvent(new Event('error'))
    })

    expect(container.querySelector('output')?.textContent).toBe('预览页面加载失败，请点击重试')

    await act(async () => {
      container?.querySelector('button')?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    })
    expect(onRetry).toHaveBeenCalledTimes(1)
    expect(container.querySelector('output')?.textContent).toBe('')
  })
})

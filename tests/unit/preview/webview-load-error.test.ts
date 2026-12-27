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
  source,
  resolveError,
  onRetry
}: {
  iframe: HTMLIFrameElement
  source: string
  resolveError?: string | null
  onRetry?: () => void
}): React.JSX.Element {
  const { error, retry } = useWebviewLoadError(iframe, source, resolveError, onRetry)
  return React.createElement(
    'div',
    null,
    React.createElement('output', { 'data-error': true }, error || ''),
    React.createElement('button', { onClick: retry }, 'retry')
  )
}

describe('useWebviewLoadError', () => {
  let root: Root | null = null
  let container: HTMLDivElement | null = null

  afterEach(async () => {
    if (root) await act(async () => root?.unmount())
    root = null
    container?.remove()
    container = null
  })

  it('reports resolve errors and iframe load errors', async () => {
    const iframe = document.createElement('iframe')
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)

    await act(async () =>
      root?.render(
        React.createElement(Probe, { iframe, source: 'a', resolveError: 'Preview URL unavailable' })
      )
    )
    expect(container.querySelector('output')?.textContent).toBe('Preview URL unavailable')

    await act(async () =>
      root?.render(React.createElement(Probe, { iframe, source: 'a', resolveError: null }))
    )
    expect(container.querySelector('output')?.textContent).toBe('')

    await act(async () => {
      iframe.dispatchEvent(new Event('error'))
    })
    expect(container.querySelector('output')?.textContent).toBe('预览页面加载失败，请点击重试')
  })

  it('clears on load, source changes, and retry while invoking onRetry', async () => {
    const iframe = document.createElement('iframe')
    const onRetry = vi.fn()
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)

    await act(async () =>
      root?.render(React.createElement(Probe, { iframe, source: 'a', onRetry }))
    )
    await act(async () => {
      iframe.dispatchEvent(new Event('error'))
    })
    expect(container.querySelector('output')?.textContent).toBe('预览页面加载失败，请点击重试')

    await act(async () => {
      iframe.dispatchEvent(new Event('load'))
    })
    expect(container.querySelector('output')?.textContent).toBe('')

    await act(async () => {
      iframe.dispatchEvent(new Event('error'))
    })
    await act(async () =>
      root?.render(React.createElement(Probe, { iframe, source: 'b', onRetry }))
    )
    expect(container.querySelector('output')?.textContent).toBe('')

    await act(async () => {
      iframe.dispatchEvent(new Event('error'))
      container?.querySelector('button')?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    })
    expect(onRetry).toHaveBeenCalledTimes(1)
    expect(container.querySelector('output')?.textContent).toBe('')
  })
})

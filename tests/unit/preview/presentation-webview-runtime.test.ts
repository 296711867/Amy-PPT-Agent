// @vitest-environment happy-dom

import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { describe, expect, it, vi } from 'vitest'
import { AMY_PREVIEW_PROTOCOL } from '@shared/preview-protocol'
import { usePresentationWebviewRuntime } from '../../../src/renderer/src/components/presentation-webview/usePresentationWebviewRuntime'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

describe('presentation iframe bridge runtime', () => {
  it('tracks bridge readiness, guards commands, handles postMessage RPC, and reloads safely', async () => {
    const onStartLoading = vi.fn()
    const postMessage = vi.fn()
    const fakeContentWindow = { postMessage } as unknown as Window
    const iframeElement = document.createElement('iframe')
    Object.defineProperty(iframeElement, 'contentWindow', {
      value: fakeContentWindow,
      configurable: true
    })
    document.body.appendChild(iframeElement)

    let runtime: ReturnType<typeof usePresentationWebviewRuntime> | undefined
    const Harness = (): React.JSX.Element | null => {
      runtime = usePresentationWebviewRuntime('PreviewIframe', 'http://127.0.0.1:3211', onStartLoading)
      return null
    }
    const root = createRoot(document.createElement('div'))
    await act(async () => root.render(React.createElement(Harness)))
    await act(async () => runtime?.handleIframeRef(iframeElement))

    expect(runtime?.iframeReady).toBe(false)
    await expect(runtime?.sendCommand('cmd:ping')).rejects.toThrow('not ready')

    await act(async () => {
      window.dispatchEvent(
        new MessageEvent('message', {
          origin: 'http://127.0.0.1:3211',
          source: fakeContentWindow,
          data: {
            protocol: AMY_PREVIEW_PROTOCOL,
            kind: 'event',
            event: 'bridge-ready'
          }
        })
      )
    })
    expect(runtime?.iframeReady).toBe(true)

    const pingPromise = runtime!.sendCommand<{ pong: boolean }>('cmd:ping')
    expect(postMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        protocol: AMY_PREVIEW_PROTOCOL,
        kind: 'command',
        command: 'cmd:ping'
      }),
      'http://127.0.0.1:3211'
    )
    const sent = postMessage.mock.calls[0]?.[0] as { requestId: string }
    await act(async () => {
      window.dispatchEvent(
        new MessageEvent('message', {
          origin: 'http://127.0.0.1:3211',
          source: fakeContentWindow,
          data: {
            protocol: AMY_PREVIEW_PROTOCOL,
            kind: 'response',
            requestId: sent.requestId,
            ok: true,
            result: { pong: true }
          }
        })
      )
    })
    await expect(pingPromise).resolves.toEqual({ pong: true })

    const previousNonce = runtime?.reloadNonce ?? 0
    await act(async () => runtime?.reloadIgnoringCache())
    expect(runtime?.reloadNonce).toBe(previousNonce + 1)
    expect(onStartLoading).toHaveBeenCalledTimes(1)
    expect(runtime?.iframeReady).toBe(false)

    await act(async () => root.unmount())
    iframeElement.remove()
  })
})

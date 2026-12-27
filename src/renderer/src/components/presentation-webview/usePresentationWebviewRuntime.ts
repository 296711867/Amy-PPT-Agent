import { useCallback, useEffect, useRef, useState } from 'react'
import { nanoid } from 'nanoid'
import {
  AMY_PREVIEW_PROTOCOL,
  type PreviewBridgeMessage,
  type PreviewCommandMessage,
  type PreviewCommandType
} from '@shared/preview-protocol'

type PreviewRuntimeSource = 'PreviewIframe' | 'HtmlEditorCanvas'

interface PendingRequest {
  resolve: (value: unknown) => void
  reject: (reason?: unknown) => void
  timer: number
}

export function usePresentationWebviewRuntime(
  _source: PreviewRuntimeSource,
  expectedOrigin: string | null,
  onStartLoading?: () => void
) {
  const iframeRef = useRef<HTMLIFrameElement | null>(null)
  const readyRef = useRef(false)
  const expectedOriginRef = useRef<string | null>(expectedOrigin)
  expectedOriginRef.current = expectedOrigin

  const [iframeElement, setIframeElement] = useState<HTMLIFrameElement | null>(null)
  const [iframeReady, setIframeReady] = useState(false)
  const [reloadNonce, setReloadNonce] = useState(0)

  const onStartLoadingRef = useRef(onStartLoading)
  onStartLoadingRef.current = onStartLoading

  const pendingRequestsRef = useRef<Map<string, PendingRequest>>(new Map())
  const consoleListenersRef = useRef<Set<(message: string) => void>>(new Set())

  const clearPendingRequests = useCallback((reason: string): void => {
    for (const [id, pending] of pendingRequestsRef.current.entries()) {
      window.clearTimeout(pending.timer)
      pending.reject(new Error(reason))
      pendingRequestsRef.current.delete(id)
    }
  }, [])

  const handleIframeRef = useCallback(
    (node: HTMLIFrameElement | null): void => {
      readyRef.current = false
      setIframeReady(false)
      clearPendingRequests('Preview iframe detached')
      iframeRef.current = node
      setIframeElement((previous) => (previous === node ? previous : node))
    },
    [clearPendingRequests]
  )

  const canSendCommands = useCallback((iframe: HTMLIFrameElement | null): boolean => {
    return Boolean(iframe && iframe.isConnected && iframeRef.current === iframe && readyRef.current)
  }, [])

  const sendCommand = useCallback(
    async <T = unknown>(
      command: PreviewCommandType,
      payload?: Record<string, unknown>,
      timeoutMs = 8000
    ): Promise<T> => {
      const iframe = iframeRef.current
      const targetWindow = iframe?.contentWindow
      if (!iframe || !targetWindow || !readyRef.current) {
        throw new Error(`Preview iframe is not ready for command ${command}`)
      }
      const targetOrigin = expectedOriginRef.current || '*'
      const requestId = nanoid(10)
      const message: PreviewCommandMessage = {
        protocol: AMY_PREVIEW_PROTOCOL,
        kind: 'command',
        requestId,
        command,
        payload
      }

      return new Promise<T>((resolve, reject) => {
        const timer = window.setTimeout(() => {
          pendingRequestsRef.current.delete(requestId)
          reject(new Error(`Preview command timed out: ${command}`))
        }, timeoutMs)

        pendingRequestsRef.current.set(requestId, {
          resolve: resolve as (value: unknown) => void,
          reject,
          timer
        })

        try {
          targetWindow.postMessage(message, targetOrigin)
        } catch (error) {
          window.clearTimeout(timer)
          pendingRequestsRef.current.delete(requestId)
          reject(error)
        }
      })
    },
    []
  )

  const postCommand = useCallback(
    (command: PreviewCommandType, payload?: Record<string, unknown>): void => {
      if (!canSendCommands(iframeRef.current)) return
      void sendCommand(command, payload).catch(() => {})
    },
    [canSendCommands, sendCommand]
  )

  const subscribeConsoleMessage = useCallback((listener: (message: string) => void): (() => void) => {
    consoleListenersRef.current.add(listener)
    return () => {
      consoleListenersRef.current.delete(listener)
    }
  }, [])

  const waitForIframeReady = useCallback(async (): Promise<HTMLIFrameElement | null> => {
    for (let attempt = 0; attempt < 30; attempt += 1) {
      const iframe = iframeRef.current
      if (iframe && canSendCommands(iframe)) return iframe
      await new Promise<void>((resolve) => window.setTimeout(resolve, 50))
    }
    return null
  }, [canSendCommands])

  const reloadIgnoringCache = useCallback((): void => {
    readyRef.current = false
    setIframeReady(false)
    clearPendingRequests('Preview iframe reloading')
    onStartLoadingRef.current?.()
    setReloadNonce((n) => n + 1)
  }, [clearPendingRequests])

  const notifyNavigationStart = useCallback((): void => {
    readyRef.current = false
    setIframeReady(false)
    clearPendingRequests('Preview iframe navigating')
    onStartLoadingRef.current?.()
  }, [clearPendingRequests])

  useEffect(() => {
    const handleMessage = (event: MessageEvent): void => {
      const iframe = iframeRef.current
      if (!iframe || event.source !== iframe.contentWindow) return
      if (expectedOriginRef.current && event.origin !== expectedOriginRef.current) return

      const data = event.data as PreviewBridgeMessage | null
      if (!data || data.protocol !== AMY_PREVIEW_PROTOCOL) return

      if (data.kind === 'event') {
        if (data.event === 'bridge-ready') {
          readyRef.current = true
          setIframeReady(true)
          return
        }
        if (data.event === 'console-message' && typeof data.message === 'string') {
          for (const listener of Array.from(consoleListenersRef.current)) {
            try {
              listener(data.message)
            } catch {
              // ignore individual listener errors
            }
          }
        }
        return
      }

      if (data.kind === 'response' && data.requestId) {
        const pending = pendingRequestsRef.current.get(data.requestId)
        if (!pending) return
        window.clearTimeout(pending.timer)
        pendingRequestsRef.current.delete(data.requestId)
        if (data.ok) {
          pending.resolve(data.result)
        } else {
          pending.reject(new Error(data.error || 'Preview command failed'))
        }
      }
    }

    window.addEventListener('message', handleMessage)
    return () => {
      window.removeEventListener('message', handleMessage)
    }
  }, [])

  // Handle native iframe load event as fallback handshake trigger
  useEffect(() => {
    const iframe = iframeElement
    if (!iframe) return
    const handleLoad = (): void => {
      if (iframeRef.current !== iframe || readyRef.current) return
      const targetWindow = iframe.contentWindow
      if (!targetWindow) return
      try {
        const requestId = nanoid(8)
        const timer = window.setTimeout(() => {
          pendingRequestsRef.current.delete(requestId)
        }, 2000)
        pendingRequestsRef.current.set(requestId, {
          resolve: () => {
            if (iframeRef.current === iframe) {
              readyRef.current = true
              setIframeReady(true)
            }
          },
          reject: () => {},
          timer
        })
        targetWindow.postMessage(
          {
            protocol: AMY_PREVIEW_PROTOCOL,
            kind: 'command',
            requestId,
            command: 'cmd:ping'
          } satisfies PreviewCommandMessage,
          expectedOriginRef.current || '*'
        )
      } catch {
        // ignore cross-origin load errors
      }
    }
    iframe.addEventListener('load', handleLoad)
    return () => {
      iframe.removeEventListener('load', handleLoad)
    }
  }, [iframeElement])

  return {
    iframeRef,
    iframeReadyRef: readyRef,
    iframeElement,
    iframeReady,
    reloadNonce,
    handleIframeRef,
    canSendCommands,
    sendCommand,
    postCommand,
    subscribeConsoleMessage,
    waitForIframeReady,
    reloadIgnoringCache,
    notifyNavigationStart
  }
}

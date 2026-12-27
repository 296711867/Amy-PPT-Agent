import { useCallback, useEffect, useState } from 'react'

export interface WebviewLoadErrorState {
  error: string | null
  clearError: () => void
  retry: () => void
}

/** Track iframe preview resolution or loading errors in pure Web mode. */
export function useWebviewLoadError(
  iframe: HTMLIFrameElement | null,
  source: string | undefined,
  resolveError?: string | null,
  onRetry?: () => void
): WebviewLoadErrorState {
  const [loadError, setLoadError] = useState<string | null>(null)

  const clearError = useCallback((): void => {
    setLoadError(null)
  }, [])

  useEffect(() => {
    setLoadError(null)
    if (!iframe || !source) return

    const handleLoad = (): void => setLoadError(null)
    const handleError = (): void => setLoadError('预览页面加载失败，请点击重试')

    iframe.addEventListener('load', handleLoad)
    iframe.addEventListener('error', handleError)
    return () => {
      iframe.removeEventListener('load', handleLoad)
      iframe.removeEventListener('error', handleError)
    }
  }, [iframe, source])

  const retry = useCallback((): void => {
    setLoadError(null)
    onRetry?.()
  }, [onRetry])

  return { error: resolveError || loadError, clearError, retry }
}

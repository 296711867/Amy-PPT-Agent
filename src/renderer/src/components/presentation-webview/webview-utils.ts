import { useEffect, useState } from 'react'
import { ipc } from '@renderer/lib/ipc'

export type PreviewUrlOptions = {
  thumbnail?: boolean
  pageId?: string
  sessionId?: string
  revision?: string | number
  bridge?: boolean
}

export const resolvePageHtmlPath = (
  inputPath?: string,
  currentPageId?: string
): string | undefined => {
  if (!inputPath) return undefined
  if (!/[\\/]index\.html?$/i.test(inputPath)) return inputPath
  if (!currentPageId) return undefined
  return inputPath.replace(/index\.html?$/i, `${currentPageId}.html`)
}

export const applyPreviewUrlParams = (
  inputUrl: string,
  options: PreviewUrlOptions = {}
): string => {
  const url = new URL(inputUrl, typeof window !== 'undefined' ? window.location.origin : 'http://127.0.0.1')
  url.searchParams.set('fit', 'off')
  url.searchParams.set('print', '1')
  url.searchParams.set('pptPlayback', '0')
  if (options.bridge !== false) {
    url.searchParams.set('pptBridge', '1')
  }
  if (options.thumbnail) {
    url.searchParams.set('thumbnail', '1')
    if (options.pageId) url.searchParams.set('pageId', options.pageId)
  }
  if (options.revision != null) {
    url.searchParams.set('_rev', String(options.revision))
  }
  return url.toString()
}

/** Legacy synchronous fallback helper kept for unit tests and direct URL inputs. */
export const toPreviewFileUrl = (
  absolutePath: string,
  options: PreviewUrlOptions = {}
): string => {
  if (/^https?:\/\//i.test(absolutePath)) {
    return applyPreviewUrlParams(absolutePath, options)
  }
  const url = new URL('/api/local-asset', typeof window !== 'undefined' ? window.location.origin : 'http://127.0.0.1')
  url.searchParams.set('path', absolutePath)
  return applyPreviewUrlParams(url.toString(), options)
}

/**
 * Resolves a local slide/template/HTML file path into an isolated preview-origin URL
 * via `preview:resolveUrl`, ensuring `./assets/`, `./images/`, and `./master/` resolve natively.
 */
export function useResolvedPreviewUrl(args: {
  pageHtmlPath?: string
  src?: string
  sessionId?: string
  pageId?: string
  thumbnail?: boolean
  revision?: string | number
  bridge?: boolean
  enabled?: boolean
}): { url: string | undefined; origin: string | null; error: string | null } {
  const {
    pageHtmlPath,
    src,
    sessionId,
    pageId,
    thumbnail,
    revision,
    bridge = true,
    enabled = true
  } = args
  const [state, setState] = useState<{
    url: string | undefined
    origin: string | null
    error: string | null
  }>(() => {
    if (enabled && !pageHtmlPath && src) {
      const normalized = applyPreviewUrlParams(src, { thumbnail, pageId, revision, bridge })
      try {
        return { url: normalized, origin: new URL(normalized).origin, error: null }
      } catch {
        return { url: normalized, origin: null, error: null }
      }
    }
    return { url: undefined, origin: null, error: null }
  })

  useEffect(() => {
    let cancelled = false
    if (!enabled) {
      setState({ url: undefined, origin: null, error: null })
      return
    }
    if (!pageHtmlPath) {
      if (src) {
        const normalized = applyPreviewUrlParams(src, { thumbnail, pageId, revision, bridge })
        let origin: string | null = null
        try {
          origin = new URL(normalized).origin
        } catch {
          origin = null
        }
        setState({ url: normalized, origin, error: null })
      } else {
        setState({ url: undefined, origin: null, error: null })
      }
      return
    }

    // Clear stale URL immediately when target file/session changes to prevent cross-session flashes
    setState((prev) => (prev.url || prev.error ? { url: undefined, origin: null, error: null } : prev))

    void ipc
      .resolvePreviewUrl({
        filePath: pageHtmlPath,
        sessionId,
        pageId,
        thumbnail,
        revision,
        bridge
      })
      .then((res) => {
        if (cancelled) return
        const fullUrl = applyPreviewUrlParams(res.url, { thumbnail, pageId, bridge })
        let origin: string | null = null
        try {
          origin = new URL(fullUrl).origin
        } catch {
          origin = null
        }
        setState({ url: fullUrl, origin, error: null })
      })
      .catch((error) => {
        if (cancelled) return
        setState({
          url: undefined,
          origin: null,
          error: error instanceof Error ? error.message : String(error)
        })
      })

    return () => {
      cancelled = true
    }
  }, [enabled, pageHtmlPath, src, sessionId, pageId, thumbnail, revision, bridge])

  return state
}

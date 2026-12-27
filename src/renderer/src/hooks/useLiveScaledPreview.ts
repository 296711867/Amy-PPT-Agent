import { useEffect, useRef, useState } from 'react'

export interface LiveScaledPreviewOptions {
  enabled: boolean
  intrinsicWidth: number
  intrinsicHeight: number
  rootMargin?: string
  fit?: 'width' | 'contain'
}

export interface LiveScaledPreviewState {
  containerRef: React.RefObject<HTMLDivElement | null>
  isVisible: boolean
  boxSize: { width: number; height: number }
  scale: number
  scaledWidth: number
  scaledHeight: number
  offsetX: number
  offsetY: number
}

/**
 * Shared ResizeObserver + IntersectionObserver hook for scaling live 16:9 / multi-ratio
 * slide or style preview iframes cleanly inside responsive thumbnail cards.
 */
export function useLiveScaledPreview({
  enabled,
  intrinsicWidth,
  intrinsicHeight,
  rootMargin = '180px',
  fit = 'contain'
}: LiveScaledPreviewOptions): LiveScaledPreviewState {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const [isVisible, setIsVisible] = useState(false)
  const [boxSize, setBoxSize] = useState({ width: 0, height: 0 })

  useEffect(() => {
    const el = containerRef.current
    if (!el || !enabled) return

    const updateSize = (): void => {
      const rect = el.getBoundingClientRect()
      if (rect.width > 0 && rect.height > 0) {
        setBoxSize((prev) =>
          Math.abs(prev.width - rect.width) < 0.5 && Math.abs(prev.height - rect.height) < 0.5
            ? prev
            : { width: rect.width, height: rect.height }
        )
      }
    }
    updateSize()

    let ro: ResizeObserver | null = null
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(updateSize)
      ro.observe(el)
    }

    let io: IntersectionObserver | null = null
    if (typeof IntersectionObserver !== 'undefined') {
      io = new IntersectionObserver(
        (entries) => {
          if (entries.some((entry) => entry.isIntersecting)) {
            setIsVisible(true)
          }
        },
        { rootMargin }
      )
      io.observe(el)
    } else {
      setIsVisible(true)
    }

    return () => {
      ro?.disconnect()
      io?.disconnect()
    }
  }, [enabled, rootMargin])

  const safeW = Math.max(1, intrinsicWidth)
  const safeH = Math.max(1, intrinsicHeight)
  const scale =
    boxSize.width > 0 && boxSize.height > 0
      ? fit === 'width'
        ? boxSize.width / safeW
        : Math.min(boxSize.width / safeW, boxSize.height / safeH)
      : 0.2
  const scaledWidth = safeW * scale
  const scaledHeight = safeH * scale
  const offsetX = boxSize.width > 0 ? Math.max(0, (boxSize.width - scaledWidth) / 2) : 0
  const offsetY = boxSize.height > 0 ? Math.max(0, (boxSize.height - scaledHeight) / 2) : 0

  return {
    containerRef,
    isVisible,
    boxSize,
    scale,
    scaledWidth,
    scaledHeight,
    offsetX,
    offsetY
  }
}

import { describe, expect, it } from 'vitest'
import {
  applyPreviewUrlParams,
  resolvePageHtmlPath,
  toPreviewFileUrl
} from '../../../src/renderer/src/components/presentation-webview/webview-utils'

describe('presentation preview URL utilities', () => {
  it('resolves a concrete page file from a deck index path', () => {
    expect(resolvePageHtmlPath('C:\\deck\\index.html', 'page-2')).toBe(
      'C:\\deck\\page-2.html'
    )
    expect(resolvePageHtmlPath('/deck/index.htm', 'page-3')).toBe('/deck/page-3.html')
    expect(resolvePageHtmlPath('/deck/custom.html', 'page-3')).toBe('/deck/custom.html')
    expect(resolvePageHtmlPath('/deck/index.html')).toBeUndefined()
  })

  it('encodes local paths through /api/local-asset and applies static preview parameters', () => {
    const url = new URL(
      toPreviewFileUrl('C:\\My Deck\\page 1.html', {
        thumbnail: true,
        pageId: 'page 1'
      })
    )

    expect(url.protocol).toBe('http:')
    expect(url.pathname).toBe('/api/local-asset')
    expect(url.searchParams.get('path')).toBe('C:\\My Deck\\page 1.html')
    expect(url.searchParams.get('fit')).toBe('off')
    expect(url.searchParams.get('print')).toBe('1')
    expect(url.searchParams.get('pptPlayback')).toBe('0')
    expect(url.searchParams.get('pptBridge')).toBe('1')
    expect(url.searchParams.get('thumbnail')).toBe('1')
    expect(url.searchParams.get('pageId')).toBe('page 1')
  })

  it('preserves existing URL parameters while replacing preview controls', () => {
    const url = new URL(applyPreviewUrlParams('https://example.test/page?fit=on&custom=1'))

    expect(url.searchParams.get('fit')).toBe('off')
    expect(url.searchParams.get('custom')).toBe('1')
    expect(url.searchParams.get('pptBridge')).toBe('1')
  })
})

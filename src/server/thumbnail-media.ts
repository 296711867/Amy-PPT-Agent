/**
 * Shared slide media readiness & bounded recovery script used by both:
 * 1. Live thumbnail preview iframes (`/__amy_thumb_guard.js` on the isolated preview origin)
 * 2. Headless Playwright PNG thumbnail capture (`waitForThumbnailMediaReady` in chromium.ts)
 */

export const CHECK_THUMBNAIL_MEDIA = String.raw`async (live = false) => {
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
  const parseUrl = (raw, base) => {
    try {
      return new URL(raw, base)
    } catch {
      return null
    }
  }
  const jobs = []
  const mount = location.pathname.match(/^\/preview\/[^/]+\//)?.[0] || ''
  const decodeImg = async (img) => {
    let timer
    try {
      if (img.complete && img.naturalWidth > 0) {
        if (typeof img.decode === 'function') {
          await Promise.race([
            img.decode().catch(() => undefined),
            new Promise((resolve) => {
              timer = setTimeout(resolve, 1500)
            })
          ])
        }
        return img.naturalWidth > 0
      }
      if (typeof img.decode === 'function') {
        await Promise.race([
          img.decode(),
          new Promise((_, reject) => {
            timer = setTimeout(() => reject(new Error('decode timeout')), 3000)
          })
        ])
        return img.naturalWidth > 0
      }
      await new Promise((resolve) => {
        timer = setTimeout(resolve, 3000)
        img.addEventListener('load', resolve, { once: true })
        img.addEventListener('error', resolve, { once: true })
      })
      return img.complete && img.naturalWidth > 0
    } catch {
      return Boolean(img.complete && img.naturalWidth > 0)
    } finally {
      clearTimeout(timer)
    }
  }
  const check = async (raw, img, apply) => {
    const trimmed = String(raw || '').trim()
    if (!trimmed || trimmed.startsWith('#')) return true
    const url = parseUrl(trimmed, document.baseURI)
    if (!url) return true
    if (/^(data|blob):$/i.test(url.protocol)) {
      return img ? decodeImg(img) : true
    }
    const retryable = Boolean(
      live &&
        mount &&
        url.origin === location.origin &&
        url.pathname.startsWith(mount) &&
        !url.username &&
        !url.password
    )
    const delays = retryable ? [0, 250, 700] : [0]
    for (const delay of delays) {
      if (delay > 0) {
        await sleep(delay)
        const previous = url.href
        url.searchParams.set('_imgRetry', String(Date.now()))
        apply(previous, url.href)
      }
      const probe = img || new Image()
      if (!img) {
        probe.decoding = 'sync'
        probe.src = url.href
      }
      if (await decodeImg(probe)) return true
    }
    return false
  }
  for (const img of Array.from(document.images || [])) {
    try {
      img.loading = 'eager'
      img.decoding = 'sync'
    } catch {
      // ignore read-only attribute errors
    }
    const raw = img.currentSrc || img.getAttribute('src') || img.src
    jobs.push(
      check(raw, img, (oldHref, nextHref) => {
        const picture = img.closest('picture')
        const sources = picture ? Array.from(picture.querySelectorAll('source[srcset]')) : []
        for (const node of [...sources, img]) {
          const srcset = node.getAttribute('srcset')
          if (!srcset) continue
          const updated = srcset.replace(/(\S+?)(,*)(?=\s|$)/g, (all, value, commas) => {
            const candidate = parseUrl(value, document.baseURI)
            return candidate && candidate.href === oldHref ? nextHref + commas : all
          })
          node.setAttribute('srcset', updated)
        }
        const curSrc = parseUrl(img.getAttribute('src') || '', document.baseURI)?.href
        if (curSrc === oldHref || (!img.getAttribute('srcset') && sources.length === 0)) {
          img.src = nextHref
        }
      })
    )
  }
  for (const el of Array.from(document.querySelectorAll('svg image'))) {
    const raw =
      el.getAttribute('href') || el.getAttributeNS('http://www.w3.org/1999/xlink', 'href') || ''
    jobs.push(
      check(raw, null, (_oldHref, nextHref) => {
        el.setAttribute('href', nextHref)
      })
    )
  }
  for (const el of Array.from(document.querySelectorAll('*'))) {
    const bg = getComputedStyle(el).backgroundImage
    if (!bg || bg === 'none' || !bg.includes('url(')) continue
    for (const match of bg.matchAll(/url\(\s*(?:"([^"]*)"|'([^']*)'|([^)]*))\s*\)/gi)) {
      const raw = (match[1] ?? match[2] ?? match[3] ?? '').trim()
      if (!raw) continue
      jobs.push(
        check(raw, null, (oldHref, nextHref) => {
          const current = getComputedStyle(el).backgroundImage
          if (current && current.includes(oldHref)) {
            el.style.setProperty('background-image', current.split(oldHref).join(nextHref), 'important')
          }
        })
      )
    }
  }
  if (jobs.length === 0) return 0
  const results = await Promise.allSettled(jobs)
  return results.filter((r) => r.status === 'rejected' || !r.value).length
}`

export const THUMB_GUARD_JS = String.raw`(() => {
  if (typeof window === 'undefined' || window.__amyThumbGuardInstalled) return
  window.__amyThumbGuardInstalled = true
  const check = ${CHECK_THUMBNAIL_MEDIA}
  const protocol = 'amy-preview-v1'
  const parseOrigin = (raw) => {
    try {
      return raw ? new URL(raw).origin : null
    } catch {
      return null
    }
  }
  const origins = new Set(
    (document.currentScript?.getAttribute('data-parent-origins') || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
  )
  let target = parseOrigin(document.referrer)
  if (!target && origins.size === 1) {
    target = Array.from(origins)[0]
  }
  let running = false
  let pendingRerun = false
  const send = (event, message = '') => {
    if (!window.parent || window.parent === window) return
    if (!target || (origins.size > 0 && !origins.has(target))) return
    try {
      window.parent.postMessage({ protocol, kind: 'event', event, message }, target)
    } catch {
      // Parent window may have navigated away
    }
  }
  const nudgeCompositor = () => {
    try {
      if (typeof document.documentElement.animate === 'function') {
        document.documentElement.animate([{ opacity: 0.998 }, { opacity: 1 }], { duration: 34 })
      }
    } catch {
      // ignore unsupported Web Animations environments
    }
  }
  async function ensure() {
    if (document.readyState === 'loading') return
    if (running) {
      pendingRerun = true
      return
    }
    running = true
    try {
      const failed = await check(true)
      if (failed > 0) {
        send('thumbnail-media-error', String(failed) + ' images failed')
      } else {
        nudgeCompositor()
        send('thumbnail-media-ready')
      }
    } catch {
      send('thumbnail-media-error', 'Media check failed')
    } finally {
      running = false
      if (pendingRerun) {
        pendingRerun = false
        void ensure()
      }
    }
  }
  window.addEventListener('message', (e) => {
    if (e.source !== window.parent) return
    if (origins.size > 0 && !origins.has(e.origin)) return
    const d = e.data
    if (!d || d.protocol !== protocol || d.kind !== 'command' || d.command !== 'cmd:ensureImages') return
    target = e.origin
    send('thumbnail-guard-ready')
    void ensure()
  })
  if (document.readyState === 'loading') {
    document.addEventListener(
      'DOMContentLoaded',
      () => {
        send('thumbnail-guard-ready')
        void ensure()
      },
      { once: true }
    )
  } else {
    send('thumbnail-guard-ready')
    void ensure()
  }
})()`

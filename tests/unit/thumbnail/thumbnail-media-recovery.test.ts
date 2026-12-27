import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { CHECK_THUMBNAIL_MEDIA, THUMB_GUARD_JS } from '../../../src/server/thumbnail-media'
import {
  buildPreviewUrlForFile,
  registerAllowedWorkspaceRoot
} from '../../../src/server/files/mounts'

describe('thumbnail media guard & preview revision invalidation', () => {
  const tempDirs: string[] = []

  afterEach(() => {
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop()
      if (dir) fs.rmSync(dir, { recursive: true, force: true })
    }
  })

  it('compiles shared thumbnail media check & guard scripts cleanly without syntax errors', () => {
    expect(() => new Function(`return (${CHECK_THUMBNAIL_MEDIA})`)).not.toThrow()
    expect(() => new Function(THUMB_GUARD_JS)).not.toThrow()
    expect(THUMB_GUARD_JS).toContain('cmd:ensureImages')
    expect(THUMB_GUARD_JS).toContain('thumbnail-media-error')
    expect(THUMB_GUARD_JS).toContain('thumbnail-media-ready')
    expect(THUMB_GUARD_JS).toContain('_imgRetry')
  })

  it('includes file mtime and protocol version in preview URLs so retries and updates bust stale cache', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'amy-preview-rev-'))
    tempDirs.push(dir)
    registerAllowedWorkspaceRoot(dir)

    const slidePath = path.join(dir, 'page-6.html')
    fs.writeFileSync(slidePath, '<!doctype html><html><body>p6</body></html>')

    const first = buildPreviewUrlForFile(slidePath, { thumbnail: true, bridge: false })
    expect(first.revision).toMatch(/^p2-\d+-0$/)
    expect(first.url).toContain(`/preview/${first.mountId}/${first.revision}/page-6.html`)
    expect(first.url).toContain('pptThumbnail=1')
    expect(first.url).not.toContain('pptBridge=1')

    const retried = buildPreviewUrlForFile(slidePath, {
      thumbnail: true,
      bridge: false,
      revision: 1735000000000
    })
    expect(retried.revision).toMatch(/^p2-\d+-1735000000000$/)
    expect(retried.url).not.toBe(first.url)

    const newer = new Date(Date.now() + 5_000)
    fs.utimesSync(slidePath, newer, newer)
    const afterEdit = buildPreviewUrlForFile(slidePath, { thumbnail: true, bridge: false })
    expect(afterEdit.revision).not.toBe(first.revision)
  })
})

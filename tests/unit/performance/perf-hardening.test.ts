import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { PNG } from 'pngjs'
import { readPngDimensions, resizePngBuffer } from '@server/renderer/png-utils'
import { isPathInsideDir } from '@shared/path-safety'
import { resolvePageWorkerCount } from '@shared/page-concurrency'
import { rmWithRetry } from '../../helpers/rm-retry'
import { PPTDatabase } from '../../../src/main/db/database'
import { createRuntimeConcurrencyGate } from '../../../src/main/generation/concurrency-gate'
import {
  getBrandIconCount,
  getTotalIconCount,
  isBrandIconId,
  isKnownIconId,
  searchIcons
} from '../../../src/main/presentation/icons/icon-registry'
import { replaceDataIcons } from '../../../src/main/presentation/icons/data-icon-replacer'
import {
  assertPublicHttpsUrl,
  classifyOpenLicense,
  isPrivateOrReservedIp,
  matchesRequiredTerms
} from '../../../src/main/agent-runtime/provider/image/open-web-search'

function makeTestPng(width: number, height: number): Buffer {
  const png = new PNG({ width, height })
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const idx = (y * width + x) * 4
      png.data[idx] = (x * 7) & 255
      png.data[idx + 1] = (y * 13) & 255
      png.data[idx + 2] = 180
      png.data[idx + 3] = 255
    }
  }
  return PNG.sync.write(png)
}

describe('Performance & engineering hardening primitives', () => {
  it('reads PNG dimensions in O(1) from IHDR and short-circuits resize when unchanged', () => {
    const buf = makeTestPng(160, 90)
    expect(readPngDimensions(buf)).toEqual({ width: 160, height: 90 })
    expect(readPngDimensions(Buffer.from('not-a-png'))).toBeNull()

    // Exact dimension match returns original buffer reference without re-encoding
    const same = resizePngBuffer(buf, 160, 90)
    expect(same).toBe(buf)

    // Bilinear downsample produces exact target dimensions
    const resized = resizePngBuffer(buf, 64, 36)
    expect(readPngDimensions(resized)).toEqual({ width: 64, height: 36 })
  })

  it('prevents sibling directory prefix traversal in isPathInsideDir', () => {
    const root = path.resolve(os.tmpdir(), 'amy-dist')
    const sibling = path.resolve(os.tmpdir(), 'amy-dist-secret', 'leak.txt')
    const child = path.resolve(root, 'assets', 'app.js')
    expect(isPathInsideDir(child, root)).toBe(true)
    expect(isPathInsideDir(root, root)).toBe(true)
    expect(isPathInsideDir(sibling, root)).toBe(false)
  })

  it('enables batched project/run lookup and clean WAL teardown on PPTDatabase', async () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'amy-ppt-perf-db-'))
    const dbPath = path.join(tempDir, 'perf.db')
    const db = new PPTDatabase(dbPath)
    try {
      await db.init()
      await db.createSession({
        id: 'sess-a',
        title: 'Deck A',
        provider: 'openai',
        model: 'gpt-4o',
        slideSizeId: 'wide-16-9',
        slideWidth: 1600,
        slideHeight: 900
      })
      await db.createSession({
        id: 'sess-b',
        title: 'Deck B',
        provider: 'openai',
        model: 'gpt-4o',
        slideSizeId: 'wide-16-9',
        slideWidth: 1600,
        slideHeight: 900
      })
      await db.createProject({
        session_id: 'sess-a',
        title: 'Deck A',
        output_path: path.join(tempDir, 'proj-a'),
        root_path: path.join(tempDir, 'proj-a')
      })
      await db.createProject({
        session_id: 'sess-b',
        title: 'Deck B',
        output_path: path.join(tempDir, 'proj-b'),
        root_path: path.join(tempDir, 'proj-b')
      })
      await db.createGenerationRun({
        id: 'run-a1',
        sessionId: 'sess-a',
        mode: 'generate',
        totalPages: 6
      })

      const projectsMap = await db.getProjectsForSessions(['sess-a', 'sess-b', 'missing'])
      expect(projectsMap.size).toBe(2)
      expect(projectsMap.get('sess-a')?.root_path).toContain('proj-a')
      expect(projectsMap.get('sess-b')?.root_path).toContain('proj-b')

      const distinctRoots = await db.listDistinctProjectRoots()
      expect(distinctRoots.length).toBe(2)

      const runsMap = await db.getLatestGenerationRuns(['sess-a', 'sess-b'])
      expect(runsMap.get('sess-a')?.id).toBe('run-a1')
      expect(runsMap.has('sess-b')).toBe(false)
    } finally {
      await db.close()
      await rmWithRetry(tempDir)
    }
  })

  it('supports curated ppt-master brand SVG icons with fill="currentColor" and strict sanitization', () => {
    expect(getBrandIconCount()).toBeGreaterThanOrEqual(100)
    expect(getTotalIconCount()).toBeGreaterThan(1750)
    expect(isKnownIconId('brand-github')).toBe(true)
    expect(isBrandIconId('brand-github')).toBe(true)
    expect(isBrandIconId('arrow-right')).toBe(false)

    const hits = searchIcons('github', 5)
    expect(hits.some((item) => item.id === 'brand-github')).toBe(true)

    const replaced = replaceDataIcons(
      '<div><svg data-icon="brand-github" class="w-6 h-6" onclick="alert(1)"></svg></div>'
    )
    expect(replaced.unknownIds).toEqual([])
    expect(replaced.html).toContain('fill="currentColor"')
    expect(replaced.html).toContain('<path d="')
    expect(replaced.html).not.toContain('onclick')
    expect(replaced.html).not.toContain('data-icon')
  })

  it('enforces SSRF IP blocking, strict open-license filtering, and requiredTerms entity gating', async () => {
    // SSRF IP guards
    expect(isPrivateOrReservedIp('127.0.0.1')).toBe(true)
    expect(isPrivateOrReservedIp('169.254.169.254')).toBe(true)
    expect(isPrivateOrReservedIp('10.0.0.5')).toBe(true)
    expect(isPrivateOrReservedIp('192.168.1.1')).toBe(true)
    expect(isPrivateOrReservedIp('::1')).toBe(true)
    expect(isPrivateOrReservedIp('::ffff:127.0.0.1')).toBe(true)
    expect(isPrivateOrReservedIp('8.8.8.8')).toBe(false)

    await expect(assertPublicHttpsUrl('http://example.com/a.jpg')).rejects.toThrow(/HTTPS/i)
    await expect(assertPublicHttpsUrl('https://127.0.0.1/secret.png')).rejects.toThrow(/private/i)
    await expect(assertPublicHttpsUrl('https://localhost/test.png')).rejects.toThrow(/local/i)

    // Strict license tiers
    expect(classifyOpenLicense('cc0')).toBe('no-attribution')
    expect(classifyOpenLicense('Public Domain')).toBe('no-attribution')
    expect(classifyOpenLicense('CC-BY-4.0')).toBe('attribution-required')
    expect(classifyOpenLicense('CC-BY-SA 4.0')).toBe('attribution-required')
    expect(classifyOpenLicense('CC-BY-NC 4.0')).toBeNull()
    expect(classifyOpenLicense('CC-BY-ND 4.0')).toBeNull()
    expect(classifyOpenLicense('')).toBeNull()

    // Subject entity requiredTerms (AND across groups, OR via `|`)
    expect(
      matchesRequiredTerms('Tesla Model Y electric SUV driving on highway', [
        'Tesla',
        'Model Y|Model 3'
      ])
    ).toBe(true)
    expect(
      matchesRequiredTerms('Generic red sedan driving on highway', ['Tesla', 'Model Y|Model 3'])
    ).toBe(false)
  })

  it('scales LLM worker concurrency up to 6 in turbo mode with monotonic AIMD halving', () => {
    expect(resolvePageWorkerCount('serial', 10)).toBe(1)
    expect(resolvePageWorkerCount('auto', 10)).toBe(3)
    expect(resolvePageWorkerCount('parallel', 10)).toBe(4)
    expect(resolvePageWorkerCount('turbo', 10)).toBe(6)
    expect(resolvePageWorkerCount('turbo', 3)).toBe(3)

    const gate = createRuntimeConcurrencyGate(6)
    expect(gate.capacity).toBe(6)
    gate.downgradeCapacity(Math.max(1, Math.floor(gate.capacity / 2)))
    expect(gate.capacity).toBe(3)
    gate.downgradeCapacity(Math.max(1, Math.floor(gate.capacity / 2)))
    expect(gate.capacity).toBe(1)
    // Monotonic: cannot raise capacity mid-run
    gate.downgradeCapacity(4)
    expect(gate.capacity).toBe(1)
  })
})

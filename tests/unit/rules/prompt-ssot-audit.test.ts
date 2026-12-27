import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  ANTI_HABIT_CATALOG,
  AUXILIARY_TEXT_SELECTORS,
  DEFAULT_ANTI_HABIT_RULES,
  DEFAULT_LAYOUT_RULES,
  NARRATIVE_MODES,
  READING_MODES,
  compileUnifiedRules,
  normalizeUnifiedRules,
  resolveCanvasFontFloors,
  sanitizeStyleSkillPrompt
} from '../../../src/shared/layout-rules'
import { isPathInsideDir, normalizePathForCompare } from '../../../src/shared/path-safety'
import { classifyRenderedPageSnapshot } from '../../../src/main/presentation/html/rendered-page-validator'

const readRepoFile = (relPath: string): string =>
  fs.readFileSync(path.resolve(relPath), 'utf-8')

describe('SSOT & prompt governance audit (inspired by ppt-master prompt_audit)', () => {
  it('enforces single-owner font floor and auxiliary selector definitions across HTML validators and page shell', () => {
    const validatorSrc = readRepoFile('src/main/presentation/html/page-quality-validator.ts')
    const pageShellSrc = readRepoFile('src/main/presentation/html/page-shell.ts')
    const renderedSrc = readRepoFile('src/main/presentation/html/rendered-page-validator.ts')

    expect(validatorSrc).toContain('AUXILIARY_TEXT_SELECTORS')
    expect(validatorSrc).toContain('resolveCanvasFontFloors')
    expect(validatorSrc).not.toContain('const resolveFontFloors =')

    expect(pageShellSrc).toContain('AUXILIARY_TEXT_SELECTORS')
    expect(pageShellSrc).toContain('resolveCanvasFontFloors')
    expect(pageShellSrc).not.toContain('Math.round(18 * heightScale)')

    expect(renderedSrc).toContain('resolveCanvasFontFloors')
    expect(AUXILIARY_TEXT_SELECTORS.length).toBeGreaterThanOrEqual(8)
  })

  it('enforces single-owner path-safety helper across server mounts and session handlers', () => {
    const mountsSrc = readRepoFile('src/server/files/mounts.ts')
    const sessionProjectSrc = readRepoFile('src/main/ipc/runtime/session-project.ts')
    const sessionHandlersSrc = readRepoFile('src/main/session/handlers.ts')

    expect(mountsSrc).toContain("from '@shared/path-safety'")
    expect(sessionProjectSrc).toContain("from '@shared/path-safety'")
    expect(sessionHandlersSrc).toContain("from '@shared/path-safety'")

    expect(isPathInsideDir('/tmp/root/sub/file.html', '/tmp/root')).toBe(true)
    expect(isPathInsideDir('/tmp/root-other/file.html', '/tmp/root')).toBe(false)
    expect(normalizePathForCompare('/tmp/a')).toBeTruthy()
  })

  it('keeps scaled body floor consistent across non-900h canvases with zero hardcoded 18px conflict', () => {
    const portraitCompiled = compileUnifiedRules(DEFAULT_LAYOUT_RULES, {
      width: 900,
      height: 1600,
      label: '9:16'
    })
    const expectedFloors = resolveCanvasFontFloors(1600, true)

    expect(portraitCompiled.typography.bodyFloorPx).toBe(expectedFloors.bodyFloorPx)
    expect(portraitCompiled.typography.headingFloorPx).toBe(expectedFloors.headingFloorPx)
    expect(portraitCompiled.prompt).toContain(`≥${expectedFloors.bodyFloorPx}px 的清晰正文`)
    expect(portraitCompiled.prompt).toContain(`正文 ≥${expectedFloors.bodyFloorPx}px`)
  })

  it('compiles orthogonal Narrative Mode, Reading Mode, and Whole-Roster Rhythm into unified rules', () => {
    expect(NARRATIVE_MODES).toContain('pyramid')
    expect(READING_MODES).toContain('presentation')

    const compiled = compileUnifiedRules({
      ...DEFAULT_LAYOUT_RULES,
      narrativeMode: 'pyramid',
      readingMode: 'presentation'
    })

    expect(compiled.rules.narrativeMode).toBe('pyramid')
    expect(compiled.rules.readingMode).toBe('presentation')
    expect(compiled.prompt).toContain('Pyramid (结论先行)')
    expect(compiled.prompt).toContain('Presentation (极简舞台演讲)')
    expect(compiled.planningDigest).toContain('Pyramid (结论先行)')
    expect(compiled.planningDigest).toContain('breathing')
  })

  it('keeps ANTI_HABIT_CATALOG synchronized with DEFAULT_ANTI_HABIT_RULES and style prompt sanitizer', () => {
    const catalogKeys = new Set(ANTI_HABIT_CATALOG.map((item) => item.key))
    for (const key of Object.keys(DEFAULT_ANTI_HABIT_RULES)) {
      expect(catalogKeys.has(key as keyof typeof DEFAULT_ANTI_HABIT_RULES)).toBe(true)
    }

    const relaxedRules = normalizeUnifiedRules({
      ...DEFAULT_LAYOUT_RULES,
      antiHabits: {
        ...DEFAULT_ANTI_HABIT_RULES,
        forbidFooterMicroText: false
      }
    })
    const sample = '使用温暖暖白底色。\n页脚可以放置机构名称。'
    expect(sanitizeStyleSkillPrompt(sample, DEFAULT_LAYOUT_RULES)).not.toContain('页脚可以放置机构名称')
    expect(sanitizeStyleSkillPrompt(sample, relaxedRules)).toContain('页脚可以放置机构名称')
  })

  it('enforces upper character budgets on compiled rules prompt and planning digest to prevent token bloat', () => {
    const compiled = compileUnifiedRules(DEFAULT_LAYOUT_RULES, {
      width: 1600,
      height: 900,
      label: '16:9'
    })
    expect(compiled.prompt.length).toBeLessThan(6500)
    expect(compiled.planningDigest.length).toBeLessThan(1500)
  })

  it('catches broken rendered images (H8 rubric) in classifyRenderedPageSnapshot', () => {
    const violations = classifyRenderedPageSnapshot({
      scale: 1,
      canvas: { x: 0, y: 0, width: 1600, height: 900 },
      texts: [],
      brokenImages: ['./images/missing-hero.png']
    })

    expect(violations.some((v) => v.code === 'render-image-broken' && v.severity === 'error')).toBe(
      true
    )
  })
})

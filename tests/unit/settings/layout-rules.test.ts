import { describe, expect, it } from 'vitest'
import {
  DEFAULT_LAYOUT_RULES,
  buildLayoutRulesPrompt,
  normalizeLayoutRules
} from '../../../src/shared/layout-rules'

describe('unified layout rules profile (schema v4)', () => {
  it('uses presentation-native anti-habit defaults', () => {
    expect(normalizeLayoutRules(undefined)).toEqual(DEFAULT_LAYOUT_RULES)

    const prompt = buildLayoutRulesPrompt(undefined)
    expect(prompt).toContain('## Amy-PPT Unified Presentation Rules')
    expect(prompt).toContain('绝对禁止的 PPT 陋习')
    expect(prompt).toContain('严禁各种底部小字')
    expect(prompt).toContain('严禁标题下加小字')
    expect(prompt).toContain('presentation-native composition')
    expect(prompt).toContain('dashboard shells')
    expect(prompt).toContain('at most 3 primary content blocks')
    expect(prompt).toContain('10% left/right and 12% top/bottom')
    expect(prompt).toContain('module title ~28px')
    expect(prompt).toContain('data-role="image-placeholder"')
    expect(prompt).toContain('## Amy-PPT 统一专业构图原则')
    expect(prompt).toContain('staircase-strips')
  })

  it('normalizes unknown values and clamps numeric controls', () => {
    const rules = normalizeLayoutRules({
      enabled: 'yes',
      preset: 'unknown',
      density: 'invalid',
      compositionMode: 'invalid',
      contentModuleStyle: 'invalid',
      enabledPatterns: ['staircase-strips', 'not-a-pattern'],
      maxContentBlocks: 99,
      heroMinPercent: 5,
      safeAreaHorizontalPercent: 99,
      safeAreaVerticalPercent: 1,
      bodySize: 4,
      cardGap: 100,
      slideSubtitleSize: 99,
      moduleTitleSize: 1,
      staircaseOffset: 999
    })

    expect(rules).toMatchObject({
      enabled: true,
      preset: 'professional',
      density: 'balanced',
      schemaVersion: 4,
      compositionMode: 'native-ppt',
      contentModuleStyle: 'adaptive',
      enabledPatterns: ['staircase-strips'],
      maxContentBlocks: 6,
      heroMinPercent: 30,
      safeAreaHorizontalPercent: 14,
      safeAreaVerticalPercent: 10,
      bodySize: 18,
      cardGap: 40,
      slideSubtitleSize: 36,
      moduleTitleSize: 20,
      staircaseOffset: 96
    })
  })

  it('converts proportional safe areas and type targets for the current canvas', () => {
    const widePrompt = buildLayoutRulesPrompt(undefined, {
      label: '16:9',
      width: 1600,
      height: 900
    })
    const standardPrompt = buildLayoutRulesPrompt(undefined, {
      label: '4:3',
      width: 1600,
      height: 1200
    })

    expect(widePrompt).toContain('160px left/right and 108px top/bottom')
    expect(widePrompt).toContain('slide title ~48px')
    expect(standardPrompt).toContain('160px left/right and 144px top/bottom')
    expect(standardPrompt).toContain('slide title ~64px')
  })

  it('upgrades legacy fields and preserves an intentionally empty v4 editor', () => {
    expect(normalizeLayoutRules({ expertMarkdown: '' }).expertMarkdown).toContain(
      '## Amy-PPT 统一专业构图原则'
    )
    expect(
      normalizeLayoutRules({ schemaVersion: 2, cardTitleSize: 31, expertMarkdown: '# Legacy' })
    ).toMatchObject({
      schemaVersion: 4,
      moduleTitleSize: 31,
      expertMarkdown: '# Legacy'
    })
    expect(normalizeLayoutRules({ schemaVersion: 4, expertMarkdown: '' }).expertMarkdown).toBe('')
  })

  it('normalizes expert Markdown and limits its prompt size', () => {
    const expertMarkdown = `\0## Team rules\r\n${'x'.repeat(13_000)}`
    const rules = normalizeLayoutRules({ expertMarkdown })

    expect(rules.expertMarkdown).not.toContain('\0')
    expect(rules.expertMarkdown).not.toContain('\r')
    expect(rules.expertMarkdown.length).toBe(12_000)
    expect(buildLayoutRulesPrompt(rules)).toContain('### Custom Expert Rules')
    expect(buildLayoutRulesPrompt(rules)).toContain('## Team rules')
  })

  it('does not emit a prompt when the profile is disabled', () => {
    expect(buildLayoutRulesPrompt({ enabled: false, expertMarkdown: '# ignored' })).toBe('')
  })

  it('emits deck-level structural consistency hard contract', () => {
    const prompt = buildLayoutRulesPrompt(undefined)

    expect(prompt).toContain('### Deck-level structural consistency')
    expect(prompt).toContain('留白基准')
    expect(prompt).toContain('卡片与图标基准')
    expect(prompt).toContain('标题带基准')
    expect(prompt).toContain('items-stretch')
    expect(prompt).toContain('flex-1')
  })
})

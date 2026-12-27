import { describe, expect, it } from 'vitest'
import {
  DEFAULT_ANTI_HABIT_RULES,
  DEFAULT_LAYOUT_RULES,
  buildLayoutRulesPrompt,
  normalizeLayoutRules
} from '../../../src/shared/layout-rules'

describe('subtitle and takeaway-line controls (Unified Rules v4)', () => {
  it('defaults to no takeaway line and no subtitles anywhere', () => {
    expect(DEFAULT_LAYOUT_RULES.summaryLineMode).toBe('off')
    expect(DEFAULT_LAYOUT_RULES.subtitleMode).toBe('off')
    expect(DEFAULT_LAYOUT_RULES.antiHabits.forbidTitleSubtext).toBe(true)
    expect(DEFAULT_LAYOUT_RULES.antiHabits.allowCoverSubtitle).toBe(false)
    expect(DEFAULT_LAYOUT_RULES.antiHabits.forbidBottomTakeawayBar).toBe(true)
  })

  it('normalizes the subtitle mode with a fallback for invalid values', () => {
    expect(normalizeLayoutRules({ subtitleMode: 'off' }).subtitleMode).toBe('off')
    expect(normalizeLayoutRules({ subtitleMode: 'nonsense' }).subtitleMode).toBe(
      DEFAULT_LAYOUT_RULES.subtitleMode
    )
    expect(normalizeLayoutRules({}).subtitleMode).toBe(DEFAULT_LAYOUT_RULES.subtitleMode)
  })

  it('migrates legacy v3 profiles to v4 while keeping preset and explicit anti-habit safeguards', () => {
    const legacy = { schemaVersion: 3, preset: 'keynote', summaryLineMode: 'always' }
    const rules = normalizeLayoutRules(legacy)
    expect(rules.schemaVersion).toBe(4)
    expect(rules.preset).toBe('keynote')
    expect(rules.antiHabits.forbidFooterMicroText).toBe(true)
    expect(rules.antiHabits.forbidTitleSubtext).toBe(true)
  })

  it('injects the subtitle rule for each explicit anti-habit configuration', () => {
    expect(
      buildLayoutRulesPrompt({
        subtitleMode: 'on',
        antiHabits: { ...DEFAULT_ANTI_HABIT_RULES, forbidTitleSubtext: false }
      })
    ).toContain('Slide-level subtitles are allowed')

    expect(
      buildLayoutRulesPrompt({
        subtitleMode: 'content-off',
        antiHabits: { ...DEFAULT_ANTI_HABIT_RULES, forbidTitleSubtext: true, allowCoverSubtitle: true }
      })
    ).toContain('normal content slides')

    expect(buildLayoutRulesPrompt({ subtitleMode: 'off' })).toContain('STRICTLY FORBID any subtitle')
  })

  it('drops the subtitle type tier when subtitles are fully off', () => {
    const prompt = buildLayoutRulesPrompt({ subtitleMode: 'off' })
    expect(prompt).not.toContain('slide subtitle')

    const kept = buildLayoutRulesPrompt({
      subtitleMode: 'content-off',
      antiHabits: { ...DEFAULT_ANTI_HABIT_RULES, forbidTitleSubtext: true, allowCoverSubtitle: true }
    })
    expect(kept).toContain('cover/divider subtitle')
  })

  it('switches the takeaway-line rule text per mode', () => {
    expect(buildLayoutRulesPrompt({ summaryLineMode: 'off' })).toContain(
      'NEVER add a separate bottom takeaway'
    )
    expect(
      buildLayoutRulesPrompt({
        summaryLineMode: 'always',
        antiHabits: { ...DEFAULT_ANTI_HABIT_RULES, forbidBottomTakeawayBar: false }
      })
    ).toContain('Add one concise takeaway')
    expect(
      buildLayoutRulesPrompt({
        summaryLineMode: 'contextual',
        antiHabits: { ...DEFAULT_ANTI_HABIT_RULES, forbidBottomTakeawayBar: false }
      })
    ).toContain('Add one concise takeaway line on data')
  })
})

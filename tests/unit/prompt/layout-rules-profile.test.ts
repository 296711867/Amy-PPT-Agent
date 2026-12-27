import { describe, expect, it } from 'vitest'
import { buildDeckAgentSystemPrompt, buildEditAgentSystemPrompt } from '../../../src/main/agent-runtime/prompt'
import type { SessionDeckGenerationContext } from '../../../src/main/agent-runtime/agent'
import { buildLayoutRulesPrompt } from '../../../src/shared/layout-rules'
import { resolveSlideSize } from '../../../src/shared/slide-size'

const layoutRulesPrompt = buildLayoutRulesPrompt({
  preset: 'consulting',
  compositionMode: 'native-ppt',
  enabledPatterns: ['staircase-strips', 'trend-exhibit'],
  expertMarkdown: '## Team layout rule\n- Lead with the conclusion.'
})

const baseContext: SessionDeckGenerationContext = {
  sessionId: 'session-layout-rules',
  projectDir: '/tmp/project',
  indexPath: '/tmp/project/index.html',
  pageFileMap: { 'page-1': '/tmp/project/page-1.html' },
  topic: 'Quarterly report',
  deckTitle: 'Quarterly report',
  styleId: 'test-style',
  styleSkillPrompt: 'Use a clean business style.',
  layoutRulesPrompt,
  userMessage: 'Create the report.',
  outlineTitles: ['Overview'],
  outlineItems: [{ title: 'Overview', contentOutline: 'Summarize the quarter.' }],
  slideSize: resolveSlideSize({ id: 'wide-16-9' }),
  appLocale: 'en'
}

describe('layout rules prompt injection (Unified Rules v4)', () => {
  it('injects the unified rules profile into deck generation', () => {
    const prompt = buildDeckAgentSystemPrompt('test-style', baseContext)

    expect(prompt).toContain('## Amy-PPT Unified Presentation Rules')
    expect(prompt).toContain('绝对禁止的 PPT 陋习')
    expect(prompt).toContain('dashboard shells')
    expect(prompt).toContain('trend-exhibit, staircase-strips')
    expect(prompt).toContain('## Team layout rule')
    expect(prompt).toContain('STRICT PRIORITY ORDER')
  })

  it('promotes the title band and anti-habit rules to deck-level contracts', () => {
    const prompt = buildLayoutRulesPrompt(
      {
        preset: 'consulting',
        compositionMode: 'native-ppt',
        enabledPatterns: ['staircase-strips']
      },
      resolveSlideSize({ id: 'wide-16-9' })
    )

    expect(prompt).toContain('- 标题带基准：')
    expect(prompt).toContain('禁止标题上方眉标/标签')
    expect(prompt).toContain('禁止内容页标题下方副标题/小字')
  })

  it('injects the unified profile into every edit scope', () => {
    const contexts: SessionDeckGenerationContext[] = [
      { ...baseContext, mode: 'edit', editScope: 'presentation-container' },
      {
        ...baseContext,
        mode: 'edit',
        editScope: 'page',
        selectedPageId: 'page-1',
        selectedSelector: '.metric'
      },
      {
        ...baseContext,
        mode: 'edit',
        editScope: 'page',
        selectedPageId: 'page-1'
      },
      { ...baseContext, mode: 'edit', editScope: 'deck', selectPageIds: ['page-1'] }
    ]

    for (const context of contexts) {
      const prompt = buildEditAgentSystemPrompt('test-style', context)
      expect(prompt).toContain('## Amy-PPT Unified Presentation Rules')
      expect(prompt).toContain('## Team layout rule')
    }
  })

  it('does not add an empty profile section', () => {
    const prompt = buildDeckAgentSystemPrompt('test-style', {
      ...baseContext,
      layoutRulesPrompt: ''
    })

    expect(prompt).not.toContain('## Amy-PPT Unified Presentation Rules')
  })
})

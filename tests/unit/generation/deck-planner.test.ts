import { beforeEach, describe, expect, it, vi } from 'vitest'

const { invoke, resolveModel } = vi.hoisted(() => {
  const invoke = vi.fn()
  return {
    invoke,
    resolveModel: vi.fn(() => ({ invoke }))
  }
})

vi.mock('../../../src/main/agent-runtime/model', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../src/main/agent-runtime/model')>()
  return {
    ...actual,
    resolveModel,
    runWithModelTemperatureControl: (_control: unknown, task: () => unknown) => task()
  }
})

import { planDeckWithLLM } from '../../../src/main/generation/planning/deck-planner'

describe('deck planner', () => {
  beforeEach(() => {
    invoke.mockReset()
    resolveModel.mockClear()
  })

  it('retries invalid output and normalizes the requested page count', async () => {
    invoke.mockResolvedValueOnce({ content: '{"title":"not-an-array"}' }).mockResolvedValueOnce({
      content: JSON.stringify([
        {
          title: 'Market context',
          keyPoints: ['Demand', 'Competition'],
          layoutIntent: 'comparison',
          visualFormat: 'diagram-comparison',
          audienceMove: 'sees a crowded market → understands the opening',
          contentStructure: 'comparison',
          moduleCount: 20,
          visualAspect: 'landscape',
          contentDensity: 'balanced',
          layoutId: null
        },
        {
          title: 'Next steps',
          keyPoints: ['Pilot', 'Measure'],
          layoutIntent: 'process',
          visualFormat: 'diagram-flow',
          audienceMove: 'knows the strategy → can start the pilot',
          contentStructure: 'flow',
          moduleCount: 2,
          visualAspect: 'mixed',
          contentDensity: 'balanced',
          layoutId: null
        }
      ])
    })
    const emit = vi.fn()

    const result = await planDeckWithLLM({
      provider: 'openai',
      apiKey: 'test-key',
      model: 'test-model',
      baseUrl: 'https://example.test',
      styleId: null,
      totalPages: 2,
      topic: 'Product strategy',
      userMessage: 'Build a concise strategy deck',
      emit
    })

    expect(result).toHaveLength(2)
    expect(result[0].title).toBe('Market context')
    expect(result[0].moduleCount).toBe(6)
    expect(result[0].visualFormat).toBe('diagram-comparison')
    expect(invoke).toHaveBeenCalledTimes(2)
    const retryMessages = invoke.mock.calls[1][0] as Array<{ content: string }>
    expect(retryMessages[1].content).toContain('Planning retry requirement:')
    expect(retryMessages[1].content).toContain('return exactly 2 items')
    expect(retryMessages[1].content).toContain('visualFormat, audienceMove')
    expect(emit).toHaveBeenCalled()
  })

  it('retries a short response instead of creating an empty placeholder slide', async () => {
    invoke
      .mockResolvedValueOnce({
        content: JSON.stringify([
          {
            title: 'Only planned page',
            keyPoints: ['One point'],
            layoutIntent: 'concept',
            visualFormat: 'narrative',
            audienceMove: 'has a question → understands the answer',
            moduleCount: 1
          }
        ])
      })
      .mockResolvedValueOnce({
        content: JSON.stringify([
          {
            title: 'The problem is measurable',
            keyPoints: ['Baseline', 'Cost'],
            layoutIntent: 'data-focus',
            visualFormat: 'big-number',
            audienceMove: 'senses a problem → sees its scale',
            moduleCount: 2
          },
          {
            title: 'Two actions reverse the trend',
            keyPoints: ['Pilot', 'Measure'],
            layoutIntent: 'process',
            visualFormat: 'diagram-flow',
            audienceMove: 'sees the scale → knows what to do',
            moduleCount: 2
          }
        ])
      })

    const result = await planDeckWithLLM({
      provider: 'openai',
      apiKey: 'test-key',
      model: 'test-model',
      baseUrl: 'https://example.test',
      styleId: null,
      totalPages: 2,
      topic: 'Topic',
      userMessage: 'Create two pages',
      appLocale: 'en'
    })

    expect(result.map((item) => item.title)).toEqual([
      'The problem is measurable',
      'Two actions reverse the trend'
    ])
    expect(invoke).toHaveBeenCalledTimes(2)
  })

  it('synthesizes fallback audienceMove instead of discarding a valid plan when cover omits arrow', async () => {
    invoke.mockResolvedValueOnce({
      content: JSON.stringify([
        {
          title: '2026 AI Agent 年度汇报',
          keyPoints: ['从试点到规模化交付'],
          layoutIntent: 'cover',
          visualFormat: 'cover',
          moduleCount: 2
        },
        {
          title: '核心业务指标全面增长',
          keyPoints: ['营收增长 +34.2%', '降本 2,860 万元'],
          layoutIntent: 'data-focus',
          visualFormat: 'big-number',
          audienceMove: '了解核心业务价值',
          moduleCount: 2
        }
      ])
    })

    const result = await planDeckWithLLM({
      provider: 'zhipu',
      apiKey: 'test-key',
      model: 'glm-5.3-flash',
      baseUrl: 'https://open.bigmodel.cn/api/coding/paas/v4',
      styleId: null,
      totalPages: 2,
      topic: 'AI Agent 年度汇报',
      userMessage: '生成2页汇报',
      appLocale: 'zh'
    })

    expect(invoke).toHaveBeenCalledTimes(1)
    expect(result).toHaveLength(2)
    expect(result[0].audienceMove).toContain('→')
    expect(result[1].audienceMove).toContain('→')
    expect(result[1].contentOutline).toContain('34.2%')
    expect(result[1].contentOutline).toContain('2,860')
  })
})

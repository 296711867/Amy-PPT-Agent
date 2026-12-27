import { beforeEach, describe, expect, it, vi } from 'vitest'
import { PRODUCT_SKILLS_ROUTE } from '../../../src/main/product-skills/contract'

const logMock = vi.hoisted(() => ({
  info: vi.fn(),
}))

vi.mock('@server/logger', () => ({
  default: logMock,
}))

describe('logAgentToolEvents', () => {
  beforeEach(() => {
    logMock.info.mockClear()
  })

  it('logs a dedicated event when read_file opens a product skill file', async () => {
    const { logAgentToolEvents } = await import('../../../src/main/utils/agent-tool-logger')
    const path = `${PRODUCT_SKILLS_ROUTE}system/amy-ppt-data-anim/SKILL.md`

    logAgentToolEvents(
      {
        model: {
          messages: [
            {
              additional_kwargs: {
                tool_calls: [
                  {
                    id: 'call_1',
                    function: {
                      name: 'read_file',
                      arguments: JSON.stringify({ path }),
                    },
                  },
                ],
              },
            },
          ],
        },
      },
      new Set<string>(),
      { tag: 'deepagent', source: 'updates' }
    )

    expect(logMock.info).toHaveBeenCalledWith(
      '[deepagent] product_skill_read_file',
      expect.objectContaining({
        source: 'updates',
        toolName: 'read_file',
        toolCallId: 'call_1',
        skillName: 'amy-ppt-data-anim',
        path,
      })
    )
  })

  it('does not emit product skill read logs for normal project files', async () => {
    const { logAgentToolEvents } = await import('../../../src/main/utils/agent-tool-logger')

    logAgentToolEvents(
      {
        tool_calls: [
          {
            id: 'call_2',
            name: 'read_file',
            args: { path: '/page-1.html' },
          },
        ],
      },
      new Set<string>(),
      { tag: 'deepagent', source: 'messages' }
    )

    expect(
      logMock.info.mock.calls.some(([message]) => message === '[deepagent] product_skill_read_file')
    ).toBe(false)
  })

  it('records serialized length for array tool result content blocks', async () => {
    const { logAgentToolEvents } = await import('../../../src/main/utils/agent-tool-logger')
    const content = [
      { type: 'text', text: 'first result' },
      { type: 'text', text: 'second result' }
    ]

    logAgentToolEvents(
      {
        type: 'tool',
        tool_call_id: 'call-3',
        name: 'read_file',
        content
      },
      new Set<string>(),
      { tag: 'deepagent', source: 'messages' }
    )

    expect(logMock.info).toHaveBeenCalledWith(
      '[deepagent] tool_result',
      expect.objectContaining({
        toolCallId: 'call-3',
        contentLength: JSON.stringify(content).length
      })
    )
  })
})

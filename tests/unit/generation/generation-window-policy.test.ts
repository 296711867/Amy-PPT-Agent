import { describe, expect, it, vi } from 'vitest'
import {
  revealGenerationWindow,
  shouldRevealGenerationWindow
} from '../../../src/main/generation/generation-window-policy'
import type { GenerateChunkEvent } from '../../../src/shared/generation'

const terminalEvent = (
  type: 'run_completed' | 'run_paused' | 'run_error',
  options: {
    cancelled?: boolean
    activityKind?: 'edit' | 'style-switch' | 'single-page-retry' | 'addPage'
  } = {}
): GenerateChunkEvent =>
  ({
    type,
    payload: {
      runId: 'run-1',
      ...(type === 'run_completed'
        ? { totalPages: 3 }
        : type === 'run_paused'
          ? {
              message: 'Generation paused',
              failure: {
                code: 'MODEL_CONNECTION',
                scope: 'system',
                action: 'pause-run',
                retryable: true,
                fingerprint: 'MODEL_CONNECTION:econnreset',
                titleZh: '模型连接中断',
                detailZh: '已暂停',
                technicalDetail: 'ECONNRESET'
              },
              pendingPageCount: 2,
              pendingPageIds: ['page-2', 'page-3'],
              occurrences: 1
            }
          : { message: 'Generation failed', cancelled: options.cancelled }),
      activityKind: options.activityKind
    }
  }) as GenerateChunkEvent

describe('generation window policy', () => {
  it('reveals the app only for terminal deck generation states', () => {
    expect(
      shouldRevealGenerationWindow(terminalEvent('run_completed'), {
        runId: 'run-1',
        mode: 'generate'
      })
    ).toBe(true)
    expect(
      shouldRevealGenerationWindow(terminalEvent('run_error'), {
        runId: 'run-1',
        mode: 'retry'
      })
    ).toBe(true)
    expect(
      shouldRevealGenerationWindow(terminalEvent('run_paused'), {
        runId: 'run-1',
        mode: 'generate'
      })
    ).toBe(true)
    expect(
      shouldRevealGenerationWindow(terminalEvent('run_completed'), {
        runId: 'run-1',
        mode: 'edit'
      })
    ).toBe(false)
    expect(
      shouldRevealGenerationWindow(terminalEvent('run_error', { cancelled: true }), {
        runId: 'run-1',
        mode: 'generate'
      })
    ).toBe(false)
    expect(
      shouldRevealGenerationWindow(terminalEvent('run_completed'), {
        runId: 'newer-run',
        mode: 'generate'
      })
    ).toBe(false)
  })

  it('does not reveal the app for page progress or unrelated activity', () => {
    expect(
      shouldRevealGenerationWindow({
        type: 'page_generated',
        payload: {
          runId: 'run-1',
          pageNumber: 1,
          pageId: 'page-1',
          title: 'Page 1',
          html: '',
          stage: 'rendering',
          label: 'Generated'
        }
      } as GenerateChunkEvent)
    ).toBe(false)
    expect(
      shouldRevealGenerationWindow(
        terminalEvent('run_completed', { activityKind: 'style-switch' })
      )
    ).toBe(false)
  })

  it('treats revealGenerationWindow as a safe no-op in pure Web runtime', () => {
    expect(() => revealGenerationWindow()).not.toThrow()
  })
})

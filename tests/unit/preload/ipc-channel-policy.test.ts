import fs from 'fs'
import path from 'path'
import { describe, expect, it } from 'vitest'
import {
  IPC_EVENT_CHANNELS,
  IPC_INVOKE_CHANNELS,
  isAllowedIpcEventChannel,
  isAllowedIpcInvokeChannel
} from '../../../src/shared/ipc-channels'

const rendererIpcSource = [
  'src/renderer/src/lib/ipc.ts',
  ...fs
    .readdirSync('src/renderer/src/lib/ipc')
    .filter((name) => name.endsWith('.ts'))
    .map((name) => path.join('src/renderer/src/lib/ipc', name))
]
  .map((filePath) => fs.readFileSync(filePath, 'utf-8'))
  .join('\n')

function extractChannels(pattern: RegExp): string[] {
  return Array.from(rendererIpcSource.matchAll(pattern), (match) => match[1]).filter(
    (channel): channel is string => typeof channel === 'string'
  )
}

describe('renderer RPC channel policy (Pure Web)', () => {
  it('covers every literal invoke channel used by the renderer IPC facade', () => {
    const rendererChannels = extractChannels(/invoke\(\s*['"]([^'"]+)['"]/g)
    const allowedChannels = new Set<string>(IPC_INVOKE_CHANNELS)
    const missing = rendererChannels.filter((ch) => !allowedChannels.has(ch))
    expect(missing).toEqual([])
  })

  it('covers every event channel used by the renderer IPC facade', () => {
    const rendererChannels = extractChannels(/const channel = ['"]([^'"]+)['"]/g)
    const allowedChannels = new Set<string>(IPC_EVENT_CHANNELS)
    const missing = rendererChannels.filter((ch) => !allowedChannels.has(ch))
    expect(missing).toEqual([])
  })

  it('rejects channels outside the invoke and event policies', () => {
    expect(isAllowedIpcInvokeChannel('session:list')).toBe(true)
    expect(isAllowedIpcInvokeChannel('styles:recommend')).toBe(true)
    expect(isAllowedIpcEventChannel('generate:chunk')).toBe(true)
    expect(isAllowedIpcInvokeChannel('ipcMain:internal')).toBe(false)
    expect(isAllowedIpcEventChannel('ipcMain:internal')).toBe(false)
  })
})

import fs from 'node:fs'
import path from 'node:path'
import { buildPreviewUrlForFile, registerAllowedWorkspaceRoot } from '@server/files/mounts'
import { rpcBus as ipcMain } from '@server/rpc-bus'
import type { IpcContext } from '../ipc/context'
import { ensureSessionRuntimeCompatible } from '../session/runtime-assets'

export function registerFileHandlers(ctx: IpcContext): void {
  const { parsePathPayload, normalizeSessionId, assertPathInAllowedRoots } = ctx

  ipcMain.handle('file:open', async (_event, payload, legacySessionId?: string) => {
    const parsed = parsePathPayload(payload, 'path')
    const sessionId = parsed.sessionId ?? normalizeSessionId(legacySessionId)
    const safePath = await assertPathInAllowedRoots({
      filePath: parsed.filePath,
      mode: 'read',
      sessionId
    })
    return fs.promises.readFile(safePath, 'utf-8')
  })

  ipcMain.handle('file:reveal', async (_event, payload, legacySessionId?: string) => {
    const parsed = parsePathPayload(payload, 'path')
    const sessionId = parsed.sessionId ?? normalizeSessionId(legacySessionId)
    const safePath = await assertPathInAllowedRoots({
      filePath: parsed.filePath,
      mode: 'read',
      sessionId
    })
    return { success: true, path: safePath }
  })

  ipcMain.handle(
    'file:openInBrowser',
    async (_event, payloadOrPath, legacyHash?: string, legacySessionId?: string) => {
      const parsed = parsePathPayload(payloadOrPath, 'path')
      const sessionId = parsed.sessionId ?? normalizeSessionId(legacySessionId)
      const hashRaw = typeof legacyHash === 'string' ? legacyHash : parsed.hash
      const safePath = await assertPathInAllowedRoots({
        filePath: parsed.filePath,
        mode: 'read',
        sessionId,
        htmlOnly: true
      })

      const projectDir = path.dirname(safePath)
      registerAllowedWorkspaceRoot(projectDir)
      try {
        await ensureSessionRuntimeCompatible(ctx, projectDir)
      } catch {
        // ignore
      }

      const built = buildPreviewUrlForFile(safePath, { bridge: false })
      const hashValue =
        typeof hashRaw === 'string' && hashRaw.trim().length > 0
          ? hashRaw.startsWith('#')
            ? hashRaw
            : `#${hashRaw}`
          : ''
      return { success: true, url: `${built.url}${hashValue}` }
    }
  )

  ipcMain.handle('file:save', async (_event, payload) => {
    if (!payload || typeof payload !== 'object') {
      throw new Error('file:save 参数无效')
    }
    const record = payload as { path?: unknown; content?: unknown; sessionId?: unknown }
    const filePath = typeof record.path === 'string' ? record.path : ''
    const content = typeof record.content === 'string' ? record.content : ''
    const sessionId = normalizeSessionId(record.sessionId)
    const safePath = await assertPathInAllowedRoots({
      filePath,
      mode: 'write',
      sessionId
    })
    await fs.promises.writeFile(safePath, content, 'utf-8')
    return { success: true }
  })
}

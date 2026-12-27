import fs from 'node:fs'
import path from 'node:path'
import { buildPreviewUrlForFile, registerAllowedWorkspaceRoot } from '@server/files/mounts'
import { rpcBus as ipcMain } from '@server/rpc-bus'
import type { IpcContext } from '../ipc/context'
import { ensureIndexPresentBackgroundStyle } from './index-transition'
import { ensureSessionRuntimeCompatible } from './runtime-assets'

const parseStartIndex = (value: unknown): number => {
  const raw = typeof value === 'number' ? value : Number(value)
  return Number.isFinite(raw) && raw >= 0 ? Math.floor(raw) : 0
}

export function registerPresentationHandlers(ctx: IpcContext): void {
  ipcMain.handle('presentation:open', async (_event, payload: unknown) => {
    if (!payload || typeof payload !== 'object') return { success: false }
    const record = payload as { sessionId?: unknown; startIndex?: unknown }
    const sessionId = typeof record.sessionId === 'string' ? record.sessionId : ''
    const startIndex = parseStartIndex(record.startIndex)
    if (!sessionId) return { success: false }

    const { pages, projectDir } = await ctx.resolveSessionPageFiles(sessionId)
    await ensureSessionRuntimeCompatible(ctx, projectDir)
    registerAllowedWorkspaceRoot(projectDir)

    const indexPath = path.join(projectDir, 'index.html')
    await fs.promises.access(indexPath, fs.constants.R_OK)
    const indexHtml = await fs.promises.readFile(indexPath, 'utf-8')
    const patchedIndexHtml = ensureIndexPresentBackgroundStyle(indexHtml)
    if (patchedIndexHtml !== indexHtml) {
      await fs.promises.writeFile(indexPath, patchedIndexHtml, 'utf-8')
    }

    const startPage = pages[Math.min(startIndex, pages.length - 1)] ?? pages[0]
    const built = buildPreviewUrlForFile(indexPath, { bridge: false })
    const url = new URL(built.url)
    url.searchParams.set('present', '1')
    if (startPage?.pageId) {
      url.hash = encodeURIComponent(startPage.pageId)
    }

    return { success: true, url: url.toString() }
  })
}

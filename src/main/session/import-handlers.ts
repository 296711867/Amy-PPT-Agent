import log from '@server/logger'
import { rpcBus as ipcMain } from '@server/rpc-bus'
import type { IpcContext } from '../ipc/context'
import { importSessionFile } from '../session-import/session-importer'

export function registerSessionImportHandlers(ctx: IpcContext): void {
  ipcMain.handle('session:importFile', async (_event, payload?: { filePath?: string }) => {
    const filePath = typeof payload?.filePath === 'string' ? payload.filePath.trim() : ''
    if (!filePath) {
      return { success: false, cancelled: true }
    }
    try {
      log.info('[session:importFile] importing uploaded file', { filePath })
      return await importSessionFile(ctx, filePath)
    } catch (error) {
      log.error('[session:importFile] failed', {
        filePath,
        message: error instanceof Error ? error.message : String(error)
      })
      throw error
    }
  })
}

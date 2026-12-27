import { rpcBus as ipcMain } from '@server/rpc-bus'
import log from '@server/logger'
import type { IpcContext } from '../../ipc/context'
import { resolveGlobalModelTimeouts, resolveModelConfigForTask } from '../../config/model-config-utils'
import {
  getStylePackageDirectory,
  saveGeneratedStylePreview
} from '../catalog'
import { generateStylePreviewHtml } from './generator'
import {
  enqueueHtmlThumbnail,
  waitForHtmlThumbnailTask
} from '../../io/thumbnails/html-thumbnail-service'

export function registerStylePreviewHandlers(ctx: IpcContext): void {
  ipcMain.handle('styles:generatePreview', async (_event, payload) => {
    const styleId = typeof payload?.styleId === 'string' ? payload.styleId.trim() : ''
    if (!styleId) throw new Error('styleId 为空')

    log.info('[styles:generatePreview] requested', { styleId })
    const activeModel = await resolveModelConfigForTask(ctx, {
      modelConfigId: payload?.modelConfigId,
      purpose: 'styles:generatePreview'
    })
    const modelTimeouts = await resolveGlobalModelTimeouts(ctx)
    const previewHtml = await generateStylePreviewHtml({
      styleId,
      stylePackageDir: getStylePackageDirectory(styleId),
      provider: activeModel.provider,
      apiKey: activeModel.apiKey,
      model: activeModel.model,
      baseUrl: activeModel.baseUrl,
      maxTokens: activeModel.maxTokens,
      modelRuntime: ctx.modelRuntime,
      modelTimeoutMs: modelTimeouts.document
    })
    const result = await saveGeneratedStylePreview(styleId, previewHtml)
    const thumbnailTask = await enqueueHtmlThumbnail(
      { resourceType: 'style', resourceId: styleId, sourcePath: result.previewPath },
      { force: true }
    )
    const completedThumbnail =
      thumbnailTask.status === 'completed'
        ? thumbnailTask
        : await waitForHtmlThumbnailTask('style', styleId)

    return { success: true, ...result, thumbnailPath: completedThumbnail.thumbnailPath }
  })
}

import { rpcBus } from '@server/rpc-bus'
import { onHtmlThumbnailTaskChanged } from './html-thumbnail-service'
import type { IpcContext } from '../../ipc/context'

export function registerThumbnailHandlers(_ctx: IpcContext): void {
  onHtmlThumbnailTaskChanged((task) => {
    rpcBus.broadcast('thumbnails:changed', task)
  })
}

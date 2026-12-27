import fs from 'node:fs'
import path from 'node:path'
import { getResourcesRoot, getWebUploadsRoot } from '@server/env'
import { rpcBus as ipcMain } from '@server/rpc-bus'
import type { IpcContext } from '../ipc/context'
import { getUserFontsRoot } from '../presentation/fonts/font-registry'
import {
  allowLocalAssetRoot,
  getDynamicAllowedLocalAssetRoots,
  normalizeExistingPath
} from './local-asset-roots'

export { allowLocalAssetRoot } from './local-asset-roots'

const isPathInside = (candidate: string, root: string): boolean => {
  const relative = path.relative(root, candidate)
  return relative === '' || (!!relative && !relative.startsWith('..') && !path.isAbsolute(relative))
}

const getStaticAllowedRoots = (): string[] => [
  getResourcesRoot(),
  getUserFontsRoot(),
  getWebUploadsRoot()
]

export const resolveAllowedLocalAssetPath = async (filePath: string): Promise<string | null> => {
  const normalizedFile = normalizeExistingPath(filePath)
  if (!normalizedFile) return null
  const roots = [...getStaticAllowedRoots(), ...getDynamicAllowedLocalAssetRoots()]
    .map(normalizeExistingPath)
    .filter((root) => root.length > 0)
  return roots.some((root) => isPathInside(normalizedFile, root)) ? normalizedFile : null
}

export function registerAssetHandlers(ctx: IpcContext): void {
  const { uploadMediaAssets, resolveSessionProjectDir } = ctx

  ipcMain.handle('assets:upload', async (_event, payload: unknown) => {
    const record =
      payload && typeof payload === 'object' ? (payload as Record<string, unknown>) : {}
    const sessionId = typeof record.sessionId === 'string' ? record.sessionId.trim() : ''
    const files = Array.isArray(record.files)
      ? (record.files as Array<Record<string, unknown>>)
      : []
    return { assets: await uploadMediaAssets(sessionId, files) }
  })

  ipcMain.handle('assets:chooseAndUpload', async (_event, payload: unknown) => {
    const record =
      payload && typeof payload === 'object' ? (payload as Record<string, unknown>) : {}
    const sessionId = typeof record.sessionId === 'string' ? record.sessionId.trim() : ''
    if (!sessionId) throw new Error('sessionId 不能为空')
    const files = Array.isArray(record.files)
      ? (record.files as Array<{ path?: string; name?: string }>)
      : []
    if (files.length === 0) {
      return { assets: [], cancelled: true }
    }
    const assets = await uploadMediaAssets(sessionId, files)
    return { assets, cancelled: false }
  })

  ipcMain.handle('assets:list', async (_event, payload: unknown) => {
    const record =
      payload && typeof payload === 'object' ? (payload as Record<string, unknown>) : {}
    const sessionId = typeof record.sessionId === 'string' ? record.sessionId.trim() : ''
    const assetType =
      record.assetType === 'video' ? 'video' : record.assetType === 'image' ? 'image' : 'image'
    if (!sessionId) throw new Error('sessionId 不能为空')

    const dirName = assetType === 'video' ? 'videos' : 'images'
    const projectDir = await resolveSessionProjectDir(sessionId)
    const targetDir = path.join(projectDir, dirName)
    allowLocalAssetRoot(targetDir)
    if (!fs.existsSync(targetDir)) return { assets: [] }

    const files = await fs.promises.readdir(targetDir)
    const assets = files
      .filter((f) => !f.startsWith('.'))
      .map((f) => ({
        fileName: f,
        relativePath: `./${dirName}/${f}`,
        absolutePath: path.join(targetDir, f)
      }))
    return { assets }
  })
}

import { mkdir } from 'node:fs/promises'
import path from 'node:path'
import { getResourcesRoot, getUserDataRoot, isDevMode } from '@server/env'
import { registerAllowedWorkspaceRoot } from '@server/files/mounts'
import { allowLocalAssetRoot } from '../io/local-asset-roots'

export function resolveBundledStylesSourcePath(): string {
  return path.join(getResourcesRoot(), 'styles')
}

export function resolveInstalledStylesPath(): string {
  return path.join(getUserDataRoot(), isDevMode() ? 'styles-dev' : 'styles')
}

export async function ensureInstalledStylesPath(installedRootPath: string): Promise<void> {
  await mkdir(path.join(installedRootPath, 'system'), { recursive: true })
  await mkdir(path.join(installedRootPath, 'user'), { recursive: true })
  allowLocalAssetRoot(installedRootPath)
  registerAllowedWorkspaceRoot(installedRootPath)
}

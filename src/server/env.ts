import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

let cachedProjectRoot: string | null = null
let cachedAppVersion: string | null = null

const findUpProjectRoot = (startDir: string): string => {
  let current = path.resolve(startDir)
  for (let i = 0; i < 8; i += 1) {
    if (
      fs.existsSync(path.join(current, 'package.json')) &&
      fs.existsSync(path.join(current, 'resources'))
    ) {
      return current
    }
    const parent = path.dirname(current)
    if (parent === current) break
    current = parent
  }
  return process.cwd()
}

export function getProjectRoot(): string {
  if (cachedProjectRoot) return cachedProjectRoot
  const moduleDir = path.dirname(fileURLToPath(import.meta.url))
  cachedProjectRoot = findUpProjectRoot(moduleDir)
  return cachedProjectRoot
}

export function getResourcesRoot(): string {
  return path.join(getProjectRoot(), 'resources')
}

export function getWebDistRoot(): string {
  return path.join(getProjectRoot(), 'dist', 'web')
}

export function getServerDistRoot(): string {
  return path.join(getProjectRoot(), 'dist', 'server')
}

export function isDevMode(): boolean {
  if (process.env.AMY_PPT_DEV === '1' || process.env.NODE_ENV === 'development') {
    return true
  }
  if (process.env.AMY_PPT_PROD === '1' || process.env.NODE_ENV === 'production') {
    return false
  }
  return !fs.existsSync(path.join(getWebDistRoot(), 'index.html'))
}

export function getAppVersion(): string {
  if (cachedAppVersion) return cachedAppVersion
  try {
    const pkgPath = path.join(getProjectRoot(), 'package.json')
    const raw = fs.readFileSync(pkgPath, 'utf-8')
    const parsed = JSON.parse(raw) as { version?: string }
    cachedAppVersion = parsed.version || '2.0.0'
  } catch {
    cachedAppVersion = '2.0.0'
  }
  return cachedAppVersion
}

export function getUserDataRoot(): string {
  const override = process.env.AMY_PPT_DATA_DIR?.trim()
  if (override) {
    return path.resolve(override)
  }
  if (process.platform === 'win32') {
    const appData = process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming')
    return path.join(appData, 'amy-ppt')
  }
  if (process.platform === 'darwin') {
    return path.join(os.homedir(), 'Library', 'Application Support', 'amy-ppt')
  }
  const xdgConfig = process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config')
  return path.join(xdgConfig, 'amy-ppt')
}

export function getDocumentsRoot(): string {
  return path.join(os.homedir(), 'Documents')
}

export function getWebUploadsRoot(): string {
  const dir = path.join(getUserDataRoot(), 'web-uploads')
  fs.mkdirSync(dir, { recursive: true })
  return dir
}

export function getWebExportsRoot(): string {
  const dir = path.join(getUserDataRoot(), 'web-exports')
  fs.mkdirSync(dir, { recursive: true })
  return dir
}

export function getBindHost(): string {
  return process.env.AMY_PPT_HOST?.trim() || '127.0.0.1'
}

export function getApiPort(): number {
  const raw = Number(process.env.AMY_PPT_PORT || process.env.PORT || 3210)
  return Number.isFinite(raw) && raw > 0 ? raw : 3210
}

export function getPreviewPort(): number {
  const raw = Number(process.env.AMY_PPT_PREVIEW_PORT || getApiPort() + 1)
  return Number.isFinite(raw) && raw > 0 ? raw : getApiPort() + 1
}

export function getWebDevPort(): number {
  const raw = Number(process.env.AMY_PPT_WEB_PORT || 5178)
  return Number.isFinite(raw) && raw > 0 ? raw : 5178
}

export function getPublicHostForLocalUrl(): string {
  const host = getBindHost()
  return host === '0.0.0.0' || host === '::' ? '127.0.0.1' : host
}

export function getApiOrigin(): string {
  return `http://${getPublicHostForLocalUrl()}:${getApiPort()}`
}

export function getPreviewOrigin(): string {
  return `http://${getPublicHostForLocalUrl()}:${getPreviewPort()}`
}

export function getAllowedParentOrigins(): string[] {
  const origins = new Set<string>([
    `http://127.0.0.1:${getApiPort()}`,
    `http://localhost:${getApiPort()}`,
    `http://127.0.0.1:${getWebDevPort()}`,
    `http://localhost:${getWebDevPort()}`
  ])
  const extra = process.env.AMY_PPT_WEB_ORIGIN?.trim()
  if (extra) {
    for (const part of extra.split(',')) {
      const normalized = part.trim().replace(/\/+$/, '')
      if (normalized) origins.add(normalized)
    }
  }
  return Array.from(origins)
}

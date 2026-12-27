import fs from 'fs'
import { describe, expect, it } from 'vitest'

describe('pure web app structure', () => {
  it('removes all Electron desktop shell files and uses pure Node/Web server modules', () => {
    for (const removed of [
      'electron.vite.config.ts',
      'electron-builder.yml',
      'src/preload/index.ts',
      'src/main/app/window.ts',
      'src/main/app/menu.ts',
      'src/main/app/tray.ts',
      'src/main/app/renderer-recovery.ts',
      'src/main/app/smoke-monitor.ts',
      'src/main/app/web-security.ts'
    ]) {
      expect(fs.existsSync(removed), `${removed} should be removed`).toBe(false)
    }

    for (const required of [
      'vite.config.ts',
      'scripts/build-server.mjs',
      'src/server/env.ts',
      'src/server/http-server.ts',
      'src/server/rpc-bus.ts',
      'src/server/preview-bridge.ts',
      'src/server/renderer/chromium.ts',
      'src/server/security/credentials.ts',
      'src/server/files/mounts.ts',
      'src/main/app/application.ts',
      'src/main/app/lifecycle.ts'
    ]) {
      expect(fs.existsSync(required), `${required} should exist`).toBe(true)
    }
  })

  it('keeps package.json 100% free of Electron dependencies', () => {
    const pkg = JSON.parse(fs.readFileSync('package.json', 'utf8')) as {
      dependencies?: Record<string, string>
      devDependencies?: Record<string, string>
    }
    const allDeps = [
      ...Object.keys(pkg.dependencies || {}),
      ...Object.keys(pkg.devDependencies || {})
    ]
    const electronDeps = allDeps.filter((dep) => /electron/i.test(dep))
    expect(electronDeps).toEqual([])
  })
})

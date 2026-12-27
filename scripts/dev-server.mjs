import { spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import esbuild from 'esbuild'
import { createPreviewBridgeBuildOptions, createServerBuildOptions } from './build-server.mjs'

const rootDir = fileURLToPath(new URL('..', import.meta.url))
const distDir = path.join(rootDir, 'dist', 'server')
const serverEntry = path.join(distDir, 'index.mjs')

let child = null
let restarting = false

const stopChild = () =>
  new Promise((resolve) => {
    if (!child || child.exitCode !== null) {
      child = null
      resolve()
      return
    }
    const current = child
    child = null
    current.once('exit', () => resolve())
    current.kill('SIGTERM')
    setTimeout(() => {
      if (current.exitCode === null) {
        try {
          current.kill('SIGKILL')
        } catch {
          // ignore
        }
      }
      resolve()
    }, 2000).unref()
  })

const restartServer = async () => {
  if (restarting) return
  restarting = true
  try {
    await stopChild()
    child = spawn(process.execPath, [serverEntry], {
      cwd: rootDir,
      stdio: 'inherit',
      env: {
        ...process.env,
        NODE_ENV: 'development',
        AMY_PPT_DEV: '1'
      }
    })
  } finally {
    restarting = false
  }
}

await fs.promises.mkdir(distDir, { recursive: true })

const serverWatchPlugin = {
  name: 'restart-server-on-rebuild',
  setup(build) {
    build.onEnd((result) => {
      if (result.errors.length === 0) {
        void restartServer()
      }
    })
  }
}

const serverOpts = createServerBuildOptions()
const bridgeOpts = createPreviewBridgeBuildOptions()

const [serverCtx, bridgeCtx] = await Promise.all([
  esbuild.context({
    ...serverOpts,
    plugins: [...(serverOpts.plugins || []), serverWatchPlugin]
  }),
  esbuild.context(bridgeOpts)
])

await Promise.all([bridgeCtx.watch(), serverCtx.watch()])

const shutdown = async () => {
  await Promise.all([serverCtx.dispose(), bridgeCtx.dispose(), stopChild()])
  process.exit(0)
}

process.on('SIGINT', () => void shutdown())
process.on('SIGTERM', () => void shutdown())

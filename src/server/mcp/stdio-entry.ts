#!/usr/bin/env node
import fs from 'node:fs'
import path from 'node:path'
import { spawn, type ChildProcess } from 'node:child_process'
import { getApiOrigin, getProjectRoot, getServerDistRoot } from '../env'
import log from '../logger'
import { closeChromiumRenderer } from '../renderer/chromium'
import { createAmyMcpServer, type AmyRpcClient } from './amy-mcp-server'
import { attachStdioTransport } from './protocol'

/**
 * Standalone Stdio MCP Server for Amy-PPT Web 2.0.
 *
 * CRITICAL MCP STDIO DISCIPLINE:
 *   stdout is EXCLUSIVELY reserved for JSON-RPC 2.0 frames.
 *   Redirect console.log/info/debug to stderr and clamp internal logger to warn
 *   so no dependency can ever corrupt the JSON-RPC frame stream.
 */
console.log = console.error.bind(console)
console.info = console.error.bind(console)
console.debug = console.error.bind(console)
log.transports.console.level = 'warn'

const logStderr = (...args: unknown[]): void => {
  process.stderr.write(`[amy-ppt-mcp] ${args.map((a) => (typeof a === 'string' ? a : JSON.stringify(a))).join(' ')}\n`)
}

const normalizeTargetBaseUrl = (input: string): string => {
  const trimmed = input.trim().replace(/\/+$/, '')
  try {
    const parsed = new URL(trimmed)
    const isLocalHost =
      parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost' || parsed.hostname === '::1'
    if (isLocalHost && !parsed.port) {
      const envPort = (process.env.AMY_PPT_PORT || '').trim()
      parsed.port = /^\d{1,5}$/.test(envPort) ? envPort : '3210'
      return parsed.toString().replace(/\/+$/, '')
    }
    return parsed.toString().replace(/\/+$/, '')
  } catch {
    return trimmed
  }
}

const rawBaseUrl = normalizeTargetBaseUrl(process.env.AMY_PPT_URL || getApiOrigin())
const autoStartEnabled = process.env.AMY_PPT_MCP_AUTO_START !== '0'

let spawnedServer: ChildProcess | null = null
let serverReadyPromise: Promise<void> | null = null

async function isServerHealthy(baseUrl: string): Promise<boolean> {
  try {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 1200)
    try {
      const res = await fetch(`${baseUrl}/api/health`, { signal: controller.signal })
      return res.ok
    } finally {
      clearTimeout(timer)
    }
  } catch {
    return false
  }
}

async function ensureBackendRunning(): Promise<void> {
  if (await isServerHealthy(rawBaseUrl)) return
  if (!autoStartEnabled) {
    throw new Error(
      `Amy-PPT server is not reachable at ${rawBaseUrl} (and AMY_PPT_MCP_AUTO_START=0). Start it with \`pnpm start\` first.`
    )
  }

  if (serverReadyPromise) return serverReadyPromise

  serverReadyPromise = (async () => {
    const parsed = new URL(rawBaseUrl)
    const isLocalHost =
      parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost' || parsed.hostname === '::1'
    if (!isLocalHost) {
      throw new Error(`Cannot auto-start remote Amy-PPT server at ${rawBaseUrl}.`)
    }

    const serverEntry = path.join(getServerDistRoot(), 'index.mjs')
    if (!fs.existsSync(serverEntry)) {
      throw new Error(
        `Built server entry not found at ${serverEntry}. Run \`pnpm run build\` inside ${getProjectRoot()} first.`
      )
    }

    const apiPort = parsed.port || '3210'
    const previewPort = String(Number(apiPort) + 1)
    logStderr(`Backend not detected at ${rawBaseUrl}; auto-starting ${serverEntry}...`)

    const child = spawn(process.execPath, [serverEntry], {
      cwd: getProjectRoot(),
      env: {
        ...process.env,
        NODE_ENV: 'production',
        AMY_PPT_HOST: parsed.hostname,
        AMY_PPT_PORT: apiPort,
        AMY_PPT_PREVIEW_PORT: process.env.AMY_PPT_PREVIEW_PORT || previewPort
      },
      stdio: ['ignore', 'pipe', 'pipe']
    })
    spawnedServer = child

    child.stdout?.on('data', (chunk) => {
      process.stderr.write(`[amy-ppt-server] ${chunk.toString()}`)
    })
    child.stderr?.on('data', (chunk) => {
      process.stderr.write(`[amy-ppt-server] ${chunk.toString()}`)
    })
    let spawnError: Error | null = null
    child.on('error', (err) => {
      spawnError = err
      if (spawnedServer === child) {
        spawnedServer = null
        serverReadyPromise = null
      }
      logStderr(`Failed to spawn Amy-PPT server: ${err.message}`)
    })
    child.on('exit', (code) => {
      if (spawnedServer === child) {
        spawnedServer = null
        serverReadyPromise = null
      }
      logStderr(`Auto-started Amy-PPT server exited with code ${code ?? 'null'}`)
    })

    const deadline = Date.now() + 20_000
    while (Date.now() < deadline) {
      if (spawnError) throw spawnError
      if (await isServerHealthy(rawBaseUrl)) {
        logStderr(`Auto-started Amy-PPT server is ready at ${rawBaseUrl}`)
        return
      }
      await new Promise((r) => setTimeout(r, 250))
    }
    throw new Error(`Timed out waiting for auto-started Amy-PPT server at ${rawBaseUrl}`)
  })()

  try {
    await serverReadyPromise
  } catch (err) {
    serverReadyPromise = null
    throw err
  }
}

const httpRpcClient: AmyRpcClient = {
  getWebBaseUrl: () => rawBaseUrl,
  invoke: async <T = unknown>(channel: string, ...args: unknown[]): Promise<T> => {
    await ensureBackendRunning()
    const res = await fetch(`${rawBaseUrl}/api/rpc/${encodeURIComponent(channel)}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ args })
    })
    if (!res.ok) {
      throw new Error(`HTTP ${res.status} calling Amy-PPT RPC "${channel}"`)
    }
    const payload = (await res.json()) as { ok?: boolean; result?: T; error?: string }
    if (!payload.ok) {
      throw new Error(payload.error || `RPC "${channel}" returned ok=false`)
    }
    return payload.result as T
  }
}

let shuttingDown = false
const shutdown = async (): Promise<void> => {
  if (shuttingDown) return
  shuttingDown = true
  if (spawnedServer) {
    try {
      spawnedServer.kill('SIGTERM')
    } catch {
      // ignore
    }
    spawnedServer = null
  }
  await closeChromiumRenderer().catch(() => {})
}

const mcpServer = createAmyMcpServer(httpRpcClient)

attachStdioTransport(mcpServer, process.stdin, process.stdout, () => {
  void shutdown().finally(() => process.exit(0))
})

process.on('SIGINT', () => {
  void shutdown().finally(() => process.exit(0))
})
process.on('SIGTERM', () => {
  void shutdown().finally(() => process.exit(0))
})

logStderr(`Amy-PPT MCP stdio server ready (target=${rawBaseUrl}, autoStart=${autoStartEnabled})`)

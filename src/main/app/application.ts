import fs from 'node:fs'
import path from 'node:path'
import {
  getAppVersion,
  getProjectRoot,
  getUserDataRoot,
  isDevMode
} from '@server/env'
import { registerAllowedWorkspaceRoot } from '@server/files/mounts'
import { startWebServers, type RunningWebServers } from '@server/http-server'
import log from '@server/logger'
import { closeChromiumRenderer } from '@server/renderer/chromium'
import type { AgentManager } from '../agent-runtime/agent'
import { PPTDatabase } from '../db/database'
import { resolveAllowedLocalAssetPath } from '../io/assets-handlers'
import { configureHtmlThumbnailService } from '../io/thumbnails/html-thumbnail-service'
import {
  initializeSkills,
  resolveBuiltinSkillsSourcePath,
  resolveInstalledSkillsPath,
  setSkillsRuntime
} from '../product-skills'
import {
  initializeStyles,
  resolveBundledStylesSourcePath,
  resolveInstalledStylesPath,
  setStylesRuntime,
  warmStyleThumbnails
} from '../styles'
import { backfillUserStylePackagesFromDatabase, setStyleDb } from '../styles/catalog'
import { applyProxy } from '../utils/proxy'
import { resolveBrandDatabasePath } from './database-path'
import { configureLogging } from './lifecycle'

/** Owns the pure-Web Node server composition & graceful lifecycle. */
export class MainApplication {
  private db: PPTDatabase | null = null
  private agentManager: AgentManager | null = null
  private servers: RunningWebServers | null = null
  private isShuttingDown = false
  private deferredTasks: Promise<unknown>[] = []
  private thumbnailWarmupTimer: NodeJS.Timeout | null = null

  async start(): Promise<void> {
    configureLogging()

    const database = resolveBrandDatabasePath({
      isDev: isDevMode(),
      cwd: getProjectRoot(),
      userDataPath: getUserDataRoot()
    })
    this.db = new PPTDatabase(database.path)
    await this.db.init()
    configureHtmlThumbnailService(this.db)
    await this.db.failInterruptedThumbnailTasks()
    setStyleDb(this.db)
    log.info('[app] database initialized', {
      env: isDevMode() ? 'dev' : 'prod',
      version: getAppVersion(),
      dbPath: database.path,
      migratedFrom: database.migratedFrom || null
    })

    const [savedSettings, projectRoots] = await Promise.all([
      this.db.getAllSettings().catch(() => ({}) as Record<string, unknown>),
      this.db.listDistinctProjectRoots().catch(() => [] as string[])
    ])

    // Register configured storage path (or create a safe default web workspace if unset)
    const configuredStorage =
      typeof savedSettings.storage_path === 'string' && savedSettings.storage_path.trim()
        ? savedSettings.storage_path.trim()
        : null
    if (configuredStorage) {
      registerAllowedWorkspaceRoot(configuredStorage)
    } else {
      const defaultWorkspace = path.join(getUserDataRoot(), 'projects')
      fs.mkdirSync(defaultWorkspace, { recursive: true })
      await this.db.setSetting('storage_path', defaultWorkspace).catch(() => {})
      registerAllowedWorkspaceRoot(defaultWorkspace)
    }

    // Register all existing project roots in one query so historical session previews work immediately
    for (const rootPath of projectRoots) {
      registerAllowedWorkspaceRoot(rootPath)
    }

    try {
      if (typeof savedSettings.proxy_url === 'string' && savedSettings.proxy_url.trim()) {
        applyProxy(savedSettings.proxy_url.trim())
      }
    } catch (proxyError) {
      log.warn('[app] failed to apply saved proxy', {
        message: proxyError instanceof Error ? proxyError.message : String(proxyError)
      })
    }

    const installedStylesPath = resolveInstalledStylesPath()
    const stylesReadyPromise = initializeStyles({
      bundledSourcePath: resolveBundledStylesSourcePath(),
      installedRootPath: installedStylesPath,
      logger: log
    })
      .then(async (result) => {
        if (this.isShuttingDown) return result
        await this.db?.syncInstalledStylesToDatabase(installedStylesPath)
        if (this.isShuttingDown) return result
        const userPackageBackfill = await backfillUserStylePackagesFromDatabase(installedStylesPath)
        if (this.isShuttingDown) return result
        const backfill = await this.db?.backfillSessionStyleSnapshots()
        log.info('[styles] initialized', {
          installedStylesPath,
          bundledCount: result.bundledCount,
          copiedCount: result.copiedCount,
          failedCount: result.failedCount,
          userPackageBackfill,
          snapshotBackfill: backfill
        })
        return result
      })
      .catch((error) => {
        log.warn('[styles] initialize failed', {
          message: error instanceof Error ? error.message : String(error)
        })
        return null
      })
    setStylesRuntime({ installedStylesPath, ready: stylesReadyPromise })

    const installedSkillsPath = resolveInstalledSkillsPath()
    const skillsReadyPromise = initializeSkills({
      builtinSourcePath: resolveBuiltinSkillsSourcePath(),
      installedRootPath: installedSkillsPath,
      logger: log
    })
      .then((result) => {
        log.info('[skills] initialized', {
          installedSkillsPath,
          builtinCount: result.builtinCount,
          copiedCount: result.copiedCount,
          skippedCount: result.skippedCount,
          failedCount: result.failedCount
        })
        return result
      })
      .catch((error) => {
        log.warn('[skills] initialize failed', {
          message: error instanceof Error ? error.message : String(error)
        })
        return null
      })
    setSkillsRuntime({ installedSkillsPath, ready: skillsReadyPromise })

    // Lazily load heavy AI/LangChain/DeepAgents IPC graph AFTER :3210/:3211 bind so the server
    // serves health/HTML/CSS/JS in sub-second time while heavy AI SDKs warm up in parallel.
    const dbRef = this.db
    let ipcReadyPromise: Promise<void> | null = null
    const ensureIpcReady = (): Promise<void> => {
      if (!ipcReadyPromise) {
        ipcReadyPromise = Promise.all([
          import('../agent-runtime/agent'),
          import('../ipc')
        ])
          .then(([{ AgentManager: AgentManagerCtor }, { setupIPC }]) => {
            if (this.isShuttingDown) return
            this.agentManager = new AgentManagerCtor()
            setupIPC(dbRef, this.agentManager)
          })
          .catch((error) => {
            log.error('[app] lazy IPC initialization failed', {
              message: error instanceof Error ? error.message : String(error)
            })
            throw error
          })
        ipcReadyPromise.catch(() => {})
        this.deferredTasks.push(ipcReadyPromise)
      }
      return ipcReadyPromise
    }

    this.deferredTasks = [stylesReadyPromise, skillsReadyPromise]

    this.servers = await startWebServers({
      resolveAllowedLocalAssetPath,
      ensureIpcReady
    })

    // Warm IPC chunk shortly after HTTP/preview servers are live (while browser parses frontend)
    const ipcWarmupTimer = setTimeout(() => {
      if (!this.isShuttingDown) {
        void ensureIpcReady().catch(() => {})
      }
    }, 150)
    ipcWarmupTimer.unref()

    // Warm style thumbnails lazily in the background after HTTP/preview servers and styles are ready
    this.thumbnailWarmupTimer = setTimeout(() => {
      this.thumbnailWarmupTimer = null
      if (this.isShuttingDown) return
      const warmup = Promise.all([stylesReadyPromise, ensureIpcReady()])
        .then(() => {
          if (this.isShuttingDown || !this.db) return []
          return this.db.listStyleRowsSync().length > 0
            ? this.db.listStyleRowsSync()
            : this.db.listStyleRows()
        })
        .then((styles) => {
          if (this.isShuttingDown || !styles || styles.length === 0) return
          return warmStyleThumbnails(installedStylesPath, styles)
        })
        .catch((error) => {
          log.warn('[styles] thumbnail warmup failed', {
            message: error instanceof Error ? error.message : String(error)
          })
        })
      this.deferredTasks.push(warmup)
    }, 2000)
    this.thumbnailWarmupTimer.unref()

    console.log(`\n  Amy-PPT Web Studio v${getAppVersion()}`)
    console.log(`  App / API : ${this.servers.apiUrl}`)
    console.log(`  Preview   : ${this.servers.previewUrl}\n`)
  }

  async shutdown(): Promise<void> {
    if (this.isShuttingDown) return
    this.isShuttingDown = true
    log.info('[app] shutting down Amy-PPT Web server')
    if (this.thumbnailWarmupTimer) {
      clearTimeout(this.thumbnailWarmupTimer)
      this.thumbnailWarmupTimer = null
    }
    if (this.servers) {
      await this.servers.close().catch(() => {})
      this.servers = null
    }
    // Wait briefly for in-flight deferred startup tasks so db.close() never races background writes
    if (this.deferredTasks.length > 0) {
      await Promise.race([
        Promise.allSettled(this.deferredTasks),
        new Promise((resolve) => setTimeout(resolve, 2500))
      ])
      this.deferredTasks = []
    }
    await closeChromiumRenderer().catch(() => {})
    if (this.db) {
      await this.db.close().catch((error) => {
        log.warn('[app] failed to close database on shutdown', {
          message: error instanceof Error ? error.message : String(error)
        })
      })
      this.db = null
    }
  }
}

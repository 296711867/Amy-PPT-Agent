import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import dayjs from 'dayjs'
import { getAppVersion, getProjectRoot, getUserDataRoot, isDevMode } from '@server/env'
import log from '@server/logger'
import { canUseConsoleTransport, installLoggingStreamGuards } from './logging-stream-guard'
import { pruneDevLogs, resolveDevLogPath } from './dev-log-rotation'

export function configureLogging(): void {
  const loggingStreams = [process.stdout, process.stderr]
  if (!canUseConsoleTransport(loggingStreams)) {
    log.transports.console.level = false
  }
  installLoggingStreamGuards(loggingStreams, () => {
    log.transports.console.level = false
  })

  log.transports.file.level = 'info'
  log.transports.file.maxSize = 20 * 1024 * 1024
  log.transports.file.format = '[{y}-{m}-{d} {h}:{i}:{s}.{ms}] [{level}] {text}'

  if (isDevMode()) {
    const logDir = join(getProjectRoot(), 'logs')
    mkdirSync(logDir, { recursive: true })
    log.transports.file.resolvePathFn = () => resolveDevLogPath(logDir)
    pruneDevLogs(logDir)
  } else {
    log.transports.file.resolvePathFn = () => {
      const now = dayjs()
      const yearMonth = now.format('YYYY-MM')
      const yearMonthDay = now.format('YYYY-MM-DD')
      return join(
        getUserDataRoot(),
        'amy-ppt-logs',
        yearMonth,
        `${yearMonthDay}-v${getAppVersion()}.log`
      )
    }
  }

  log.initialize()
  log.info('[app] logger initialized', {
    env: isDevMode() ? 'dev' : 'prod',
    version: getAppVersion(),
    file: log.transports.file.getFile().path
  })
}

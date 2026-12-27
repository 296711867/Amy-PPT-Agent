import fs from 'node:fs'
import path from 'node:path'
import util from 'node:util'
import { getProjectRoot, getUserDataRoot, isDevMode } from './env'

type LogLevel = 'error' | 'warn' | 'info' | 'verbose' | 'debug' | 'silly'

const LEVEL_PRIORITY: Record<LogLevel, number> = {
  error: 0,
  warn: 1,
  info: 2,
  verbose: 3,
  debug: 4,
  silly: 5
}

const pad2 = (value: number): string => String(value).padStart(2, '0')
const pad3 = (value: number): string => String(value).padStart(3, '0')

const formatDateKey = (now: Date): string =>
  `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`

const formatTimestamp = (now: Date): string =>
  `${formatDateKey(now)} ${pad2(now.getHours())}:${pad2(now.getMinutes())}:${pad2(now.getSeconds())}.${pad3(now.getMilliseconds())}`

const formatArgs = (args: unknown[]): string =>
  args
    .map((item) => {
      if (typeof item === 'string') return item
      if (item instanceof Error) return item.stack || item.message
      return util.inspect(item, { depth: 4, colors: false, breakLength: 140 })
    })
    .join(' ')

const getDefaultLogDir = (): string => {
  if (isDevMode()) {
    return path.join(getProjectRoot(), 'logs')
  }
  return path.join(getUserDataRoot(), 'amy-ppt-logs')
}

let customResolvePathFn: (() => string) | null = null
let fileLevel: LogLevel | false = 'info'
let consoleLevel: LogLevel | false = isDevMode() ? 'info' : 'warn'
let activeLogFilePath: string | null = null

const resolveCurrentLogFile = (now: Date): string => {
  if (customResolvePathFn) {
    activeLogFilePath = customResolvePathFn()
    return activeLogFilePath
  }
  const logDir = getDefaultLogDir()
  activeLogFilePath = path.join(logDir, `${formatDateKey(now)}.log`)
  return activeLogFilePath
}

const shouldEmit = (configured: LogLevel | false, level: LogLevel): boolean => {
  if (configured === false) return false
  return LEVEL_PRIORITY[level] <= LEVEL_PRIORITY[configured]
}

const writeLine = (level: LogLevel, args: unknown[]): void => {
  const now = new Date()
  const text = formatArgs(args)
  const line = `[${formatTimestamp(now)}] [${level}] ${text}`

  if (shouldEmit(fileLevel, level)) {
    try {
      const target = resolveCurrentLogFile(now)
      fs.mkdirSync(path.dirname(target), { recursive: true })
      fs.appendFileSync(target, `${line}\n`, 'utf-8')
    } catch {
      // Never crash application logic on log file write failures.
    }
  }

  if (shouldEmit(consoleLevel, level)) {
    try {
      if (level === 'error') {
        console.error(line)
      } else if (level === 'warn') {
        console.warn(line)
      } else {
        console.log(line)
      }
    } catch {
      // Guard broken stdout/stderr pipes cleanly.
    }
  }
}

const logger = {
  initialize: (): void => {},
  error: (...args: unknown[]): void => writeLine('error', args),
  warn: (...args: unknown[]): void => writeLine('warn', args),
  info: (...args: unknown[]): void => writeLine('info', args),
  verbose: (...args: unknown[]): void => writeLine('verbose', args),
  debug: (...args: unknown[]): void => writeLine('debug', args),
  silly: (...args: unknown[]): void => writeLine('silly', args),
  log: (...args: unknown[]): void => writeLine('info', args),
  transports: {
    file: {
      get level(): LogLevel | false {
        return fileLevel
      },
      set level(value: LogLevel | false) {
        fileLevel = value
      },
      get resolvePathFn(): (() => string) | null {
        return customResolvePathFn
      },
      set resolvePathFn(fn: (() => string) | null) {
        customResolvePathFn = fn
      },
      format: '[{y}-{m}-{d} {h}:{i}:{s}.{ms}] [{level}] {text}',
      maxSize: 10 * 1024 * 1024,
      getFile: (): { path: string } => ({
        path: activeLogFilePath || resolveCurrentLogFile(new Date())
      })
    },
    console: {
      get level(): LogLevel | false {
        return consoleLevel
      },
      set level(value: LogLevel | false) {
        consoleLevel = value
      },
      format: '[{y}-{m}-{d} {h}:{i}:{s}.{ms}] [{level}] {text}'
    }
  }
}

export default logger
export { logger }

import log from '@server/logger'
import { MainApplication } from './app/application'

const app = new MainApplication()

const handleSignal = (signal: NodeJS.Signals): void => {
  log.info('[app] received signal', { signal })
  void app.shutdown().finally(() => {
    process.exit(0)
  })
}

process.on('SIGINT', () => handleSignal('SIGINT'))
process.on('SIGTERM', () => handleSignal('SIGTERM'))

app.start().catch((error) => {
  log.error('[app] fatal startup error', {
    message: error instanceof Error ? error.message : String(error),
    stack: error instanceof Error ? error.stack : undefined
  })
  console.error('[Amy-PPT] Fatal startup error:', error)
  process.exit(1)
})

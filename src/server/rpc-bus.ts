import { isAllowedIpcInvokeChannel } from '@shared/ipc-channels'

export interface RpcEventSender {
  send: (channel: string, ...args: unknown[]) => void
  isDestroyed?: () => boolean
}

export interface RpcInvokeEvent {
  sender: RpcEventSender
}

export type RpcHandler = (event: RpcInvokeEvent, ...args: any[]) => unknown | Promise<unknown>

export interface ServerPushEvent {
  sequence: number
  timestamp: string
  channel: string
  payload: unknown
}

type EventSubscriber = (event: ServerPushEvent) => void

const EVENT_HISTORY_LIMIT = 200

class WebRpcBus {
  private readonly handlers = new Map<string, RpcHandler>()
  private readonly listeners = new Map<string, Set<RpcHandler>>()
  private readonly subscribers = new Set<EventSubscriber>()
  private readonly history: ServerPushEvent[] = []
  private sequence = 0

  handle(channel: string, handler: RpcHandler): void {
    this.handlers.set(channel, handler)
  }

  removeHandler(channel: string): void {
    this.handlers.delete(channel)
  }

  on(channel: string, listener: RpcHandler): void {
    let bucket = this.listeners.get(channel)
    if (!bucket) {
      bucket = new Set()
      this.listeners.set(channel, bucket)
    }
    bucket.add(listener)
  }

  removeListener(channel: string, listener: RpcHandler): void {
    this.listeners.get(channel)?.delete(listener)
  }

  hasHandler(channel: string): boolean {
    return this.handlers.has(channel)
  }

  getRegisteredChannels(): string[] {
    return Array.from(this.handlers.keys()).sort()
  }

  broadcast(channel: string, payload: unknown): ServerPushEvent {
    this.sequence += 1
    const event: ServerPushEvent = {
      sequence: this.sequence,
      timestamp: new Date().toISOString(),
      channel,
      payload
    }
    this.history.push(event)
    if (this.history.length > EVENT_HISTORY_LIMIT) {
      this.history.shift()
    }
    for (const subscriber of Array.from(this.subscribers)) {
      try {
        subscriber(event)
      } catch {
        // Ignore individual broken SSE clients; close handler cleans them up.
      }
    }
    return event
  }

  subscribeEvents(subscriber: EventSubscriber, afterSequence?: number): () => void {
    if (typeof afterSequence === 'number' && Number.isFinite(afterSequence) && afterSequence >= 0) {
      for (const item of this.history) {
        if (item.sequence > afterSequence) {
          try {
            subscriber(item)
          } catch {
            // Ignore replay error on disconnected subscriber.
          }
        }
      }
    }
    this.subscribers.add(subscriber)
    return () => {
      this.subscribers.delete(subscriber)
    }
  }

  getCurrentSequence(): number {
    return this.sequence
  }

  createInvokeEvent(): RpcInvokeEvent {
    return {
      sender: {
        isDestroyed: () => false,
        send: (channel: string, ...args: unknown[]) => {
          this.broadcast(channel, args.length <= 1 ? args[0] : args)
        }
      }
    }
  }

  async invoke(channel: string, args: unknown[] = []): Promise<unknown> {
    if (!isAllowedIpcInvokeChannel(channel)) {
      throw new Error(`RPC channel is not allowed: ${channel}`)
    }
    const handler = this.handlers.get(channel)
    if (!handler) {
      throw new Error(`No handler registered for RPC channel: ${channel}`)
    }
    const event = this.createInvokeEvent()
    return await handler(event, ...args)
  }

  emitClientMessage(channel: string, args: unknown[] = []): void {
    const bucket = this.listeners.get(channel)
    if (!bucket || bucket.size === 0) return
    const event = this.createInvokeEvent()
    for (const listener of Array.from(bucket)) {
      void Promise.resolve(listener(event, ...args)).catch(() => {})
    }
  }
}

export const rpcBus = new WebRpcBus()
export { WebRpcBus }

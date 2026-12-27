/** Pure-Web RPC & SSE transport layer replacing Electron ipcRenderer. */

export interface IpcRendererLike {
  invoke: (channel: string, ...args: unknown[]) => Promise<unknown>
  send: (channel: string, ...args: unknown[]) => void
  on: (channel: string, listener: (_event: unknown, ...args: unknown[]) => void) => () => void
  removeListener: (
    channel: string,
    listener: (_event: unknown, ...args: unknown[]) => void
  ) => void
}

type ChannelListener = (_event: unknown, ...args: unknown[]) => void

const listenersByChannel = new Map<string, Set<ChannelListener>>()
const inflightReadRpc = new Map<string, Promise<unknown>>()
const DEDUPABLE_READ_CHANNELS = new Set([
  'settings:get',
  'styles:list',
  'styles:get',
  'session:list',
  'templates:list',
  'fonts:list',
  'export:capabilities',
  'system:getCapabilities'
])
let eventSource: EventSource | null = null
let lastEventSequence = 0
let reconnectTimer: number | null = null
let reconnectAttempt = 0
const SSE_RECONNECT_BASE_MS = 1500
const SSE_RECONNECT_MAX_MS = 30_000

const dispatchServerEvent = (channel: string, payload: unknown): void => {
  const bucket = listenersByChannel.get(channel)
  if (!bucket || bucket.size === 0) return
  for (const listener of Array.from(bucket)) {
    try {
      listener({}, payload)
    } catch (error) {
      console.error('[web-sse] listener error on channel', channel, error)
    }
  }
}

const ensureEventStreamConnected = (): void => {
  if (typeof window === 'undefined' || typeof EventSource === 'undefined') return
  if (eventSource && eventSource.readyState !== EventSource.CLOSED) return

  const url =
    lastEventSequence > 0 ? `/api/events?afterSeq=${lastEventSequence}` : '/api/events'
  const source = new EventSource(url)
  eventSource = source

  source.onopen = () => {
    reconnectAttempt = 0
  }

  source.onmessage = (event) => {
    try {
      const parsed = JSON.parse(event.data) as {
        sequence?: number
        channel?: string
        payload?: unknown
      }
      if (typeof parsed.sequence === 'number' && parsed.sequence > lastEventSequence) {
        lastEventSequence = parsed.sequence
      }
      if (typeof parsed.channel === 'string') {
        dispatchServerEvent(parsed.channel, parsed.payload)
      }
    } catch {
      // Ignore malformed keepalive frames
    }
  }

  source.onerror = () => {
    if (eventSource === source) {
      source.close()
      eventSource = null
    }
    if (reconnectTimer === null) {
      const backoff = Math.min(
        SSE_RECONNECT_MAX_MS,
        SSE_RECONNECT_BASE_MS * Math.pow(2, Math.min(reconnectAttempt, 5))
      )
      const jitter = Math.round(Math.random() * 400)
      reconnectAttempt += 1
      reconnectTimer = window.setTimeout(() => {
        reconnectTimer = null
        if (listenersByChannel.size > 0) {
          ensureEventStreamConnected()
        }
      }, backoff + jitter)
    }
  }
}

async function executeWebRpc<T = unknown>(channel: string, args: unknown[]): Promise<T> {
  const response = await fetch(`/api/rpc/${encodeURIComponent(channel)}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({ args })
  })
  if (!response.ok) {
    let detail = ''
    try {
      const errBody = (await response.json()) as { error?: string }
      if (errBody?.error) detail = `: ${errBody.error}`
    } catch {
      // ignore non-json error body
    }
    throw new Error(`RPC request failed (${response.status}) for ${channel}${detail}`)
  }
  const data = (await response.json()) as { ok: boolean; result?: T; error?: string }
  if (!data.ok) {
    throw new Error(data.error || `RPC error on ${channel}`)
  }
  return data.result as T
}

export async function invokeWebRpc<T = unknown>(channel: string, ...args: unknown[]): Promise<T> {
  if (!DEDUPABLE_READ_CHANNELS.has(channel)) {
    return executeWebRpc<T>(channel, args)
  }
  let key: string
  try {
    key = `${channel}::${JSON.stringify(args)}`
  } catch {
    return executeWebRpc<T>(channel, args)
  }
  const existing = inflightReadRpc.get(key)
  if (existing) {
    return existing as Promise<T>
  }
  const promise = executeWebRpc<T>(channel, args).finally(() => {
    if (inflightReadRpc.get(key) === promise) {
      inflightReadRpc.delete(key)
    }
  })
  inflightReadRpc.set(key, promise)
  return promise
}

const webIpcTransport: IpcRendererLike = {
  invoke: (channel, ...args) => invokeWebRpc(channel, ...args),
  send: (channel, ...args) => {
    void invokeWebRpc(channel, ...args).catch(() => {})
  },
  on: (channel, listener) => {
    let bucket = listenersByChannel.get(channel)
    if (!bucket) {
      bucket = new Set()
      listenersByChannel.set(channel, bucket)
    }
    bucket.add(listener)
    ensureEventStreamConnected()
    return () => {
      bucket?.delete(listener)
      if (bucket && bucket.size === 0) {
        listenersByChannel.delete(channel)
      }
    }
  },
  removeListener: (channel, listener) => {
    const bucket = listenersByChannel.get(channel)
    if (!bucket) return
    bucket.delete(listener)
    if (bucket.size === 0) {
      listenersByChannel.delete(channel)
    }
  }
}

export function getIpc(): IpcRendererLike {
  return webIpcTransport
}

export interface UploadedWebFile {
  assetId: string
  path: string
  name: string
  size: number
}

/** Upload a browser File object to the local Node server and get its managed server file path. */
export async function uploadBrowserFile(file: File): Promise<UploadedWebFile> {
  const response = await fetch(`/api/upload?name=${encodeURIComponent(file.name)}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/octet-stream',
      'X-File-Name': encodeURIComponent(file.name)
    },
    body: file
  })
  const data = (await response.json()) as {
    ok?: boolean
    error?: string
    assetId?: string
    path?: string
    name?: string
    size?: number
  }
  if (!response.ok || !data.ok || !data.path) {
    throw new Error(data.error || `文件上传失败: ${file.name}`)
  }
  return {
    assetId: data.assetId || '',
    path: data.path,
    name: data.name || file.name,
    size: data.size ?? file.size
  }
}

export async function uploadBrowserFiles(files: File[]): Promise<UploadedWebFile[]> {
  if (files.length <= 1) {
    return files.length === 1 ? [await uploadBrowserFile(files[0])] : []
  }
  const CONCURRENCY = 3
  const results = new Array<UploadedWebFile>(files.length)
  let nextIndex = 0
  const worker = async (): Promise<void> => {
    while (nextIndex < files.length) {
      const current = nextIndex
      nextIndex += 1
      results[current] = await uploadBrowserFile(files[current])
    }
  }
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, files.length) }, () => worker()))
  return results
}

/** Prompt the browser native file picker (<input type="file">) and resolve selected File(s). */
export function pickBrowserFiles(options?: {
  accept?: string
  multiple?: boolean
}): Promise<File[]> {
  return new Promise((resolve) => {
    const input = document.createElement('input')
    input.type = 'file'
    if (options?.accept) input.accept = options.accept
    if (options?.multiple) input.multiple = true
    input.style.position = 'fixed'
    input.style.left = '-9999px'
    input.style.opacity = '0'
    document.body.appendChild(input)

    let settled = false
    const finish = (files: File[]): void => {
      if (settled) return
      settled = true
      window.removeEventListener('focus', handleWindowFocus)
      input.remove()
      resolve(files)
    }

    const handleWindowFocus = (): void => {
      window.setTimeout(() => {
        if (!settled && (!input.files || input.files.length === 0)) {
          finish([])
        }
      }, 300)
    }

    input.addEventListener('change', () => {
      finish(Array.from(input.files || []))
    })
    input.addEventListener('cancel', () => finish([]))
    window.addEventListener('focus', handleWindowFocus)
    input.click()
  })
}

/** Trigger an immediate browser file download for an exported asset URL. */
export function triggerBrowserDownload(downloadUrl?: string | null, fileName?: string): void {
  if (!downloadUrl || typeof document === 'undefined') return
  const link = document.createElement('a')
  link.href = downloadUrl
  if (fileName) link.download = fileName
  link.rel = 'noopener'
  link.style.display = 'none'
  document.body.appendChild(link)
  link.click()
  window.setTimeout(() => link.remove(), 1000)
}

/** Open a preview or presentation URL in a new browser tab. */
export function openPreviewUrl(url?: string | null): void {
  if (!url || typeof window === 'undefined') return
  window.open(url, '_blank', 'noopener,noreferrer')
}

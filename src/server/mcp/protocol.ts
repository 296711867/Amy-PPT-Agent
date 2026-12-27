import { Buffer } from 'node:buffer'

export const SUPPORTED_MCP_PROTOCOL_VERSIONS = ['2025-03-26', '2024-11-05'] as const
export const DEFAULT_MCP_PROTOCOL_VERSION = '2025-03-26'

export interface JsonRpcRequest {
  jsonrpc: '2.0'
  id?: string | number | null
  method: string
  params?: Record<string, unknown>
}

export interface JsonRpcSuccess {
  jsonrpc: '2.0'
  id: string | number | null
  result: unknown
}

export interface JsonRpcError {
  jsonrpc: '2.0'
  id: string | number | null
  error: {
    code: number
    message: string
    data?: unknown
  }
}

export type JsonRpcResponse = JsonRpcSuccess | JsonRpcError

export interface McpTextContent {
  type: 'text'
  text: string
}

export interface McpImageContent {
  type: 'image'
  data: string
  mimeType: string
}

export type McpContentBlock = McpTextContent | McpImageContent

export interface McpToolCallResult {
  content: McpContentBlock[]
  isError?: boolean
}

export interface McpToolDefinition {
  name: string
  description: string
  inputSchema: Record<string, unknown>
  handler: (args: Record<string, unknown>) => Promise<McpToolCallResult> | McpToolCallResult
}

export interface McpResourceDefinition {
  uri: string
  name: string
  description: string
  mimeType: string
  reader: () => Promise<string> | string
}

export interface McpPromptArgument {
  name: string
  description: string
  required?: boolean
}

export interface McpPromptDefinition {
  name: string
  description: string
  arguments?: McpPromptArgument[]
  render: (args: Record<string, string>) => {
    description: string
    messages: Array<{
      role: 'user' | 'assistant'
      content: { type: 'text'; text: string }
    }>
  }
}

export interface McpServerConfig {
  name: string
  version: string
  instructions?: string
}

export class McpServerCore {
  private readonly tools = new Map<string, McpToolDefinition>()
  private readonly resources = new Map<string, McpResourceDefinition>()
  private readonly prompts = new Map<string, McpPromptDefinition>()

  constructor(private readonly config: McpServerConfig) {}

  registerTool(def: McpToolDefinition): void {
    this.tools.set(def.name, def)
  }

  registerResource(def: McpResourceDefinition): void {
    this.resources.set(def.uri, def)
  }

  registerPrompt(def: McpPromptDefinition): void {
    this.prompts.set(def.name, def)
  }

  getMetadata(): {
    name: string
    version: string
    protocolVersion: string
    tools: string[]
    resources: string[]
    prompts: string[]
  } {
    return {
      name: this.config.name,
      version: this.config.version,
      protocolVersion: DEFAULT_MCP_PROTOCOL_VERSION,
      tools: Array.from(this.tools.keys()),
      resources: Array.from(this.resources.keys()),
      prompts: Array.from(this.prompts.keys())
    }
  }

  async handleMessage(raw: unknown): Promise<JsonRpcResponse | null> {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      return this.makeError(null, -32600, 'Invalid Request: expected JSON-RPC object')
    }
    const req = raw as Partial<JsonRpcRequest>
    const hasId = Object.prototype.hasOwnProperty.call(req, 'id') && req.id !== undefined
    const id = hasId ? (req.id as string | number | null) : null

    if (req.jsonrpc !== '2.0' || typeof req.method !== 'string' || !req.method.trim()) {
      return hasId ? this.makeError(id, -32600, 'Invalid Request: missing jsonrpc "2.0" or method') : null
    }

    const method = req.method.trim()
    const params =
      req.params && typeof req.params === 'object' && !Array.isArray(req.params)
        ? (req.params as Record<string, unknown>)
        : {}

    // Notifications (no id): silently acknowledge without sending a response frame
    if (!hasId) {
      return null
    }

    try {
      switch (method) {
        case 'initialize': {
          const requestedVersion =
            typeof params.protocolVersion === 'string' ? params.protocolVersion.trim() : ''
          const protocolVersion = (SUPPORTED_MCP_PROTOCOL_VERSIONS as readonly string[]).includes(
            requestedVersion
          )
            ? requestedVersion
            : DEFAULT_MCP_PROTOCOL_VERSION
          return this.makeSuccess(id, {
            protocolVersion,
            serverInfo: {
              name: this.config.name,
              version: this.config.version
            },
            capabilities: {
              tools: { listChanged: false },
              resources: { subscribe: false, listChanged: false },
              prompts: { listChanged: false }
            },
            ...(this.config.instructions ? { instructions: this.config.instructions } : {})
          })
        }

        case 'ping':
          return this.makeSuccess(id, {})

        case 'tools/list':
          return this.makeSuccess(id, {
            tools: Array.from(this.tools.values()).map((t) => ({
              name: t.name,
              description: t.description,
              inputSchema: t.inputSchema
            }))
          })

        case 'tools/call': {
          const toolName = typeof params.name === 'string' ? params.name.trim() : ''
          const tool = this.tools.get(toolName)
          if (!tool) {
            return this.makeError(
              id,
              -32602,
              `Unknown tool "${toolName}". Available tools: ${Array.from(this.tools.keys()).join(', ')}`
            )
          }
          const args =
            params.arguments &&
            typeof params.arguments === 'object' &&
            !Array.isArray(params.arguments)
              ? (params.arguments as Record<string, unknown>)
              : {}
          try {
            const result = await tool.handler(args)
            return this.makeSuccess(id, result)
          } catch (error) {
            const message = error instanceof Error ? error.message : String(error)
            return this.makeSuccess(id, {
              isError: true,
              content: [{ type: 'text', text: `Tool "${toolName}" failed: ${message}` }]
            })
          }
        }

        case 'resources/list':
          return this.makeSuccess(id, {
            resources: Array.from(this.resources.values()).map((r) => ({
              uri: r.uri,
              name: r.name,
              description: r.description,
              mimeType: r.mimeType
            }))
          })

        case 'resources/read': {
          const uri = typeof params.uri === 'string' ? params.uri.trim() : ''
          const resource = this.resources.get(uri)
          if (!resource) {
            return this.makeError(
              id,
              -32602,
              `Unknown resource URI "${uri}". Available URIs: ${Array.from(this.resources.keys()).join(', ')}`
            )
          }
          const text = await resource.reader()
          return this.makeSuccess(id, {
            contents: [
              {
                uri: resource.uri,
                mimeType: resource.mimeType,
                text
              }
            ]
          })
        }

        case 'prompts/list':
          return this.makeSuccess(id, {
            prompts: Array.from(this.prompts.values()).map((p) => ({
              name: p.name,
              description: p.description,
              arguments: p.arguments || []
            }))
          })

        case 'prompts/get': {
          const name = typeof params.name === 'string' ? params.name.trim() : ''
          const prompt = this.prompts.get(name)
          if (!prompt) {
            return this.makeError(
              id,
              -32602,
              `Unknown prompt "${name}". Available prompts: ${Array.from(this.prompts.keys()).join(', ')}`
            )
          }
          const rawArgs =
            params.arguments &&
            typeof params.arguments === 'object' &&
            !Array.isArray(params.arguments)
              ? (params.arguments as Record<string, unknown>)
              : {}
          const strArgs: Record<string, string> = {}
          for (const [k, v] of Object.entries(rawArgs)) {
            if (v !== undefined && v !== null) strArgs[k] = String(v)
          }
          return this.makeSuccess(id, prompt.render(strArgs))
        }

        default:
          return this.makeError(id, -32601, `Method not found: ${method}`)
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      return this.makeError(id, -32603, `Internal error: ${message}`)
    }
  }

  private makeSuccess(id: string | number | null, result: unknown): JsonRpcSuccess {
    return { jsonrpc: '2.0', id, result }
  }

  private makeError(
    id: string | number | null,
    code: number,
    message: string,
    data?: unknown
  ): JsonRpcError {
    return {
      jsonrpc: '2.0',
      id,
      error: data !== undefined ? { code, message, data } : { code, message }
    }
  }
}

export type StdioFramingMode = 'ndjson' | 'content-length'

/**
 * Dual-framing stdio transport supporting both NDJSON (MCP 2025 standard) and
 * Content-Length header framing (legacy LSP/MCP clients), auto-detecting per stream.
 * Never writes anything except valid JSON-RPC frames to `output`.
 */
export function attachStdioTransport(
  server: McpServerCore,
  input: NodeJS.ReadableStream = process.stdin,
  output: NodeJS.WritableStream = process.stdout,
  onClose?: () => void
): { close: () => void } {
  let buffer = Buffer.alloc(0)
  let detectedMode: StdioFramingMode = 'ndjson'
  let closed = false
  const inFlight = new Set<Promise<void>>()

  const writeFrame = (payloadObj: JsonRpcResponse | JsonRpcResponse[]): void => {
    if (closed) return
    const payload = JSON.stringify(payloadObj)
    if (detectedMode === 'content-length') {
      const byteLength = Buffer.byteLength(payload, 'utf8')
      output.write(`Content-Length: ${byteLength}\r\n\r\n${payload}`)
    } else {
      output.write(`${payload}\n`)
    }
  }

  const dispatchPayload = (jsonText: string): void => {
    let parsed: unknown
    try {
      parsed = JSON.parse(jsonText)
    } catch {
      writeFrame({
        jsonrpc: '2.0',
        id: null,
        error: { code: -32700, message: 'Parse error: invalid JSON' }
      })
      return
    }
    const job = (async () => {
      if (Array.isArray(parsed)) {
        if (parsed.length === 0) {
          writeFrame({
            jsonrpc: '2.0',
            id: null,
            error: { code: -32600, message: 'Invalid Request: empty batch' }
          })
          return
        }
        const responses = (
          await Promise.all(parsed.map((item) => server.handleMessage(item)))
        ).filter((item): item is JsonRpcResponse => item !== null)
        if (responses.length > 0) writeFrame(responses)
        return
      }
      const resp = await server.handleMessage(parsed)
      if (resp) writeFrame(resp)
    })()
    inFlight.add(job)
    void job.finally(() => inFlight.delete(job))
  }

  const drainBuffer = (): void => {
    while (buffer.length > 0) {
      let start = 0
      while (
        start < buffer.length &&
        (buffer[start] === 0x20 || buffer[start] === 0x09 || buffer[start] === 0x0d || buffer[start] === 0x0a)
      ) {
        start++
      }
      if (start > 0) {
        buffer = buffer.subarray(start)
      }
      if (buffer.length === 0) break

      // Detect LSP-style HTTP header framing (Content-Length or Content-Type first!)
      const firstByte = buffer[0]
      if (firstByte !== 0x7b /* '{' */ && firstByte !== 0x5b /* '[' */) {
        const preview = buffer.subarray(0, Math.min(256, buffer.length)).toString('ascii')
        if (/^(?:content-length|content-type)\s*:/i.test(preview)) {
          detectedMode = 'content-length'
          const crlfIdx = buffer.indexOf('\r\n\r\n')
          const lfIdx = buffer.indexOf('\n\n')
          const headerEnd =
            crlfIdx >= 0 && (lfIdx < 0 || crlfIdx < lfIdx) ? crlfIdx : lfIdx
          const sepLen = headerEnd === crlfIdx && crlfIdx >= 0 ? 4 : 2
          if (headerEnd < 0) break // wait for full header block

          const headerText = buffer.subarray(0, headerEnd).toString('ascii')
          const match = /(?:^|\r?\n)content-length\s*:\s*(\d+)/i.exec(headerText)
          if (!match) {
            buffer = buffer.subarray(headerEnd + sepLen)
            writeFrame({
              jsonrpc: '2.0',
              id: null,
              error: { code: -32700, message: 'Parse error: missing Content-Length header' }
            })
            continue
          }
          const contentLength = Number.parseInt(match[1], 10)
          const bodyStart = headerEnd + sepLen
          if (buffer.length < bodyStart + contentLength) break // wait for complete body

          const bodyText = buffer.subarray(bodyStart, bodyStart + contentLength).toString('utf8')
          buffer = buffer.subarray(bodyStart + contentLength)
          dispatchPayload(bodyText)
          continue
        }
      }

      // NDJSON line-delimited framing
      detectedMode = 'ndjson'
      const nlIdx = buffer.indexOf(0x0a)
      if (nlIdx < 0) break // wait for newline
      const lineText = buffer.subarray(0, nlIdx).toString('utf8').trim()
      buffer = buffer.subarray(nlIdx + 1)
      if (lineText) {
        dispatchPayload(lineText)
      }
    }
  }

  const onData = (chunk: Buffer | string): void => {
    const chunkBuf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, 'utf8')
    buffer = Buffer.concat([buffer, chunkBuf])
    drainBuffer()
  }

  let ending = false
  const onEnd = (): void => {
    if (closed || ending) return
    ending = true
    const trailing = buffer.toString('utf8').trim()
    buffer = Buffer.alloc(0)
    if (trailing && detectedMode === 'ndjson') {
      dispatchPayload(trailing)
    }
    void Promise.allSettled(Array.from(inFlight)).finally(() => {
      if (closed) return
      closed = true
      onClose?.()
    })
  }

  input.on('data', onData)
  input.on('end', onEnd)
  input.on('close', onEnd)

  return {
    close: () => {
      if (closed) return
      closed = true
      input.off('data', onData)
      input.off('end', onEnd)
      input.off('close', onEnd)
    }
  }
}

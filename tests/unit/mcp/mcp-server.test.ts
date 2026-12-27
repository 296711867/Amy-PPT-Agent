import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { PassThrough } from 'node:stream'
import { describe, expect, it, vi } from 'vitest'
import {
  attachStdioTransport,
  DEFAULT_MCP_PROTOCOL_VERSION,
  McpServerCore
} from '../../../src/server/mcp/protocol'
import { unzipSync, zipSync } from 'fflate'
import {
  buildCustomDeckZipBuffer,
  checkCustomSlideQuality,
  detectFontBufferFormat,
  inspectPptxArchive,
  resolveMcpSlideSize,
  safeJsonForScriptTag,
  sanitizeSlideBackgroundColor,
  wrapCustomSlideHtml
} from '../../../src/server/mcp/slide-builder'
import {
  extractDeclaredFontFacesFromCss,
  isBenchmarkRangeIp
} from '../../../src/server/mcp/web-assets'
import { createAmyMcpServer, type AmyRpcClient } from '../../../src/server/mcp/amy-mcp-server'
import {
  assertSafePublicHttpsUrl,
  cropSlideImage,
  detectImageBufferFormat,
  isPrivateOrReservedIp
} from '../../../src/server/mcp/image-tools'

describe('McpServerCore protocol & stdio framing', () => {
  it('handles initialize, ping, tools, resources, prompts, notifications, and error recovery', async () => {
    const server = new McpServerCore({ name: 'test-mcp', version: '1.0.0' })
    server.registerTool({
      name: 'echo',
      description: 'Echo text',
      inputSchema: { type: 'object', properties: { msg: { type: 'string' } } },
      handler: ({ msg }) => ({ content: [{ type: 'text', text: String(msg || '') }] })
    })
    server.registerTool({
      name: 'boom',
      description: 'Throws',
      inputSchema: { type: 'object' },
      handler: () => {
        throw new Error('simulated failure')
      }
    })

    const init = await server.handleMessage({
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: { protocolVersion: '2024-11-05' }
    })
    expect(init && 'result' in init).toBe(true)
    expect((init as { result: { protocolVersion: string } }).result.protocolVersion).toBe('2024-11-05')

    const initDefault = await server.handleMessage({
      jsonrpc: '2.0',
      id: 2,
      method: 'initialize',
      params: { protocolVersion: '1999-01-01' }
    })
    expect((initDefault as { result: { protocolVersion: string } }).result.protocolVersion).toBe(
      DEFAULT_MCP_PROTOCOL_VERSION
    )

    // Notification (no id) returns null
    const notif = await server.handleMessage({
      jsonrpc: '2.0',
      method: 'notifications/initialized'
    })
    expect(notif).toBeNull()

    // Tool error is caught and returned cleanly as isError: true
    const boomRes = await server.handleMessage({
      jsonrpc: '2.0',
      id: 3,
      method: 'tools/call',
      params: { name: 'boom', arguments: {} }
    })
    const boomResult = (boomRes as { result: { isError?: boolean; content: Array<{ text: string }> } }).result
    expect(boomResult.isError).toBe(true)
    expect(boomResult.content[0].text).toContain('simulated failure')

    // Unknown method returns JSON-RPC -32601
    const unknown = await server.handleMessage({ jsonrpc: '2.0', id: 4, method: 'nope/method' })
    expect((unknown as { error: { code: number } }).error.code).toBe(-32601)
  })

  it('supports NDJSON framing over stdio', async () => {
    const server = new McpServerCore({ name: 'ndjson-test', version: '1.0.0' })
    const input = new PassThrough()
    const output = new PassThrough()
    const received: string[] = []
    output.on('data', (chunk) => received.push(chunk.toString('utf8')))

    attachStdioTransport(server, input, output)
    input.write(`${JSON.stringify({ jsonrpc: '2.0', id: 10, method: 'ping' })}\n`)
    await new Promise((r) => setTimeout(r, 20))

    const parsed = JSON.parse(received.join('').trim())
    expect(parsed).toEqual({ jsonrpc: '2.0', id: 10, result: {} })
  })

  it('supports Content-Length framing across split chunks over stdio', async () => {
    const server = new McpServerCore({ name: 'cl-test', version: '1.0.0' })
    const input = new PassThrough()
    const output = new PassThrough()
    const received: string[] = []
    output.on('data', (chunk) => received.push(chunk.toString('utf8')))

    attachStdioTransport(server, input, output)
    const body = JSON.stringify({ jsonrpc: '2.0', id: 11, method: 'ping' })
    const frame = `Content-Length: ${Buffer.byteLength(body, 'utf8')}\r\n\r\n${body}`
    input.write(frame.slice(0, 12))
    input.write(frame.slice(12))
    await new Promise((r) => setTimeout(r, 20))

    const raw = received.join('')
    expect(raw).toMatch(/^Content-Length: \d+\r\n\r\n/)
    const jsonPart = raw.split('\r\n\r\n')[1]
    expect(JSON.parse(jsonPart)).toEqual({ jsonrpc: '2.0', id: 11, result: {} })
  })

  it('supports LSP Content-Type header before Content-Length and rejects empty batch [] with -32600', async () => {
    const server = new McpServerCore({ name: 'lsp-batch-test', version: '1.0.0' })
    const input = new PassThrough()
    const output = new PassThrough()
    const received: string[] = []
    output.on('data', (chunk) => received.push(chunk.toString('utf8')))

    attachStdioTransport(server, input, output)
    const body = JSON.stringify([])
    const frame = `Content-Type: application/vscode-jsonrpc; charset=utf-8\r\nContent-Length: ${Buffer.byteLength(body, 'utf8')}\r\n\r\n${body}`
    input.write(frame)
    await new Promise((r) => setTimeout(r, 20))

    const raw = received.join('')
    expect(raw).toMatch(/^Content-Length: \d+\r\n\r\n/)
    const parsed = JSON.parse(raw.split('\r\n\r\n')[1])
    expect(parsed.error.code).toBe(-32600)
  })
})

describe('Amy-PPT MCP slide builder & unified quality guard', () => {
  it('sanitizes bg CSS injection and escapes </script> in embedded pages-data JSON', () => {
    expect(sanitizeSlideBackgroundColor('#101827')).toBe('#101827')
    expect(sanitizeSlideBackgroundColor('#fff}</style><script>alert(1)</script>')).toBe('#ffffff')
    expect(safeJsonForScriptTag({ title: '</script><script>x</script>' })).not.toContain('</script>')

    const slideSize = resolveMcpSlideSize('wide-16-9')
    const zipBuf = buildCustomDeckZipBuffer({
      title: '测试</script>',
      slideSize,
      resourcesRoot: process.cwd(),
      slides: [
        {
          pageNumber: 1,
          pageId: 'page-1',
          title: '恶意</script><script>alert(1)</script>',
          html: '<div>ok</div>'
        }
      ]
    })
    expect(zipBuf.byteLength).toBeGreaterThan(100)
  })
  it('strips remote script tags while preserving local inline chart scripts', () => {
    const slideSize = resolveMcpSlideSize('wide-16-9')
    const wrapped = wrapCustomSlideHtml({
      pageNumber: 2,
      pageId: 'page-2',
      title: '数据概览',
      slideSize,
      bg: '#f8fafc',
      layoutIntent: 'data-focus',
      html: `
        <base href="https://evil.example.com/" />
        <meta http-equiv="refresh" content="0;url=https://evil.example.com/phish" />
        <style>@import url('https://evil.example.com/a.css'); .hero { background: url("https://evil.example.com/bg.png"); }</style>
        <div class="px-24 py-16">
          <h1 class="text-[44px] font-bold">核心增长数据</h1>
          <canvas id="c1" width="800" height="400"></canvas>
        </div>
        <script src="https://evil.example.com/cdn.js"></script>
        <script>console.log('local chart');</script>
      `
    })

    expect(wrapped).not.toContain('evil.example.com')
    expect(wrapped).not.toContain('<base')
    expect(wrapped).not.toContain('http-equiv="refresh"')
    expect(wrapped).toContain("console.log('local chart')")
    expect(wrapped).toContain('data-ppt-guard-root="1"')
    expect(wrapped).toContain('data-ppt-layout-intent="data-focus"')
  })

  it('rejects anti-habit violations (tiny text / emoji icon backing) and passes clean slides', () => {
    const slideSize = resolveMcpSlideSize('wide-16-9')
    const badHtml = wrapCustomSlideHtml({
      pageNumber: 2,
      pageId: 'page-2',
      title: '违规页',
      slideSize,
      layoutIntent: 'concept',
      html: `
        <div class="px-24 py-16">
          <h1 class="text-[44px] font-bold">标题</h1>
          <div class="w-12 h-12 rounded-full flex items-center justify-center">🚀</div>
          <p class="text-[12px]">底部极小文字</p>
        </div>
      `
    })
    const badCheck = checkCustomSlideQuality({
      pageNumber: 2,
      title: '违规页',
      html: badHtml,
      slideSize,
      layoutIntent: 'concept'
    })
    expect(badCheck.passed).toBe(false)
    expect(badCheck.errors.some((e) => e.code === 'emoji-as-icon')).toBe(true)

    const goodHtml = wrapCustomSlideHtml({
      pageNumber: 2,
      pageId: 'page-2',
      title: '合规页',
      slideSize,
      layoutIntent: 'concept',
      html: `
        <div style="padding:64px 96px;">
          <h1 style="font-size:44px;font-weight:800;margin:0;">核心模块架构</h1>
          <div style="display:flex;gap:32px;margin-top:32px;align-items:center;">
            <svg width="64" height="64" viewBox="0 0 16 16"><rect width="16" height="16" fill="#30642D"/></svg>
            <p style="font-size:20px;line-height:32px;margin:0;">所有正文保持清晰可读字号，不含任何底部小字、装饰眉标或多余副标题，确保在 1600×900 画布与原生导出 PPTX 中稳定呈现。</p>
          </div>
        </div>
      `
    })
    const goodCheck = checkCustomSlideQuality({
      pageNumber: 2,
      title: '合规页',
      html: goodHtml,
      slideSize,
      layoutIntent: 'concept'
    })
    expect(goodCheck.passed).toBe(true)
    expect(goodCheck.errors).toHaveLength(0)
  })
})

describe('createAmyMcpServer tool/resource/prompt registration', () => {
  const createMockClient = (): { client: AmyRpcClient; invokeSpy: ReturnType<typeof vi.fn> } => {
    const invokeSpy = vi.fn(async (channel: string) => {
      if (channel === 'styles:list') {
        return {
          items: [
            { id: 's1', styleKey: 'business-navy-gold', label: '商务深蓝金', category: '商务', description: '高端汇报' },
            { id: 's2', styleKey: 'tech-apple-clean', label: '苹果极简白', category: '科技', description: '极简发布会' }
          ]
        }
      }
      if (channel === 'styles:recommend') {
        return { recommendations: [{ id: 's2', styleKey: 'tech-apple-clean' }] }
      }
      if (channel === 'settings:get') {
        return { layoutRules: undefined }
      }
      if (channel === 'settings:save') {
        return { success: true }
      }
      if (channel === 'session:list') {
        return [{ id: 'sess-1', title: '演示 A', status: 'completed', pageCount: 6 }]
      }
      if (channel === 'session:get') {
        return {
          session: { id: 'sess-1', title: '演示 A', slideSizeId: 'wide-16-9' },
          generatedPages: [{ id: 'p1', pageId: 'page-1', pageNumber: 1, title: '封面', htmlPath: '/tmp/page-1.html' }]
        }
      }
      if (channel === 'settings:listModelConfigs') {
        return [{ id: 'm1', name: 'GLM', model: 'glm-5.3-flash', active: true }]
      }
      if (channel === 'session:create') {
        return { sessionId: 'sess-gen-1' }
      }
      if (channel === 'generate:start') {
        return { started: true }
      }
      if (channel === 'generate:state') {
        return { status: 'running', hasActiveRun: true, progress: 50, completedPageCount: 3, failedPageCount: 0, totalPages: 6 }
      }
      if (channel === 'file:save' || channel === 'session:updatePageTitle' || channel === 'session:updateTitle') {
        return { success: true }
      }
      if (channel === 'export:pptx') {
        return { success: true, path: __filename, pageCount: 1, warnings: [] }
      }
      if (channel === 'session:importFile') {
        return { sessionId: 'sess-custom-1', pageCount: 1, warnings: [] }
      }
      if (channel === 'session:delete') {
        return { success: true }
      }
      if (channel === 'images:searchOpenStock') {
        return {
          candidates: [
            { title: 'Humanoid Robot', imageUrl: 'https://upload.wikimedia.org/sample.jpg', license: 'CC0' }
          ]
        }
      }
      if (channel === 'fonts:listSchemes') {
        return {
          items: [{ id: 'international-tech', name: '国际科技', available: true }]
        }
      }
      if (channel === 'fonts:converterInfo') {
        return { woff2Available: true, unicodeSplitAvailable: true }
      }
      return {}
    })
    return {
      invokeSpy,
      client: {
        invoke: invokeSpy as AmyRpcClient['invoke'],
        getWebBaseUrl: () => 'http://127.0.0.1:3210'
      }
    }
  }

  it('exposes all 18 tools, 8 resources, and 4 prompts cleanly', async () => {
    const { client } = createMockClient()
    const mcp = createAmyMcpServer(client)
    const meta = mcp.getMetadata()

    expect(meta.tools).toHaveLength(18)
    expect(meta.tools).toEqual(
      expect.arrayContaining([
        'amy_list_styles',
        'amy_rules',
        'amy_list_sessions',
        'amy_generate_deck',
        'amy_generation_status',
        'amy_create_custom_deck',
        'amy_update_slide',
        'amy_render_preview',
        'amy_export_deck',
        'amy_delete_session',
        'amy_search_web_images',
        'amy_crop_image',
        'amy_list_font_schemes',
        'amy_list_designer_skills',
        'amy_get_designer_skill',
        'amy_extract_web_assets',
        'amy_register_design_assets',
        'amy_compose_designer_deck'
      ])
    )
    expect(meta.resources).toHaveLength(8)
    expect(meta.resources).toEqual(
      expect.arrayContaining([
        'amy://guide/design-contract',
        'amy://rules/unified',
        'amy://styles/catalog',
        'amy://sessions/list',
        'amy://designers/catalog',
        'amy://designers/workflow',
        'amy://designers/dianshi-qwq/guide',
        'amy://designers/dianshi-qwq/archetypes'
      ])
    )
    expect(meta.prompts).toEqual(
      expect.arrayContaining([
        'design-custom-ppt',
        'visual-audit-deck',
        'multi-agent-ppt-pipeline',
        'amy_designer_workflow'
      ])
    )

    // Read design contract resource
    const contract = await mcp.handleMessage({
      jsonrpc: '2.0',
      id: 1,
      method: 'resources/read',
      params: { uri: 'amy://guide/design-contract' }
    })
    const contractText = (contract as { result: { contents: Array<{ text: string }> } }).result.contents[0].text
    expect(contractText).toContain('1600 × 900')
    expect(contractText).toContain('amy_render_preview')

    // Call amy_list_styles with topic filter
    const stylesResp = await mcp.handleMessage({
      jsonrpc: '2.0',
      id: 2,
      method: 'tools/call',
      params: { name: 'amy_list_styles', arguments: { topic: '科技发布会', category: '科技' } }
    })
    const stylesJson = JSON.parse(
      (stylesResp as { result: { content: Array<{ text: string }> } }).result.content[0].text
    )
    expect(stylesJson.returnedCount).toBe(1)
    expect(stylesJson.styles[0].styleKey).toBe('tech-apple-clean')

    // Call amy_create_custom_deck with violating slide -> must reject with actionable fix!
    const rejectedResp = await mcp.handleMessage({
      jsonrpc: '2.0',
      id: 3,
      method: 'tools/call',
      params: {
        name: 'amy_create_custom_deck',
        arguments: {
          title: '测试拦截',
          slides: [
            {
              title: '违规页',
              layoutIntent: 'concept',
              html: '<div class="px-24 py-12"><h1 class="text-[44px]">标题</h1><div class="w-10 h-10 rounded-full">🔥</div></div>'
            }
          ]
        }
      }
    })
    const rejectedResult = (rejectedResp as { result: { isError?: boolean; content: Array<{ text: string }> } }).result
    expect(rejectedResult.isError).toBe(true)
    expect(rejectedResult.content[0].text).toContain('emoji-as-icon')

    // Happy-path coverage for rules, generate_deck, generation_status, create_custom_deck, update_slide, export ext guard, delete
    const rulesUpdate = await mcp.handleMessage({
      jsonrpc: '2.0',
      id: 4,
      method: 'tools/call',
      params: { name: 'amy_rules', arguments: { action: 'update', patch: { minBodyFontPx: 18 } } }
    })
    expect(JSON.parse((rulesUpdate as { result: { content: Array<{ text: string }> } }).result.content[0].text).updated).toBe(true)

    const genStart = await mcp.handleMessage({
      jsonrpc: '2.0',
      id: 5,
      method: 'tools/call',
      params: { name: 'amy_generate_deck', arguments: { topic: 'AI 年度总结', pageCount: 6, wait: false } }
    })
    expect(JSON.parse((genStart as { result: { content: Array<{ text: string }> } }).result.content[0].text).sessionId).toBe('sess-gen-1')

    const statusResp = await mcp.handleMessage({
      jsonrpc: '2.0',
      id: 6,
      method: 'tools/call',
      params: { name: 'amy_generation_status', arguments: { sessionId: 'sess-1' } }
    })
    expect(JSON.parse((statusResp as { result: { content: Array<{ text: string }> } }).result.content[0].text).progress).toBe(50)

    const customOk = await mcp.handleMessage({
      jsonrpc: '2.0',
      id: 7,
      method: 'tools/call',
      params: {
        name: 'amy_create_custom_deck',
        arguments: {
          title: '合规演示',
          slides: [
            {
              title: '封面',
              layoutIntent: 'cover',
              bg: '#101827',
              html: '<div style="padding:64px 96px;"><h1 style="font-size:64px;color:#fff;">主题封面</h1></div>'
            }
          ]
        }
      }
    })
    expect(JSON.parse((customOk as { result: { content: Array<{ text: string }> } }).result.content[0].text).sessionId).toBe('sess-custom-1')

    const updateOk = await mcp.handleMessage({
      jsonrpc: '2.0',
      id: 8,
      method: 'tools/call',
      params: {
        name: 'amy_update_slide',
        arguments: {
          sessionId: 'sess-1',
          pageNumber: 1,
          title: '新封面',
          html: '<div style="padding:64px 96px;"><h1 style="font-size:64px;">更新封面</h1></div>'
        }
      }
    })
    expect(JSON.parse((updateOk as { result: { content: Array<{ text: string }> } }).result.content[0].text).updated).toBe(true)

    const delOk = await mcp.handleMessage({
      jsonrpc: '2.0',
      id: 9,
      method: 'tools/call',
      params: { name: 'amy_delete_session', arguments: { sessionId: 'sess-1' } }
    })
    expect(JSON.parse((delOk as { result: { content: Array<{ text: string }> } }).result.content[0].text).deleted).toBe(true)

    const listSessionsOk = await mcp.handleMessage({
      jsonrpc: '2.0',
      id: 10,
      method: 'tools/call',
      params: { name: 'amy_list_sessions', arguments: {} }
    })
    expect(JSON.parse((listSessionsOk as { result: { content: Array<{ text: string }> } }).result.content[0].text).total).toBe(1)

    const badExtExport = await mcp.handleMessage({
      jsonrpc: '2.0',
      id: 11,
      method: 'tools/call',
      params: { name: 'amy_export_deck', arguments: { sessionId: 'sess-1', format: 'pptx', outputPath: '/tmp/wrong.pdf' } }
    })
    expect((badExtExport as { result: { isError?: boolean; content: Array<{ text: string }> } }).result.isError).toBe(true)
    expect((badExtExport as { result: { content: Array<{ text: string }> } }).result.content[0].text).toContain('.pptx')

    const previewInvalidSaveDir = await mcp.handleMessage({
      jsonrpc: '2.0',
      id: 12,
      method: 'tools/call',
      params: { name: 'amy_render_preview', arguments: { sessionId: 'sess-1', saveDir: '/tmp/bad\0dir' } }
    })
    expect((previewInvalidSaveDir as { result: { isError?: boolean } }).result.isError).toBe(true)

    // Tool 11: amy_search_web_images search mode + SSRF rejection on private downloadUrl
    const webSearchRes = await mcp.handleMessage({
      jsonrpc: '2.0',
      id: 13,
      method: 'tools/call',
      params: { name: 'amy_search_web_images', arguments: { query: 'embodied robot', limit: 4 } }
    })
    expect(JSON.parse((webSearchRes as { result: { content: Array<{ text: string }> } }).result.content[0].text).count).toBe(1)

    const ssrfRes = await mcp.handleMessage({
      jsonrpc: '2.0',
      id: 14,
      method: 'tools/call',
      params: { name: 'amy_search_web_images', arguments: { downloadUrl: 'https://127.0.0.1/secret.png' } }
    })
    expect((ssrfRes as { result: { isError?: boolean } }).result.isError).toBe(true)

    // Tool 13: amy_list_font_schemes (including prototype key safety)
    const fontsRes = await mcp.handleMessage({
      jsonrpc: '2.0',
      id: 15,
      method: 'tools/call',
      params: { name: 'amy_list_font_schemes', arguments: { styleKey: 'tech-deep-blue-glow' } }
    })
    expect(JSON.parse((fontsRes as { result: { content: Array<{ text: string }> } }).result.content[0].text).recommendedSchemeId).toBe(
      'international-tech'
    )
    const protoFontsRes = await mcp.handleMessage({
      jsonrpc: '2.0',
      id: 16,
      method: 'tools/call',
      params: { name: 'amy_list_font_schemes', arguments: { styleKey: 'toString' } }
    })
    expect(JSON.parse((protoFontsRes as { result: { content: Array<{ text: string }> } }).result.content[0].text).recommendedSchemeId).toBe(
      'modern-chinese'
    )
  })
})

describe('MCP image security guards & smart cropper', () => {
  it('blocks private/loopback/metadata IPv4 & IPv6 representations, non-HTTPS URLs, and detects image magic bytes', async () => {
    expect(isPrivateOrReservedIp('127.0.0.1')).toBe(true)
    expect(isPrivateOrReservedIp('10.0.0.5')).toBe(true)
    expect(isPrivateOrReservedIp('169.254.169.254')).toBe(true)
    expect(isPrivateOrReservedIp('192.168.1.10')).toBe(true)
    expect(isPrivateOrReservedIp('198.18.0.1')).toBe(true)
    expect(isPrivateOrReservedIp('::1')).toBe(true)
    expect(isPrivateOrReservedIp('[::1]')).toBe(true)
    expect(isPrivateOrReservedIp('0:0:0:0:0:0:0:1')).toBe(true)
    expect(isPrivateOrReservedIp('::ffff:7f00:1')).toBe(true)
    expect(isPrivateOrReservedIp('::ffff:a9fe:a9fe')).toBe(true)
    expect(isPrivateOrReservedIp('::ffff:127.0.0.1')).toBe(true)
    expect(isPrivateOrReservedIp('fe81::1')).toBe(true)
    expect(isPrivateOrReservedIp('64:ff9b::127.0.0.1')).toBe(true)
    expect(isPrivateOrReservedIp('2002:7f00:0001::1')).toBe(true)
    expect(isPrivateOrReservedIp('8.8.8.8')).toBe(false)
    expect(isPrivateOrReservedIp('2606:4700:4700::1111')).toBe(false)

    await expect(assertSafePublicHttpsUrl('http://example.com/a.png')).rejects.toThrow(/HTTPS/)
    await expect(assertSafePublicHttpsUrl('https://localhost/a.png')).rejects.toThrow(/Blocked/)
    await expect(assertSafePublicHttpsUrl('https://localhost./a.png')).rejects.toThrow(/Blocked/)
    await expect(assertSafePublicHttpsUrl('https://[0:0:0:0:0:0:0:1]/a.png')).rejects.toThrow(/Blocked/)
    await expect(assertSafePublicHttpsUrl('https://[::ffff:a9fe:a9fe]/latest')).rejects.toThrow(/Blocked/)
    await expect(assertSafePublicHttpsUrl('https://169.254.169.254/latest')).rejects.toThrow(/Blocked/)

    expect(detectImageBufferFormat(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0, 0, 0, 0, 0]))).toBe('png')
    expect(detectImageBufferFormat(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0]))).toBe('jpeg')
    expect(detectImageBufferFormat(Buffer.from('GIF89a123456'))).toBe('gif')
    expect(detectImageBufferFormat(Buffer.from('GIF8XX123456'))).toBeNull()
    expect(detectImageBufferFormat(Buffer.from('<html>not image</html>'))).toBeNull()
  })

  it('rejects Zip-Slip filenames and non-image secret files in buildCustomDeckZipBuffer assets', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'amy-mcp-asset-guard-'))
    try {
      const secretFile = path.join(tmpDir, 'secret.env')
      await fs.writeFile(secretFile, 'API_KEY=super-secret-value\n', 'utf8')
      const slideSize = resolveMcpSlideSize('wide-16-9')
      const slides = [{ pageNumber: 1, pageId: 'page-1', title: 'Test', html: '<html><body>ok</body></html>' }]

      expect(() =>
        buildCustomDeckZipBuffer({
          title: 'Guard Test',
          slides,
          slideSize,
          resourcesRoot: tmpDir,
          assets: [{ fileName: '..\\evil.png', sourcePath: secretFile }]
        })
      ).toThrow(/Invalid deck image asset fileName/)

      expect(() =>
        buildCustomDeckZipBuffer({
          title: 'Guard Test',
          slides,
          slideSize,
          resourcesRoot: tmpDir,
          assets: [{ fileName: 'secret.png', sourcePath: secretFile }]
        })
      ).toThrow(/not a valid PNG, JPEG, WebP, GIF, or SVG/)
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true })
    }
  })

  it('smart-crops and panel-slices an image without overwriting the source and enforces dimension bounds', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'amy-mcp-crop-'))
    try {
      const sampleSrc = path.resolve('outputs/minecraft-intro/screenshots/slide-01.png')
      const outPath = path.join(tmpDir, 'cropped-square.png')
      await expect(
        cropSlideImage({ inputPath: sampleSrc, outputPath: sampleSrc, aspectRatio: '1:1' })
      ).rejects.toThrow(/overwrite/)

      await expect(
        cropSlideImage({ inputPath: sampleSrc, outputPath: outPath, width: 100000, height: 100000 })
      ).rejects.toThrow(/between 16 and 4096/)

      const cropped = await cropSlideImage({
        inputPath: sampleSrc,
        outputPath: outPath,
        width: 400,
        height: 400,
        focus: 'smart',
        format: 'png'
      })
      expect(cropped.ok).toBe(true)
      expect(cropped.width).toBe(400)
      expect(cropped.height).toBe(400)
      expect(cropped.bytes).toBeGreaterThan(500)
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true })
    }
  })

  it('validates and bundles custom local fonts into assets/fonts/ while blocking spoofed font files', async () => {
    expect(detectFontBufferFormat(Buffer.from([0x00, 0x01, 0x00, 0x00, 0x00]))).toBe('ttf')
    expect(detectFontBufferFormat(Buffer.from('true1234'))).toBe('ttf')
    expect(detectFontBufferFormat(Buffer.from('OTTO1234'))).toBe('otf')
    expect(detectFontBufferFormat(Buffer.from('wOFF1234'))).toBe('woff')
    expect(detectFontBufferFormat(Buffer.from('wOF21234'))).toBe('woff2')
    expect(detectFontBufferFormat(Buffer.from('<html>bad</html>'))).toBeNull()

    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'amy-mcp-font-guard-'))
    try {
      const validTtf = path.join(tmpDir, 'BrandRound-Regular.ttf')
      const spoofedTtf = path.join(tmpDir, 'spoof.ttf')
      await fs.writeFile(validTtf, Buffer.from([0x00, 0x01, 0x00, 0x00, 0x00, 0x0c, 0x00, 0x80]))
      await fs.writeFile(spoofedTtf, 'NOT_A_FONT_SECRET', 'utf8')

      const slideSize = resolveMcpSlideSize('wide-16-9')
      const slides = [{ pageNumber: 1, pageId: 'page-1', title: 'Font Test', html: '<html><body>ok</body></html>' }]

      const zipBuf = buildCustomDeckZipBuffer({
        title: 'Font Deck',
        slides,
        slideSize,
        resourcesRoot: tmpDir,
        fonts: [{ fileName: 'BrandRound-Regular.ttf', sourcePath: validTtf }]
      })
      const entries = unzipSync(new Uint8Array(zipBuf))
      expect(entries['assets/fonts/BrandRound-Regular.ttf']).toBeDefined()

      expect(() =>
        buildCustomDeckZipBuffer({
          title: 'Font Deck',
          slides,
          slideSize,
          resourcesRoot: tmpDir,
          fonts: [{ fileName: 'spoof.ttf', sourcePath: spoofedTtf }]
        })
      ).toThrow(/magic-byte validation/)

      expect(() =>
        buildCustomDeckZipBuffer({
          title: 'Font Deck',
          slides,
          slideSize,
          resourcesRoot: tmpDir,
          fonts: [{ fileName: '../evil.ttf', sourcePath: validTtf }]
        })
      ).toThrow(/Invalid deck font asset fileName/)
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true })
    }
  })

  it('inspects PPTX embedded fonts and slide typefaces in inspectPptxArchive', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'amy-mcp-pptx-inspect-'))
    try {
      const pptxPath = path.join(tmpDir, 'sample.pptx')
      const presXml = `<p:presentation xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><p:sldSz cx="12192000" cy="6858000"/><p:embeddedFontLst><p:embeddedFont><p:font typeface="PlanetDeckRound"/><p:regular r:id="rId10"/><p:bold r:id="rId11"/></p:embeddedFont></p:embeddedFontLst></p:presentation>`
      const slide1Xml = `<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><p:cSld><p:spTree><p:sp><p:txBody><a:p><a:r><a:rPr><a:latin typeface="PlanetDeckRound"/><a:ea typeface="PlanetDeckRound"/></a:rPr><a:t>星布谷地</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld></p:sld>`
      const buf = Buffer.from(
        zipSync({
          'ppt/presentation.xml': Buffer.from(presXml, 'utf8'),
          'ppt/slides/slide1.xml': Buffer.from(slide1Xml, 'utf8'),
          'ppt/fonts/font1.fntdata': new Uint8Array([1, 2, 3, 4]),
          'ppt/fonts/font2.fntdata': new Uint8Array([5, 6, 7, 8])
        })
      )
      await fs.writeFile(pptxPath, buf)

      const report = inspectPptxArchive(pptxPath)
      expect(report.slideCount).toBe(1)
      expect(report.totalEditableTextRuns).toBe(1)
      expect(report.embeddedFontCount).toBe(2)
      expect(report.embeddedFontFiles).toEqual(['ppt/fonts/font1.fntdata', 'ppt/fonts/font2.fntdata'])
      expect(report.embeddedFonts).toEqual([
        {
          typeface: 'PlanetDeckRound',
          hasRegular: true,
          hasBold: true,
          hasItalic: false,
          hasBoldItalic: false
        }
      ])
      expect(report.usedTypefaces).toEqual(['PlanetDeckRound'])
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true })
    }
  })

  it('extracts @font-face declarations and identifies RFC 2544 benchmark range IPs', () => {
    const css = `
      @font-face {
        font-family: "BrandDisplay", sans-serif;
        font-weight: 700;
        font-style: normal;
        src: url("https://cdn.example.com/fonts/BrandDisplay-Bold.woff2") format("woff2");
        unicode-range: U+0000-00FF;
      }
      @font-face {
        font-family: 'BrandCN';
        font-weight: 400;
        src: url(/fonts/brand-cn.ttf) format('truetype');
      }
    `
    const declared = extractDeclaredFontFacesFromCss(css)
    expect(declared).toHaveLength(2)
    expect(declared[0]).toEqual({
      family: 'BrandDisplay',
      weight: '700',
      style: 'normal',
      unicodeRange: 'U+0000-00FF',
      source: 'https://cdn.example.com/fonts/BrandDisplay-Bold.woff2'
    })
    expect(declared[1]).toEqual({
      family: 'BrandCN',
      weight: '400',
      style: 'normal',
      source: '/fonts/brand-cn.ttf'
    })

    expect(isBenchmarkRangeIp('198.18.0.1')).toBe(true)
    expect(isBenchmarkRangeIp('198.19.255.254')).toBe(true)
    expect(isBenchmarkRangeIp('198.20.0.1')).toBe(false)
    expect(isBenchmarkRangeIp('8.8.8.8')).toBe(false)
  })
})

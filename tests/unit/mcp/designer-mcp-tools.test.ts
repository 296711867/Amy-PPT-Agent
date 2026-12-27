import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { PNG } from 'pngjs'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { createAmyMcpServer, type AmyRpcClient } from '../../../src/server/mcp/amy-mcp-server'
import {
  clearDesignAssetMemoryCache,
  registerDesignAsset
} from '../../../src/main/designer/asset-manifest'

function makeTempPng(
  dir: string,
  name: string,
  width: number,
  height: number,
  options?: { transparentBorder?: number; r?: number; g?: number; b?: number }
): string {
  const png = new PNG({ width, height })
  const border = options?.transparentBorder ?? 0
  const r = options?.r ?? 240
  const g = options?.g ?? 200
  const b = options?.b ?? 120
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = (width * y + x) << 2
      const inside =
        x >= border && x < width - border && y >= border && y < height - border
      png.data[idx] = r
      png.data[idx + 1] = g
      png.data[idx + 2] = b
      png.data[idx + 3] = inside ? 255 : 0
    }
  }
  const filePath = path.join(dir, name)
  fs.writeFileSync(filePath, PNG.sync.write(png))
  return filePath
}

function createMockRpcClient() {
  let importedZipBytes: Buffer | null = null
  const invokeSpy = vi.fn(async (channel: string, ...args: unknown[]) => {
    if (channel === 'styles:list') {
      return { items: [{ id: 's1', styleKey: 'tech-apple-clean', label: 'Apple' }] }
    }
    if (channel === 'settings:get') {
      return { layoutRules: undefined }
    }
    if (channel === 'session:importFile') {
      const payload = args[0] as { filePath?: string }
      if (payload?.filePath && fs.existsSync(payload.filePath)) {
        importedZipBytes = fs.readFileSync(payload.filePath)
      }
      return { sessionId: 'sess-designer-e2e', pageCount: 6, warnings: [] }
    }
    if (channel === 'session:updateTitle') {
      return { success: true }
    }
    return {}
  })
  return {
    invokeSpy,
    getImportedZip: () => importedZipBytes,
    client: {
      invoke: invokeSpy as AmyRpcClient['invoke'],
      getWebBaseUrl: () => 'http://127.0.0.1:3210'
    }
  }
}

async function callTool(
  mcp: ReturnType<typeof createAmyMcpServer>,
  name: string,
  args: Record<string, unknown>,
  id = 1
): Promise<{ isError?: boolean; text: string; json?: unknown }> {
  const resp = await mcp.handleMessage({
    jsonrpc: '2.0',
    id,
    method: 'tools/call',
    params: { name, arguments: args }
  })
  const result = (resp as { result: { isError?: boolean; content: Array<{ text?: string }> } })
    .result
  const text = result.content[0]?.text ?? ''
  let json: unknown
  try {
    json = JSON.parse(text)
  } catch {
    json = undefined
  }
  return { isError: result.isError, text, json }
}

describe('Designer Distillation MCP Tools, Resources & Prompt', () => {
  let tmpDir: string
  let bgPng: string
  let heroPng: string
  let logoPng: string
  let scenePng: string

  beforeAll(() => {
    clearDesignAssetMemoryCache()
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'amy-designer-mcp-test-'))
    bgPng = makeTempPng(tmpDir, 'bg.png', 1600, 900, { r: 16, g: 24, b: 44 })
    heroPng = makeTempPng(tmpDir, 'hero.png', 640, 820, {
      transparentBorder: 60,
      r: 230,
      g: 190,
      b: 110
    })
    logoPng = makeTempPng(tmpDir, 'logo.png', 360, 120, {
      transparentBorder: 16,
      r: 255,
      g: 255,
      b: 255
    })
    scenePng = makeTempPng(tmpDir, 'scene.png', 960, 540, { r: 30, g: 55, b: 90 })
  })

  afterAll(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true })
  })

  it('lists and fetches dianshi-qwq designer skill without leaking rootDir, plus reads resources & prompt', async () => {
    const { client } = createMockRpcClient()
    const mcp = createAmyMcpServer(client)

    const listRes = await callTool(mcp, 'amy_list_designer_skills', {}, 1)
    expect(listRes.isError).not.toBe(true)
    const items = listRes.json as Array<{ id: string; families: string[]; archetypes: string[] }>
    const dianshi = items.find((i) => i.id === 'dianshi-qwq')
    expect(dianshi).toBeDefined()
    expect(dianshi?.families).toHaveLength(5)
    expect(dianshi?.archetypes).toHaveLength(12)

    const getRes = await callTool(
      mcp,
      'amy_get_designer_skill',
      {
        designerId: 'dianshi-qwq',
        familyId: 'fantasy-dark-gold',
        archetypeIds: ['A02', 'A09'],
        includePrompts: true
      },
      2
    )
    expect(getRes.isError).not.toBe(true)
    const bundle = getRes.json as Record<string, unknown>
    expect(bundle).not.toHaveProperty('rootDir')
    expect(Object.keys(bundle.families as Record<string, unknown>)).toEqual(['fantasy-dark-gold'])
    expect(Object.keys(bundle.archetypes as Record<string, unknown>)).toEqual(['A02', 'A09'])
    expect(bundle.prompts).toBeDefined()

    // Resources
    const guideResp = await mcp.handleMessage({
      jsonrpc: '2.0',
      id: 3,
      method: 'resources/read',
      params: { uri: 'amy://designers/dianshi-qwq/guide' }
    })
    const guideText = (
      guideResp as { result: { contents: Array<{ text: string }> } }
    ).result.contents[0].text
    expect(guideText).toContain('dianshi-qwq')
    expect(guideText).toContain('amy_compose_designer_deck')

    const archResp = await mcp.handleMessage({
      jsonrpc: '2.0',
      id: 4,
      method: 'resources/read',
      params: { uri: 'amy://designers/dianshi-qwq/archetypes' }
    })
    const archJson = JSON.parse(
      (archResp as { result: { contents: Array<{ text: string }> } }).result.contents[0].text
    )
    expect(Object.keys(archJson.archetypes)).toHaveLength(12)

    const workflowRes = await mcp.handleMessage({
      jsonrpc: '2.0',
      id: 401,
      method: 'resources/read',
      params: { uri: 'amy://designers/workflow' }
    })
    const workflowText = (
      workflowRes as { result: { contents: Array<{ text: string }> } }
    ).result.contents[0].text
    expect(workflowText).toContain('Amy Designer Workflow')
    expect(workflowText).toContain('scripts/designer-workflow/cli.py')
    expect(workflowText).toContain('amy_compose_designer_deck')
    expect(workflowText).toContain('amy_create_custom_deck')

    // Prompt (default auto + final)
    const promptResp = await mcp.handleMessage({
      jsonrpc: '2.0',
      id: 5,
      method: 'prompts/get',
      params: {
        name: 'amy_designer_workflow',
        arguments: { targetIp: '鸣潮', pageCount: '6' }
      }
    })
    const promptText = (
      promptResp as { result: { messages: Array<{ content: { text: string } }> } }
    ).result.messages[0].content.text
    expect(promptText).toContain('鸣潮')
    expect(promptText).toContain('"track":"auto"')
    expect(promptText).toContain('"delivery":"final"')
    expect(promptText).toContain('amy_compose_designer_deck')
    expect(promptText).toContain('amy_create_custom_deck')

    // Prompt (explicit custom + draft)
    const customPromptResp = await mcp.handleMessage({
      jsonrpc: '2.0',
      id: 6,
      method: 'prompts/get',
      params: {
        name: 'amy_designer_workflow',
        arguments: { targetIp: '星布谷地', pageCount: '8', track: 'custom', delivery: 'draft' }
      }
    })
    const customPromptText = (
      customPromptResp as { result: { messages: Array<{ content: { text: string } }> } }
    ).result.messages[0].content.text
    expect(customPromptText).toContain('"track":"custom"')
    expect(customPromptText).toContain('"delivery":"draft"')
    expect(customPromptText).toContain('轨道 B（custom）')

    // Prompt rejects invalid track value
    const badTrackResp = await mcp.handleMessage({
      jsonrpc: '2.0',
      id: 7,
      method: 'prompts/get',
      params: {
        name: 'amy_designer_workflow',
        arguments: { targetIp: '星布谷地', track: 'invalid-track' }
      }
    })
    expect('error' in (badTrackResp as Record<string, unknown>)).toBe(true)
  })

  it('blocks SSRF targets in amy_extract_web_assets and unmanaged file paths in amy_register_design_assets', async () => {
    const { client } = createMockRpcClient()
    const mcp = createAmyMcpServer(client)

    const ssrfUrls = [
      'http://127.0.0.1:3210/',
      'http://localhost:3210/',
      'https://169.254.169.254/latest/meta-data',
      'https://[::1]/',
      'https://10.0.0.1/secret',
      'https://user:pass@example.com/',
      'file:///C:/Windows/win.ini'
    ]
    for (const url of ssrfUrls) {
      const res = await callTool(mcp, 'amy_extract_web_assets', { url, mode: 'static' }, 10)
      expect(res.isError).toBe(true)
    }

    // Unmanaged repo path must be blocked
    const unmanagedRes = await callTool(
      mcp,
      'amy_register_design_assets',
      {
        assets: [
          {
            id: 'illegal_pkg',
            role: 'logo',
            filePath: path.resolve(process.cwd(), 'package.json')
          }
        ]
      },
      11
    )
    expect(unmanagedRes.isError).toBe(true)
  })

  it('registers managed assets and composes a full 6-slide dianshi-qwq deck end-to-end while rejecting smuggling', async () => {
    const { client, getImportedZip } = createMockRpcClient()
    const mcp = createAmyMcpServer(client)

    // 1. Register 4 assets (background, hero cutout with alpha, logo with alpha, scene)
    const regRes = await callTool(
      mcp,
      'amy_register_design_assets',
      {
        assets: [
          { id: 'demo_bg', role: 'background', filePath: bgPng, source: 'generated', rightsStatus: 'authorized' },
          { id: 'demo_hero', role: 'hero', filePath: heroPng, source: 'local', rightsStatus: 'authorized' },
          { id: 'demo_logo', role: 'logo', filePath: logoPng, source: 'local', rightsStatus: 'authorized' },
          { id: 'demo_scene', role: 'scene', filePath: scenePng, source: 'local', rightsStatus: 'authorized' }
        ]
      },
      20
    )
    expect(regRes.isError).not.toBe(true)
    const registered = regRes.json as Array<{
      id: string
      alpha: boolean
      width: number
      height: number
      contentBox: number[]
    }>
    expect(registered).toHaveLength(4)
    const heroRec = registered.find((r) => r.id === 'demo_hero')!
    expect(heroRec.alpha).toBe(true)
    expect(heroRec.contentBox).toEqual([60, 60, 520, 700])

    // 2. Reject client policy smuggling or unknown fields
    const smuggledRes = await callTool(
      mcp,
      'amy_compose_designer_deck',
      {
        designerId: 'dianshi-qwq',
        title: 'Smuggle Test',
        policy: { version: 1, minFontPx: 6 },
        skin: {
          id: 'test-skin',
          familyId: 'fantasy-dark-gold',
          assetIds: ['demo_bg', 'demo_hero', 'demo_logo']
        },
        pages: [
          {
            role: 'cover',
            archetypeId: 'A02',
            title: '封面',
            slots: {
              bg: { kind: 'image', assetId: 'demo_bg' },
              hero: { kind: 'image', assetId: 'demo_hero' },
              title: { kind: 'text', value: '星海共鸣' }
            }
          }
        ]
      },
      21
    )
    expect(smuggledRes.isError).toBe(true)

    // 3. Compose a complete 6-slide deck across 6 archetypes (A02, A05, A08, A09, A11, A01)
    const composeRes = await callTool(
      mcp,
      'amy_compose_designer_deck',
      {
        designerId: 'dianshi-qwq',
        title: '星海共鸣 · 二创演示样机',
        skin: {
          id: 'wuwa-gold',
          name: '暗金星芒',
          familyId: 'fantasy-dark-gold',
          assetIds: ['demo_bg', 'demo_hero', 'demo_logo', 'demo_scene'],
          watermarkText: 'RESONANCE'
        },
        pages: [
          {
            role: 'cover',
            archetypeId: 'A02',
            title: '星海共鸣',
            slots: {
              background: { kind: 'image', assetId: 'demo_bg' },
              hero0: { kind: 'image', assetId: 'demo_hero' },
              logo: { kind: 'image', assetId: 'demo_logo' },
              title: { kind: 'text', value: '星海共鸣企划' },
              subtitle: { kind: 'text', value: '电石风格二创演示系统 · 暗金星芒主题' },
              presenter: { kind: 'text', value: '主讲人：电石QWQ' }
            }
          },
          {
            role: 'toc',
            archetypeId: 'A05',
            title: '章节目录',
            slots: {
              background: { kind: 'image', assetId: 'demo_bg' },
              title: { kind: 'text', value: '章节目录' },
              num0: { kind: 'text', value: '01' },
              item0: { kind: 'text', value: '黑海岸起源' },
              num1: { kind: 'text', value: '02' },
              item1: { kind: 'text', value: '角色星芒视觉' },
              num2: { kind: 'text', value: '03' },
              item2: { kind: 'text', value: '实机光影解析' },
              num3: { kind: 'text', value: '04' },
              item3: { kind: 'text', value: '二创规范总结' }
            }
          },
          {
            role: 'section',
            archetypeId: 'A08',
            title: '第一篇章',
            slots: {
              background: { kind: 'image', assetId: 'demo_bg' },
              hero0: { kind: 'image', assetId: 'demo_hero' },
              chapter: { kind: 'text', value: 'PART 01' },
              title: { kind: 'text', value: '角色美术与星芒体系' },
              lead: { kind: 'text', value: '从深蓝夜幕到暖金星芒细线，拆解破框人物立绘与半透明面板的视觉层级。' }
            }
          },
          {
            role: 'character',
            archetypeId: 'A09',
            title: '核心角色档案',
            slots: {
              background: { kind: 'image', assetId: 'demo_bg' },
              hero0: { kind: 'image', assetId: 'demo_hero' },
              badge0: { kind: 'text', value: '黑海岸' },
              badge1: { kind: 'text', value: '五星衍射' },
              title: { kind: 'text', value: '守岸人视觉档案' },
              profile: {
                kind: 'text',
                value: '以深蓝夜幕与暖金细线构筑圣洁氛围，半透明立绘破框置右形成清晰视觉锚点。'
              }
            }
          },
          {
            role: 'content',
            archetypeId: 'A11',
            title: '场景证据展板',
            slots: {
              background: { kind: 'image', assetId: 'demo_bg' },
              scene0: { kind: 'image', assetId: 'demo_scene' },
              scene1: { kind: 'image', assetId: 'demo_scene' },
              title: { kind: 'text', value: '实机画面留白比例' },
              argument: {
                kind: 'text',
                value: '主展示图与左侧要点卡片保持明确间距，正文简洁克制，避免满屏文字堆砌。'
              }
            }
          },
          {
            role: 'ending',
            archetypeId: 'A01',
            title: '感谢观看',
            slots: {
              background: { kind: 'image', assetId: 'demo_bg' },
              logo: { kind: 'image', assetId: 'demo_logo' },
              title: { kind: 'text', value: '感谢观看' },
              subtitle: { kind: 'text', value: 'Amy-PPT 设计师蒸馏引擎出品' },
              presenter: { kind: 'text', value: '设计体系 · 电石QWQ' }
            }
          }
        ]
      },
      22
    )
    expect(composeRes.isError, composeRes.text).not.toBe(true)
    const composed = composeRes.json as {
      success: boolean
      qualityStatus: string
      qualityPassed: boolean
      sessionId: string
      pageCount: number
      compiledSlidesSummary: Array<{ qualityStatus: string; qualityPassed: boolean }>
    }
    expect(composed.success).toBe(true)
    expect(composed.qualityStatus).toBe('passed')
    expect(composed.qualityPassed).toBe(true)
    expect(composed.sessionId).toBe('sess-designer-e2e')
    expect(composed.pageCount).toBe(6)
    expect(composed.compiledSlidesSummary.every((s) => s.qualityStatus === 'passed')).toBe(true)
    expect(getImportedZip()).not.toBeNull()
    expect(getImportedZip()!.length).toBeGreaterThan(2000)
  })

  it('reports 3-state qualityStatus=skipped and qualityPassed=false when amy_create_custom_deck disables validation', async () => {
    const { client } = createMockRpcClient()
    const mcp = createAmyMcpServer(client)

    const res = await callTool(
      mcp,
      'amy_create_custom_deck',
      {
        title: 'Skip Quality Check',
        validateQuality: false,
        slides: [
          {
            title: '封面',
            layoutIntent: 'cover',
            html: '<div class="p-16"><h1 style="font-size:64px">标题</h1></div>'
          }
        ]
      },
      30
    )
    expect(res.isError).not.toBe(true)
    const payload = res.json as { qualityStatus: string; qualityPassed: boolean }
    expect(payload.qualityStatus).toBe('skipped')
    expect(payload.qualityPassed).toBe(false)
  })

  it('prevents cross-session semantic asset ID overwrite and isolates MCP server asset scopes', async () => {
    const workDir = path.join(tmpDir, 'session-isolation-store')
    await registerDesignAsset({
      id: 'shared_hero',
      role: 'hero',
      source: 'local',
      localPath: heroPng,
      sessionKey: 'session-alpha',
      workDir
    })
    await expect(
      registerDesignAsset({
        id: 'shared_hero',
        role: 'hero',
        source: 'local',
        localPath: bgPng,
        sessionKey: 'session-beta',
        workDir
      })
    ).rejects.toThrow(/different session/i)

    // Two distinct MCP server instances must not see each other's registered assets
    const mcpA = createAmyMcpServer(createMockRpcClient().client)
    const mcpB = createAmyMcpServer(createMockRpcClient().client)
    const regA = await callTool(
      mcpA,
      'amy_register_design_assets',
      { assets: [{ id: 'isolated_bg', role: 'background', filePath: bgPng }] },
      40
    )
    expect(regA.isError).not.toBe(true)

    const composeB = await callTool(
      mcpB,
      'amy_compose_designer_deck',
      {
        designerId: 'dianshi-qwq',
        title: 'Cross Scope Leak Check',
        skin: { id: 'leak', familyId: 'fantasy-dark-gold', assetIds: ['isolated_bg'] },
        pages: [
          {
            role: 'cover',
            archetypeId: 'A01',
            title: '封面',
            slots: {
              background: { kind: 'image', assetId: 'isolated_bg' },
              title: { kind: 'text', value: '隔离测试' },
              subtitle: { kind: 'text', value: '副标题' }
            }
          }
        ]
      },
      41
    )
    expect(composeB.isError).toBe(true)
  })

  it('rejects footer/pagination smuggling inside badge slots and reports qualityStatus=failed on custom deck reject', async () => {
    const { client } = createMockRpcClient()
    const mcp = createAmyMcpServer(client)

    const reg = await callTool(
      mcp,
      'amy_register_design_assets',
      {
        assets: [
          { id: 'bg_guard', role: 'background', filePath: bgPng },
          { id: 'hero_guard', role: 'hero', filePath: heroPng }
        ]
      },
      50
    )
    expect(reg.isError).not.toBe(true)

    // Badge smuggling "Page 1" must be blocked by unified FOOTER_PATTERN
    const badBadge = await callTool(
      mcp,
      'amy_compose_designer_deck',
      {
        designerId: 'dianshi-qwq',
        title: 'Badge Smuggle Check',
        skin: { id: 'badge-check', familyId: 'fantasy-dark-gold', assetIds: ['bg_guard', 'hero_guard'] },
        pages: [
          {
            role: 'character',
            archetypeId: 'A09',
            title: '角色页',
            slots: {
              background: { kind: 'image', assetId: 'bg_guard' },
              hero0: { kind: 'image', assetId: 'hero_guard' },
              title: { kind: 'text', value: '测试角色' },
              badge0: { kind: 'text', value: 'Page 1' },
              profile: { kind: 'text', value: '用于验证角色标签不得伪装为英文页码或版权声明。' }
            }
          }
        ]
      },
      51
    )
    expect(badBadge.isError).toBe(true)

    // Custom deck failure must include explicit qualityStatus: "failed" & qualityPassed: false
    const badCustom = await callTool(
      mcp,
      'amy_create_custom_deck',
      {
        title: 'Custom Reject 3-State',
        slides: [
          {
            title: '违规页',
            layoutIntent: 'concept',
            html: '<div class="px-24 py-12"><h1 class="text-[44px]">标题</h1><div class="w-10 h-10 rounded-full">🔥</div></div>'
          }
        ]
      },
      52
    )
    expect(badCustom.isError).toBe(true)
    expect(badCustom.text).toContain('"qualityStatus": "failed"')
    expect(badCustom.text).toContain('"qualityPassed": false')
  })
})

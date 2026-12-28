import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { nanoid } from 'nanoid'
import {
  DEFAULT_LAYOUT_RULES,
  normalizeUnifiedRules,
  type LayoutRulesProfile
} from '@shared/layout-rules'
import { getAppVersion, getResourcesRoot, getWebExportsRoot } from '../env'
import {
  McpServerCore,
  type McpContentBlock,
  type McpToolCallResult
} from './protocol'
import {
  buildCustomDeckZipBuffer,
  checkCustomSlideQuality,
  inspectPptxArchive,
  renderAndAuditSlide,
  resolveMcpSlideSize,
  wrapCustomSlideHtml,
  type CustomDeckFontAsset,
  type CustomDeckImageAsset,
  type CustomSlideInput
} from './slide-builder'
import {
  cropSlideImage,
  downloadPublicImageSafe,
  type ImageCropFocus
} from './image-tools'
import { STYLE_RECOMMENDED_FONT_SCHEMES } from '@shared/font-schemes'
import {
  getDesignerSkill,
  listDesignerSkills
} from '../../main/designer/skill-registry'
import {
  getRegisteredAsset,
  listRegisteredAssets,
  registerDesignAsset
} from '../../main/designer/asset-manifest'
import { compileDesignerDeck } from '../../main/designer/layout-compiler'
import { registerDesignerMcpCapabilities } from './designer-tools'

export interface AmyRpcClient {
  invoke: <T = unknown>(channel: string, ...args: unknown[]) => Promise<T>
  getWebBaseUrl: () => string
}

interface StyleItemRecord {
  id: string
  styleKey?: string
  style?: string
  label?: string
  description?: string
  category?: string
  source?: string
  favorite?: boolean
}

interface SessionListRecord {
  id: string
  title?: string
  topic?: string
  status?: string
  pageCount?: number
  totalPages?: number
  completedPageCount?: number
  slideSizeId?: string
  updatedAt?: string
  createdAt?: string
}

interface SessionPageRecord {
  id?: string
  pageId: string
  pageNumber: number
  title: string
  htmlPath?: string
  filePath?: string
  status?: string
  error?: string | null
}

interface SessionDetailRecord {
  session?: {
    id?: string
    title?: string
    topic?: string
    status?: string
    slideSizeId?: string
    slideWidth?: number
    slideHeight?: number
    projectDir?: string
  }
  generatedPages?: SessionPageRecord[]
  pages?: SessionPageRecord[]
}

const DESIGN_CONTRACT_MARKDOWN = `# Amy-PPT 16:9 Presentation Design Contract (for AI Agents)

When authoring slides via \`amy_create_custom_deck\` or \`amy_update_slide\`, follow this exact contract so every slide renders cleanly in Chromium and exports to natively editable \`.pptx\` with zero defects:

## 1. Canvas & Safe Geometry
- Default canvas: **1600 × 900 px** (\`wide-16-9\`).
- Safe margins: **≥ 96 px left/right** (\`px-24\`), **≥ 64 px top/bottom**.
- Every element, border, and hard shadow MUST fit inside \`[0, 1600] × [0, 900]\` with **0 overflow**.
- Never combine \`w-full\` with positive \`ml-*\` or \`translate-x-*\`.

## 2. Amy-PPT Unified Anti-Habit Iron Rules (Enforced Automatically)
- **NO bottom footnotes**, source lines, disclaimers, copyright text, or page numbers.
- **NO eyebrows / decorative pill badges** above titles or section headers.
- **NO subtitles under content-page titles** (only Cover page may have a subtitle).
- **NO Emoji as icons** — author crisp inline \`<svg viewBox="...">\` icons with explicit integer \`width\` and \`height\`.
- **Readable typography**: Body text \`>= 18px\` (recommended \`20-22px\`), headings \`>= 24px\`, content H1 \`40-44px\`, cover H1 \`60-74px\`.

## 3. HTML → Editable PPTX Compatibility Rules
- Avoid \`backdrop-filter\`, \`clip-path\`, \`mix-blend-mode\`, SVG \`<filter>\`, \`<mask>\`, and external CDN URLs.
- For **Chart.js** data slides, use offline Chart.js already loaded by Amy-PPT (\`Chart\` global) with \`responsive: false, animation: false, devicePixelRatio: 2\` on an explicit-sized \`<canvas width="..." height="...">\`.
- Always call \`amy_render_preview\` after creating or updating slides to inspect real Chromium screenshots and verify \`overflow=0\`, \`tinyTexts=0\`, \`bottomClutter=0\`, \`outOfBounds=0\`, and \`consoleErrors=0\`.
`

const jsonText = (data: unknown): McpToolCallResult => ({
  content: [{ type: 'text', text: JSON.stringify(data, null, 2) }]
})

const errorResult = (message: string, details?: unknown): McpToolCallResult => ({
  isError: true,
  content: [
    {
      type: 'text',
      text:
        details !== undefined
          ? `${message}\n\n${JSON.stringify(details, null, 2)}`
          : message
    }
  ]
})

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

async function waitForStylesAvailable(client: AmyRpcClient): Promise<StyleItemRecord[]> {
  for (let i = 0; i < 20; i++) {
    const res = await client.invoke<{ items?: StyleItemRecord[] }>('styles:list')
    const items = Array.isArray(res?.items) ? res.items : []
    if (items.length > 0) return items
    await sleep(150)
  }
  return []
}

async function readLayoutRules(client: AmyRpcClient): Promise<LayoutRulesProfile> {
  try {
    const settings = await client.invoke<{ layoutRules?: LayoutRulesProfile }>('settings:get')
    return settings?.layoutRules
      ? normalizeUnifiedRules(settings.layoutRules)
      : DEFAULT_LAYOUT_RULES
  } catch {
    return DEFAULT_LAYOUT_RULES
  }
}

export function createAmyMcpServer(client: AmyRpcClient): McpServerCore {
  const server = new McpServerCore({
    name: 'amy-ppt',
    version: getAppVersion(),
    instructions:
      'Amy-PPT Web 2.0 MCP Server. Supports three presentation workflows: (1) Autonomous LLM generation via amy_generate_deck, (2) High-craft Agent co-authored decks via amy_create_custom_deck -> amy_render_preview -> amy_update_slide -> amy_export_deck, and (3) Distilled Designer Skill fan-art / template production via amy_list_designer_skills -> amy_get_designer_skill -> amy_extract_web_assets -> amy_crop_image -> amy_register_design_assets -> amy_compose_designer_deck -> amy_render_preview -> amy_export_deck. Read amy://guide/design-contract or amy://designers/dianshi-qwq/guide before authoring slides.'
  })

  async function importWrappedDeckZip(params: {
    title: string
    slides: Array<{ pageNumber: number; pageId: string; title: string; html: string }>
    slideSize: ReturnType<typeof resolveMcpSlideSize>
    assets?: CustomDeckImageAsset[]
    fonts?: CustomDeckFontAsset[]
  }): Promise<{
    sessionId: string
    pageCount: number
    warnings: string[]
    webUrl: string
  }> {
    await waitForStylesAvailable(client)

    const zipBuf = buildCustomDeckZipBuffer({
      title: params.title,
      slides: params.slides,
      slideSize: params.slideSize,
      resourcesRoot: getResourcesRoot(),
      assets: params.assets,
      fonts: params.fonts
    })
    const tempZipPath = path.join(os.tmpdir(), `amy-ppt-mcp-${nanoid(10)}.zip`)
    fs.writeFileSync(tempZipPath, zipBuf)

    try {
      const importRes = await client.invoke<{
        sessionId: string
        title?: string
        pageCount: number
        warnings?: string[]
      }>('session:importFile', { filePath: tempZipPath })

      if (importRes?.sessionId && params.title) {
        await client
          .invoke('session:updateTitle', { sessionId: importRes.sessionId, title: params.title })
          .catch(() => {})
      }

      const baseUrl = client.getWebBaseUrl().replace(/\/+$/, '')
      return {
        sessionId: importRes.sessionId,
        pageCount: importRes.pageCount,
        warnings: importRes.warnings || [],
        webUrl: `${baseUrl}/sessions/${importRes.sessionId}`
      }
    } finally {
      fs.rmSync(tempZipPath, { force: true })
    }
  }

  // ============================================================================
  // TOOL 1: amy_list_styles
  // ============================================================================
  server.registerTool({
    name: 'amy_list_styles',
    description:
      'Browse, filter, or recommend presentation styles from Amy-PPT curated style catalog (40 Pangmen-grade styles). Pass `topic` for smart recommendation or `category`/`query` to filter.',
    inputSchema: {
      type: 'object',
      properties: {
        topic: {
          type: 'string',
          description: 'Optional deck topic to auto-recommend the top matching curated styles.'
        },
        query: {
          type: 'string',
          description: 'Optional keyword search across styleKey, label, category, and description.'
        },
        category: {
          type: 'string',
          description: 'Optional category filter (e.g., 商务, 科技, 学术, 创意, 医疗, 金融, 政府).'
        },
        limit: {
          type: 'integer',
          minimum: 1,
          maximum: 60,
          description: 'Max items to return (default 20).'
        }
      }
    },
    handler: async (args) => {
      const items = await waitForStylesAvailable(client)
      const topic = typeof args.topic === 'string' ? args.topic.trim() : ''
      const query = typeof args.query === 'string' ? args.query.trim().toLowerCase() : ''
      const category = typeof args.category === 'string' ? args.category.trim().toLowerCase() : ''
      const limit = Math.max(1, Math.min(60, Number(args.limit) || 20))

      let recommended: unknown = null
      if (topic) {
        try {
          recommended = await client.invoke('styles:recommend', { topic, limit: Math.min(6, limit) })
        } catch {
          recommended = null
        }
      }

      const filtered = items
        .filter((s) => {
          if (category && !(s.category || '').toLowerCase().includes(category)) return false
          if (query) {
            const hay = `${s.styleKey || s.style || ''} ${s.label || ''} ${s.category || ''} ${s.description || ''}`.toLowerCase()
            if (!hay.includes(query)) return false
          }
          return true
        })
        .slice(0, limit)
        .map((s) => ({
          id: s.id,
          styleKey: s.styleKey || s.style || s.id,
          label: s.label || s.styleKey || s.id,
          category: s.category || '',
          description: s.description || '',
          favorite: Boolean(s.favorite)
        }))

      return jsonText({
        catalogReady: items.length > 0,
        totalCatalogCount: items.length,
        returnedCount: filtered.length,
        ...(recommended ? { recommended } : {}),
        styles: filtered
      })
    }
  })

  // ============================================================================
  // TOOL 2: amy_rules
  // ============================================================================
  server.registerTool({
    name: 'amy_rules',
    description:
      'Read or update Amy-PPT Unified Layout & Anti-Habit Rules (font floors, forbidden footnotes/page numbers/eyebrows/content title subtexts, emoji ban).',
    inputSchema: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: ['get', 'update'],
          description: 'Whether to read ("get") or patch ("update") unified layout rules. Default "get".'
        },
        patch: {
          type: 'object',
          description: 'Partial LayoutRulesProfile object to merge when action="update".'
        }
      }
    },
    handler: async (args) => {
      const action = args.action === 'update' ? 'update' : 'get'
      const current = await readLayoutRules(client)
      if (action === 'get') {
        return jsonText({ layoutRules: current })
      }
      if (!args.patch || typeof args.patch !== 'object' || Array.isArray(args.patch)) {
        return errorResult('When action="update", `patch` must be a JSON object.')
      }
      const patchObj = args.patch as Record<string, unknown>
      const merged = normalizeUnifiedRules({
        ...current,
        ...patchObj,
        antiHabits: {
          ...current.antiHabits,
          ...(patchObj.antiHabits && typeof patchObj.antiHabits === 'object'
            ? (patchObj.antiHabits as Record<string, unknown>)
            : {})
        }
      })
      await client.invoke('settings:save', { layoutRules: merged })
      return jsonText({ updated: true, layoutRules: merged })
    }
  })

  // ============================================================================
  // TOOL 3: amy_list_sessions
  // ============================================================================
  server.registerTool({
    name: 'amy_list_sessions',
    description:
      'List Amy-PPT presentation sessions, or inspect a single session (including all slides, titles, statuses, HTML file paths, and Web Studio URL) when `sessionId` is provided.',
    inputSchema: {
      type: 'object',
      properties: {
        sessionId: {
          type: 'string',
          description: 'Optional session ID to inspect full page details.'
        },
        limit: {
          type: 'integer',
          minimum: 1,
          maximum: 50,
          description: 'Max sessions to return when listing (default 20).'
        }
      }
    },
    handler: async (args) => {
      const baseUrl = client.getWebBaseUrl()
      const sessionId = typeof args.sessionId === 'string' ? args.sessionId.trim() : ''
      if (sessionId) {
        const detail = await client.invoke<SessionDetailRecord>('session:get', sessionId)
        const pages = detail?.generatedPages || detail?.pages || []
        return jsonText({
          sessionId,
          webUrl: `${baseUrl}/sessions/${sessionId}`,
          session: detail?.session || null,
          pageCount: pages.length,
          pages: pages.map((p) => ({
            id: p.id,
            pageNumber: p.pageNumber,
            pageId: p.pageId,
            title: p.title,
            status: p.status || 'completed',
            htmlPath: p.htmlPath || p.filePath || null,
            error: p.error || null
          }))
        })
      }

      const list = await client.invoke<SessionListRecord[]>('session:list')
      const limit = Math.max(1, Math.min(50, Number(args.limit) || 20))
      const rows = (Array.isArray(list) ? list : []).slice(0, limit).map((s) => ({
        sessionId: s.id,
        title: s.title || s.topic || 'Untitled',
        status: s.status || 'unknown',
        pageCount: s.pageCount ?? s.totalPages ?? s.completedPageCount ?? 0,
        slideSizeId: s.slideSizeId || 'wide-16-9',
        updatedAt: s.updatedAt || s.createdAt || null,
        webUrl: `${baseUrl}/sessions/${s.id}`
      }))
      return jsonText({ total: Array.isArray(list) ? list.length : 0, sessions: rows })
    }
  })

  // ============================================================================
  // TOOL 4: amy_generate_deck (Mode A: Autonomous Amy-PPT LLM Generation)
  // ============================================================================
  server.registerTool({
    name: 'amy_generate_deck',
    description:
      'Generate a complete multi-slide presentation autonomously using Amy-PPT configured LLM pipeline (e.g., GLM-5.3-Flash / GPT / Claude). Returns `sessionId` and live Web Studio URL; set `wait: true` to poll until completion.',
    inputSchema: {
      type: 'object',
      required: ['topic'],
      properties: {
        topic: {
          type: 'string',
          description: 'Presentation topic or title.'
        },
        brief: {
          type: 'string',
          description: 'Optional detailed outline, data points, or audience requirements.'
        },
        pageCount: {
          type: 'integer',
          minimum: 1,
          maximum: 60,
          description: 'Number of slides to generate (default 6).'
        },
        styleKey: {
          type: 'string',
          description:
            'Optional curated styleKey (e.g., "business-navy-gold", "tech-apple-clean"). Auto-selected if omitted.'
        },
        imagePolicy: {
          type: 'string',
          enum: ['none', 'placeholder', 'ai'],
          description: 'Image strategy: "none" (pure layout, default), "placeholder", or "ai".'
        },
        slideSizeId: {
          type: 'string',
          enum: ['wide-16-9', 'standard-4-3', 'square-1-1', 'vertical-3-4', 'vertical-9-16'],
          description: 'Slide canvas preset (default "wide-16-9").'
        },
        wait: {
          type: 'boolean',
          description: 'If true, wait for generation to reach terminal state (bounded by timeoutSec). Default false.'
        },
        timeoutSec: {
          type: 'integer',
          minimum: 15,
          maximum: 600,
          description: 'Max seconds to wait when wait=true (default 240).'
        }
      }
    },
    handler: async (args) => {
      const topic = typeof args.topic === 'string' ? args.topic.trim() : ''
      if (!topic) return errorResult('`topic` is required and cannot be empty.')

      const pageCount = Math.max(1, Math.min(60, Math.floor(Number(args.pageCount) || 6)))
      const slideSizeId = typeof args.slideSizeId === 'string' ? args.slideSizeId : 'wide-16-9'
      const imagePolicy =
        args.imagePolicy === 'placeholder' || args.imagePolicy === 'ai' ? args.imagePolicy : 'none'
      const requestedStyleKey = typeof args.styleKey === 'string' ? args.styleKey.trim() : ''

      // Verify an active model config exists
      const models = await client.invoke<Array<{ id: string; name?: string; model?: string; active?: boolean }>>(
        'settings:listModelConfigs'
      )
      const activeModel = (Array.isArray(models) ? models : []).find((m) => m.active) || models?.[0]
      if (!activeModel?.id) {
        return errorResult(
          'No active LLM model configured in Amy-PPT. Configure a model in Settings first, or use `amy_create_custom_deck` to author slides directly from this AI agent.'
        )
      }

      // Resolve style
      const styles = await waitForStylesAvailable(client)
      let chosenStyle = requestedStyleKey
        ? styles.find(
            (s) =>
              s.styleKey === requestedStyleKey ||
              s.style === requestedStyleKey ||
              s.id === requestedStyleKey
          )
        : undefined
      if (!chosenStyle && !requestedStyleKey) {
        try {
          const rec = await client.invoke<{ recommendations?: Array<{ id?: string; styleKey?: string }> }>(
            'styles:recommend',
            { topic, limit: 1 }
          )
          const top = rec?.recommendations?.[0]
          if (top) {
            chosenStyle = styles.find((s) => s.id === top.id || s.styleKey === top.styleKey)
          }
        } catch {
          // fallback below
        }
      }
      chosenStyle = chosenStyle || styles.find((s) => s.styleKey === 'business-navy-gold') || styles[0]
      if (!chosenStyle?.id) {
        return errorResult('Amy-PPT style catalog is not ready yet; please retry shortly.')
      }

      const sessionRes = await client.invoke<{ sessionId?: string; id?: string; session?: { id?: string } }>(
        'session:create',
        {
          topic,
          styleId: chosenStyle.id,
          modelConfigId: activeModel.id,
          pageCount,
          slideSizeId,
          imagePolicy,
          generationMode: 'creative'
        }
      )
      const sessionId = sessionRes?.sessionId || sessionRes?.id || sessionRes?.session?.id
      if (!sessionId) return errorResult('Failed to create Amy-PPT session.')

      const briefBody = typeof args.brief === 'string' ? args.brief.trim() : ''
      const prompt = [
        `Create a ${pageCount}-slide presentation about "${topic}".`,
        `Style preset: ${chosenStyle.label || chosenStyle.styleKey}.`,
        ...(briefBody ? ['Detailed requirements:', briefBody] : [])
      ].join('\n')

      await client.invoke('generate:start', {
        sessionId,
        prompt,
        userMessage: prompt,
        modelConfigId: activeModel.id
      })

      const baseUrl = client.getWebBaseUrl()
      const webUrl = `${baseUrl}/sessions/${sessionId}`

      if (!args.wait) {
        return jsonText({
          sessionId,
          status: 'running',
          model: activeModel.model || activeModel.name,
          styleKey: chosenStyle.styleKey || chosenStyle.style || chosenStyle.id,
          pageCount,
          webUrl,
          nextStep: 'Poll progress with amy_generation_status({ sessionId }), then preview or export.'
        })
      }

      const timeoutMs = Math.max(15, Math.min(600, Number(args.timeoutSec) || 240)) * 1000
      const deadline = Date.now() + timeoutMs
      let finalState: Record<string, unknown> = { status: 'running' }
      let reachedTerminal = false

      while (Date.now() < deadline) {
        await sleep(2000)
        const state = await client.invoke<Record<string, unknown>>('generate:state', sessionId)
        finalState = state || finalState
        const status = String(state?.status || '')
        if (!state?.hasActiveRun && status !== 'idle' && status !== 'queued' && status !== 'running') {
          reachedTerminal = true
          break
        }
      }

      return jsonText({
        sessionId,
        webUrl,
        model: activeModel.model || activeModel.name,
        styleKey: chosenStyle.styleKey || chosenStyle.style || chosenStyle.id,
        status: reachedTerminal ? finalState.status || 'completed' : 'timeout',
        timedOut: !reachedTerminal,
        progress: finalState.progress ?? 0,
        completedPageCount: finalState.completedPageCount ?? 0,
        failedPageCount: finalState.failedPageCount ?? 0,
        totalPages: finalState.totalPages ?? pageCount,
        error: finalState.error || null
      })
    }
  })

  // ============================================================================
  // TOOL 5: amy_generation_status
  // ============================================================================
  server.registerTool({
    name: 'amy_generation_status',
    description:
      'Check the real-time progress and per-page status of a generation session, or trigger a single-page retry by passing `retryPageId`.',
    inputSchema: {
      type: 'object',
      required: ['sessionId'],
      properties: {
        sessionId: { type: 'string', description: 'Amy-PPT session ID.' },
        retryPageId: {
          type: 'string',
          description: 'Optional pageId (e.g., "page-3") to retry if that page failed or needs regeneration.'
        }
      }
    },
    handler: async (args) => {
      const sessionId = typeof args.sessionId === 'string' ? args.sessionId.trim() : ''
      if (!sessionId) return errorResult('`sessionId` is required.')

      const retryPageId = typeof args.retryPageId === 'string' ? args.retryPageId.trim() : ''
      if (retryPageId) {
        const retryRes = await client.invoke('generate:retrySinglePage', {
          sessionId,
          pageId: retryPageId
        })
        return jsonText({
          sessionId,
          retryTriggered: true,
          retryPageId,
          result: retryRes,
          webUrl: `${client.getWebBaseUrl()}/sessions/${sessionId}`
        })
      }

      const [state, detail] = await Promise.all([
        client.invoke<Record<string, unknown>>('generate:state', sessionId),
        client.invoke<SessionDetailRecord>('session:get', sessionId).catch(() => null)
      ])
      const pages = detail?.generatedPages || detail?.pages || []

      return jsonText({
        sessionId,
        webUrl: `${client.getWebBaseUrl()}/sessions/${sessionId}`,
        status: state?.status || 'unknown',
        hasActiveRun: Boolean(state?.hasActiveRun),
        progress: state?.progress ?? 0,
        completedPageCount: state?.completedPageCount ?? 0,
        failedPageCount: state?.failedPageCount ?? 0,
        totalPages: state?.totalPages ?? pages.length,
        error: state?.error || null,
        pages: pages.map((p) => ({
          pageNumber: p.pageNumber,
          pageId: p.pageId,
          title: p.title,
          status: p.status || 'completed',
          error: p.error || null
        }))
      })
    }
  })

  // ============================================================================
  // TOOL 6: amy_create_custom_deck (Mode B: Agent Co-Authored Precision Deck!)
  // ============================================================================
  server.registerTool({
    name: 'amy_create_custom_deck',
    description:
      'Create a live, editable Amy-PPT presentation directly from custom HTML/SVG/Chart.js slides authored by this AI Agent (ideal for high-craft bespoke themes like Minecraft, technical diagrams, or Astra/Claude/GLM co-design). Automatically wraps slides in Amy-PPT 1600x900 page shell, enforces Amy-PPT Unified Anti-Habit Quality Rules, and imports into Web Studio.',
    inputSchema: {
      type: 'object',
      required: ['title', 'slides'],
      properties: {
        title: { type: 'string', description: 'Presentation title.' },
        slideSizeId: {
          type: 'string',
          enum: ['wide-16-9', 'standard-4-3', 'square-1-1', 'vertical-3-4', 'vertical-9-16'],
          description: 'Canvas size preset (default "wide-16-9", 1600x900).'
        },
        validateQuality: {
          type: 'boolean',
          description:
            'Run Amy-PPT Unified Anti-Habit & Quality Validator before importing (default true). If any slide fails with error-severity violations, returns actionable fix instructions so you can self-correct.'
        },
        assets: {
          type: 'array',
          description:
            'Optional local image assets (e.g., cropped via amy_crop_image or generated visuals) to pack into ./assets/images/<fileName> inside the deck archive.',
          items: {
            type: 'object',
            required: ['fileName', 'sourcePath'],
            properties: {
              fileName: {
                type: 'string',
                description: 'Single-segment file name referenced in HTML as ./assets/images/<fileName>.'
              },
              sourcePath: {
                type: 'string',
                description: 'Absolute local path to the image file.'
              }
            }
          }
        },
        fonts: {
          type: 'array',
          description:
            'Optional local font files (.ttf/.otf/.woff/.woff2) to pack into ./assets/fonts/<fileName> so slides can reference them via @font-face and auto-embed them into exported .pptx.',
          items: {
            type: 'object',
            required: ['fileName', 'sourcePath'],
            properties: {
              fileName: {
                type: 'string',
                description: 'Single-segment font filename referenced via url("./assets/fonts/<fileName>").'
              },
              sourcePath: {
                type: 'string',
                description: 'Absolute local path to the font file.'
              }
            }
          }
        },
        slides: {
          type: 'array',
          minItems: 1,
          maxItems: 60,
          description: 'Ordered array of slides to build.',
          items: {
            type: 'object',
            required: ['title', 'html'],
            properties: {
              title: { type: 'string', description: 'Slide title.' },
              html: {
                type: 'string',
                description:
                  'Slide HTML fragment (or full HTML doc). Local Chart.js (`Chart`), Tailwind, and Amy-PPT runtime are automatically available.'
              },
              bg: {
                type: 'string',
                description: 'Background HEX color (default "#ffffff").'
              },
              layoutIntent: {
                type: 'string',
                description:
                  'Semantic intent (e.g., "cover", "data-focus", "concept", "process", "comparison", "summary", "ending").'
              }
            }
          }
        }
      }
    },
    handler: async (args) => {
      const title = typeof args.title === 'string' ? args.title.trim() : ''
      if (!title) return errorResult('`title` is required.')
      if (!Array.isArray(args.slides) || args.slides.length === 0) {
        return errorResult('`slides` must be a non-empty array of { title, html } objects.')
      }
      if (args.slides.length > 60) {
        return errorResult('`slides` cannot exceed 60 slides per deck.')
      }

      const slideSize = resolveMcpSlideSize(
        typeof args.slideSizeId === 'string' ? args.slideSizeId : 'wide-16-9'
      )
      const shouldValidate = args.validateQuality !== false
      const layoutRules = shouldValidate ? await readLayoutRules(client) : undefined

      const wrappedSlides: Array<{ pageNumber: number; pageId: string; title: string; html: string }> = []
      const qualityReports = []

      for (let i = 0; i < args.slides.length; i++) {
        const raw = args.slides[i] as Partial<CustomSlideInput>
        const pageNumber = i + 1
        const pageId = `page-${pageNumber}`
        const slideTitle =
          typeof raw?.title === 'string' && raw.title.trim() ? raw.title.trim() : `第 ${pageNumber} 页`
        const rawHtml = typeof raw?.html === 'string' ? raw.html : ''
        if (!rawHtml.trim()) {
          return errorResult(`Slide ${pageNumber} ("${slideTitle}") has empty html.`)
        }
        const layoutIntent =
          typeof raw?.layoutIntent === 'string'
            ? raw.layoutIntent
            : pageNumber === 1
              ? 'cover'
              : pageNumber === args.slides.length && args.slides.length >= 3
                ? 'ending'
                : 'concept'

        const wrappedHtml = wrapCustomSlideHtml({
          pageNumber,
          pageId,
          title: slideTitle,
          html: rawHtml,
          bg: typeof raw?.bg === 'string' ? raw.bg : undefined,
          slideSize,
          layoutIntent
        })

        if (shouldValidate) {
          const check = checkCustomSlideQuality({
            pageNumber,
            title: slideTitle,
            html: wrappedHtml,
            slideSize,
            layoutRules,
            layoutIntent
          })
          qualityReports.push(check)
        }

        wrappedSlides.push({
          pageNumber,
          pageId,
          title: slideTitle,
          html: wrappedHtml
        })
      }

      const failedChecks = qualityReports.filter((r) => !r.passed)
      if (failedChecks.length > 0) {
        return errorResult(
          `Quality gate rejected ${failedChecks.length}/${wrappedSlides.length} slide(s) for Amy-PPT Unified Anti-Habit violations. Fix the listed violations and retry amy_create_custom_deck (or pass validateQuality: false to override).`,
          {
            qualityStatus: 'failed',
            qualityPassed: false,
            failedSlides: failedChecks
          }
        )
      }

      const assets: CustomDeckImageAsset[] = []
      if (args.assets !== undefined) {
        if (!Array.isArray(args.assets)) {
          return errorResult('`assets` must be an array of { fileName, sourcePath } objects.')
        }
        const safeNameRe = /^[a-zA-Z0-9._-]{1,80}$/
        for (const item of args.assets) {
          const rec = item && typeof item === 'object' ? (item as Record<string, unknown>) : null
          const fileName = rec && typeof rec.fileName === 'string' ? rec.fileName.trim() : ''
          const sourcePath = rec && typeof rec.sourcePath === 'string' ? rec.sourcePath.trim() : ''
          if (!fileName || !safeNameRe.test(fileName) || fileName === '.' || fileName === '..' || fileName.includes('..')) {
            return errorResult(`Invalid asset fileName: "${fileName}". Use a plain filename like "hero.jpg".`)
          }
          if (!sourcePath || sourcePath.includes('\0')) {
            return errorResult(`Invalid asset sourcePath for "${fileName}".`)
          }
          assets.push({ fileName, sourcePath })
        }
      }

      const fonts: CustomDeckFontAsset[] = []
      if (args.fonts !== undefined) {
        if (!Array.isArray(args.fonts)) {
          return errorResult('`fonts` must be an array of { fileName, sourcePath } objects.')
        }
        const safeNameRe = /^[a-zA-Z0-9._-]{1,80}$/
        for (const item of args.fonts) {
          const rec = item && typeof item === 'object' ? (item as Record<string, unknown>) : null
          const fileName = rec && typeof rec.fileName === 'string' ? rec.fileName.trim() : ''
          const sourcePath = rec && typeof rec.sourcePath === 'string' ? rec.sourcePath.trim() : ''
          if (!fileName || !safeNameRe.test(fileName) || fileName === '.' || fileName === '..' || fileName.includes('..')) {
            return errorResult(`Invalid font fileName: "${fileName}". Use a plain filename like "BrandRound-Bold.ttf".`)
          }
          if (!sourcePath || sourcePath.includes('\0')) {
            return errorResult(`Invalid font sourcePath for "${fileName}".`)
          }
          fonts.push({ fileName, sourcePath })
        }
      }

      const imported = await importWrappedDeckZip({
        title,
        slides: wrappedSlides,
        slideSize,
        assets,
        fonts
      })

      const qualityStatus = shouldValidate ? 'passed' : 'skipped'
      return jsonText({
        success: true,
        sessionId: imported.sessionId,
        title,
        pageCount: imported.pageCount,
        slideSize: { id: slideSize.id, width: slideSize.width, height: slideSize.height },
        webUrl: imported.webUrl,
        importWarnings: imported.warnings,
        qualityStatus,
        qualityPassed: qualityStatus === 'passed',
        nextRecommendedStep:
          'Call amy_render_preview({ sessionId, includeImages: true }) to visually verify all slides in real Chromium, then call amy_export_deck({ sessionId, format: "pptx" }).'
      })
    }
  })

  // ============================================================================
  // TOOL 7: amy_update_slide (Iterative Surgical Slide Fix)
  // ============================================================================
  server.registerTool({
    name: 'amy_update_slide',
    description:
      'Replace and re-validate a single slide HTML inside an existing Amy-PPT session (use after amy_render_preview spots a visual defect on a specific slide).',
    inputSchema: {
      type: 'object',
      required: ['sessionId', 'html'],
      properties: {
        sessionId: { type: 'string', description: 'Target Amy-PPT session ID.' },
        pageNumber: {
          type: 'integer',
          minimum: 1,
          description: '1-based slide number to update (provide either pageNumber or pageId).'
        },
        pageId: {
          type: 'string',
          description: 'Slide pageId (e.g., "page-4") to update.'
        },
        title: { type: 'string', description: 'Optional updated slide title.' },
        html: { type: 'string', description: 'Updated slide HTML fragment or full HTML doc.' },
        bg: { type: 'string', description: 'Optional background HEX color.' },
        layoutIntent: { type: 'string', description: 'Optional semantic layoutIntent.' },
        validateQuality: {
          type: 'boolean',
          description: 'Run Amy-PPT Unified Quality Validator before saving (default true).'
        }
      }
    },
    handler: async (args) => {
      const sessionId = typeof args.sessionId === 'string' ? args.sessionId.trim() : ''
      const rawHtml = typeof args.html === 'string' ? args.html : ''
      if (!sessionId) return errorResult('`sessionId` is required.')
      if (!rawHtml.trim()) return errorResult('`html` cannot be empty.')

      const detail = await client.invoke<SessionDetailRecord>('session:get', sessionId)
      const pages = detail?.generatedPages || detail?.pages || []
      const targetPageNumber = typeof args.pageNumber === 'number' ? args.pageNumber : undefined
      const targetPageId = typeof args.pageId === 'string' ? args.pageId.trim() : ''

      const target = pages.find(
        (p) =>
          (targetPageId && (p.pageId === targetPageId || p.id === targetPageId)) ||
          (targetPageNumber !== undefined && p.pageNumber === targetPageNumber)
      )
      if (!target) {
        return errorResult(
          `Slide not found in session ${sessionId}. Available slides: ${pages.map((p) => `P${p.pageNumber}(${p.pageId})`).join(', ')}`
        )
      }
      const htmlPath = target.htmlPath || target.filePath
      if (!htmlPath) {
        return errorResult(`Slide P${target.pageNumber} does not have a writable htmlPath.`)
      }

      const slideSize = resolveMcpSlideSize(detail?.session?.slideSizeId || 'wide-16-9')
      const nextTitle =
        typeof args.title === 'string' && args.title.trim() ? args.title.trim() : target.title
      const layoutIntent =
        typeof args.layoutIntent === 'string'
          ? args.layoutIntent
          : target.pageNumber === 1
            ? 'cover'
            : 'concept'

      const wrappedHtml = wrapCustomSlideHtml({
        pageNumber: target.pageNumber,
        pageId: target.pageId,
        title: nextTitle,
        html: rawHtml,
        bg: typeof args.bg === 'string' ? args.bg : undefined,
        slideSize,
        layoutIntent
      })

      if (args.validateQuality !== false) {
        const layoutRules = await readLayoutRules(client)
        const check = checkCustomSlideQuality({
          pageNumber: target.pageNumber,
          title: nextTitle,
          html: wrappedHtml,
          slideSize,
          layoutRules,
          layoutIntent
        })
        if (!check.passed) {
          return errorResult(
            `Slide P${target.pageNumber} failed Amy-PPT quality check. Fix these violations and retry:`,
            check
          )
        }
      }

      await client.invoke('file:save', {
        path: htmlPath,
        content: wrappedHtml,
        sessionId
      })
      if (nextTitle !== target.title) {
        await client
          .invoke('session:updatePageTitle', {
            sessionId,
            pageId: target.id || target.pageId,
            title: nextTitle
          })
          .catch(() => {})
      }

      return jsonText({
        updated: true,
        sessionId,
        pageNumber: target.pageNumber,
        pageId: target.pageId,
        title: nextTitle,
        webUrl: `${client.getWebBaseUrl()}/sessions/${sessionId}`
      })
    }
  })

  // ============================================================================
  // TOOL 8: amy_render_preview (Real Chromium Multimodal Visual QA!)
  // ============================================================================
  server.registerTool({
    name: 'amy_render_preview',
    description:
      'Render slides of an Amy-PPT session in real headless Chromium at exact canvas dimensions (e.g. 1600x900), run DOM overflow / font-floor / anti-habit / console-error audit, save PNG screenshots, and optionally return native MCP image blocks for visual inspection.',
    inputSchema: {
      type: 'object',
      required: ['sessionId'],
      properties: {
        sessionId: { type: 'string', description: 'Amy-PPT session ID.' },
        pageNumbers: {
          type: 'array',
          items: { type: 'integer', minimum: 1 },
          description: 'Optional list of 1-based page numbers to render (defaults to all slides).'
        },
        includeImages: {
          type: 'boolean',
          description:
            'If true, include base64 image/png MCP content blocks in the response so multimodal AI models can inspect screenshots directly (default false to keep responses lightweight; cap 8 images).'
        },
        saveDir: {
          type: 'string',
          description: 'Optional directory path to save PNG screenshots.'
        }
      }
    },
    handler: async (args) => {
      const sessionId = typeof args.sessionId === 'string' ? args.sessionId.trim() : ''
      if (!sessionId) return errorResult('`sessionId` is required.')

      const detail = await client.invoke<SessionDetailRecord>('session:get', sessionId)
      const allPages = detail?.generatedPages || detail?.pages || []
      if (allPages.length === 0) {
        return errorResult(`Session ${sessionId} has no slides to render.`)
      }

      const requestedNums = Array.isArray(args.pageNumbers)
        ? new Set(args.pageNumbers.map((n) => Number(n)).filter((n) => Number.isInteger(n) && n > 0))
        : null
      const targetPages = requestedNums
        ? allPages.filter((p) => requestedNums.has(p.pageNumber))
        : allPages
      if (targetPages.length === 0) {
        return errorResult('None of the requested pageNumbers exist in this session.')
      }

      const slideSize = resolveMcpSlideSize(detail?.session?.slideSizeId || 'wide-16-9')
      const rawSaveDir = typeof args.saveDir === 'string' ? args.saveDir.trim() : ''
      if (rawSaveDir.includes('\0')) {
        return errorResult('Invalid saveDir path.')
      }
      const safeSessionFolder = sessionId.replace(/[^a-zA-Z0-9_-]/g, '_') || 'session'
      const saveDir = rawSaveDir
        ? path.resolve(rawSaveDir)
        : path.join(getWebExportsRoot(), 'mcp-previews', safeSessionFolder)
      fs.mkdirSync(saveDir, { recursive: true })

      const includeImages = args.includeImages === true
      const slideReports = []
      const skippedPages: Array<{ pageNumber: number; pageId: string; reason: string }> = []
      const imageBlocks: McpContentBlock[] = []

      for (const p of targetPages) {
        const htmlPath = p.htmlPath || p.filePath
        if (!htmlPath) {
          skippedPages.push({ pageNumber: p.pageNumber, pageId: p.pageId, reason: 'missing htmlPath' })
          continue
        }
        const resolved = await client.invoke<{ url?: string }>('preview:resolveUrl', {
          filePath: htmlPath,
          sessionId,
          pageId: p.pageId,
          bridge: false
        })
        const url = resolved?.url
        if (!url) {
          skippedPages.push({ pageNumber: p.pageNumber, pageId: p.pageId, reason: 'failed to resolve preview URL' })
          continue
        }

        const shotPath = path.join(saveDir, `slide-${String(p.pageNumber).padStart(2, '0')}.png`)
        const { audit, pngBuffer } = await renderAndAuditSlide({
          url,
          slideSize,
          screenshotPath: shotPath
        })

        const hasIssues =
          Boolean(audit.navigationError) ||
          audit.scrollOverflowX > 0 ||
          audit.scrollOverflowY > 0 ||
          audit.tinyTexts.length > 0 ||
          audit.bottomClutter.length > 0 ||
          audit.outOfBounds.length > 0 ||
          audit.brokenImages.length > 0 ||
          audit.distortedImages.length > 0 ||
          audit.hasEmoji ||
          audit.consoleErrors.length > 0 ||
          audit.pageErrors.length > 0

        slideReports.push({
          pageNumber: p.pageNumber,
          pageId: p.pageId,
          title: p.title,
          screenshotPath: shotPath,
          clean: !hasIssues,
          audit
        })

        if (includeImages && imageBlocks.length < 8) {
          imageBlocks.push({
            type: 'image',
            mimeType: 'image/png',
            data: pngBuffer.toString('base64')
          })
        }
      }

      const summary = {
        sessionId,
        webUrl: `${client.getWebBaseUrl()}/sessions/${sessionId}`,
        renderedCount: slideReports.length,
        skippedPages,
        allClean:
          skippedPages.length === 0 &&
          slideReports.length === targetPages.length &&
          slideReports.every((r) => r.clean),
        saveDir,
        slides: slideReports
      }

      return {
        content: [{ type: 'text', text: JSON.stringify(summary, null, 2) }, ...imageBlocks]
      }
    }
  })

  // ============================================================================
  // TOOL 9: amy_export_deck (Editable PPTX / Image PPTX / PDF / Offline HTML Zip)
  // ============================================================================
  server.registerTool({
    name: 'amy_export_deck',
    description:
      'Export an Amy-PPT session to natively editable PowerPoint (.pptx), image-locked .pptx, PDF (.pdf), or offline HTML archive (.zip). Automatically verifies exported .pptx OOXML slide count & editable text runs.',
    inputSchema: {
      type: 'object',
      required: ['sessionId'],
      properties: {
        sessionId: { type: 'string', description: 'Amy-PPT session ID to export.' },
        format: {
          type: 'string',
          enum: ['pptx', 'pptx-image', 'pdf', 'html-zip'],
          description: 'Export format (default "pptx" — natively editable PowerPoint).'
        },
        nativeCharts: {
          type: 'string',
          enum: ['preserve', 'editable'],
          description:
            'Optional chart export strategy for editable PPTX: "preserve" (default, keeps high-resolution Chart.js rendering with zero visual change) or "editable" (upgrades standard Chart.js bar/line/pie/doughnut charts into native PowerPoint Excel charts while keeping custom-plugin charts as images).'
        },
        outputPath: {
          type: 'string',
          description: 'Optional absolute destination file path to copy the exported artifact.'
        }
      }
    },
    handler: async (args) => {
      const sessionId = typeof args.sessionId === 'string' ? args.sessionId.trim() : ''
      if (!sessionId) return errorResult('`sessionId` is required.')

      const rawFormat = args.format === undefined ? 'pptx' : args.format
      if (
        rawFormat !== 'pptx' &&
        rawFormat !== 'pptx-image' &&
        rawFormat !== 'pdf' &&
        rawFormat !== 'html-zip'
      ) {
        return errorResult(
          `Invalid export format "${String(rawFormat)}". Allowed: pptx, pptx-image, pdf, html-zip.`
        )
      }
      const format = rawFormat

      const rawNativeCharts = args.nativeCharts === undefined ? 'preserve' : args.nativeCharts
      if (rawNativeCharts !== 'preserve' && rawNativeCharts !== 'editable') {
        return errorResult(
          `Invalid nativeCharts mode "${String(rawNativeCharts)}". Allowed: preserve, editable.`
        )
      }
      const nativeCharts = rawNativeCharts

      const t0 = Date.now()
      let expRes: {
        success?: boolean
        path?: string
        pageCount?: number
        warnings?: string[]
        downloadUrl?: string
        nativeChartsSummary?: {
          upgraded: number
          preserved: number
          reasons: Array<{ pageId: string; sourceId: string; reason: string }>
        }
      }

      if (format === 'pptx') {
        expRes = await client.invoke('export:pptx', {
          sessionId,
          imageOnly: false,
          nativeCharts
        })
      } else if (format === 'pptx-image') {
        expRes = await client.invoke('export:pptx', { sessionId, imageOnly: true })
      } else if (format === 'pdf') {
        expRes = await client.invoke('export:pdf', { sessionId })
      } else {
        expRes = await client.invoke('export:sessionZip', { sessionId })
      }

      const exportedPath = expRes?.path
      if (!expRes?.success || !exportedPath || !fs.existsSync(exportedPath)) {
        return errorResult(`Export (${format}) failed for session ${sessionId}.`, expRes)
      }

      let finalPath = exportedPath
      const requestedOutput = typeof args.outputPath === 'string' ? args.outputPath.trim() : ''
      if (requestedOutput) {
        if (requestedOutput.includes('\0')) {
          return errorResult('Invalid outputPath.')
        }
        const expectedExt =
          format === 'pdf' ? '.pdf' : format === 'html-zip' ? '.zip' : '.pptx'
        const resolvedTarget = path.resolve(requestedOutput)
        if (path.extname(resolvedTarget).toLowerCase() !== expectedExt) {
          return errorResult(
            `outputPath extension must match export format "${format}" (expected "${expectedExt}").`
          )
        }
        finalPath = resolvedTarget
        fs.mkdirSync(path.dirname(finalPath), { recursive: true })
        if (path.resolve(exportedPath).toLowerCase() !== finalPath.toLowerCase()) {
          fs.copyFileSync(exportedPath, finalPath)
        }
      }

      const bytes = fs.statSync(finalPath).size
      const ooxml = format === 'pptx' || format === 'pptx-image' ? inspectPptxArchive(finalPath) : undefined

      return jsonText({
        success: true,
        sessionId,
        format,
        path: finalPath,
        bytes,
        pageCount: expRes.pageCount ?? ooxml?.slideCount ?? null,
        warnings: expRes.warnings || [],
        durationMs: Date.now() - t0,
        ...(expRes.nativeChartsSummary ? { nativeChartsSummary: expRes.nativeChartsSummary } : {}),
        ...(ooxml ? { ooxmlVerification: ooxml } : {})
      })
    }
  })

  // ============================================================================
  // TOOL 10: amy_delete_session
  // ============================================================================
  server.registerTool({
    name: 'amy_delete_session',
    description: 'Delete a presentation session from Amy-PPT (useful for cleaning up temporary draft/test decks).',
    inputSchema: {
      type: 'object',
      required: ['sessionId'],
      properties: {
        sessionId: { type: 'string', description: 'Amy-PPT session ID to delete.' }
      }
    },
    handler: async (args) => {
      const sessionId = typeof args.sessionId === 'string' ? args.sessionId.trim() : ''
      if (!sessionId) return errorResult('`sessionId` is required.')
      const res = await client.invoke('session:delete', sessionId)
      return jsonText({ deleted: true, sessionId, result: res })
    }
  })

  // ============================================================================
  // TOOL 11: amy_search_web_images (Open-License Web Image Search + Safe Download)
  // ============================================================================
  server.registerTool({
    name: 'amy_search_web_images',
    description:
      'Search open-licensed web photography (Openverse + Wikimedia Commons) for slide illustrations, and optionally download a selected HTTPS image safely into a local directory with SSRF private-IP blocking and magic-byte validation.',
    inputSchema: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          description: 'Search keywords (English keywords yield higher open-stock recall, e.g. "humanoid robot factory").'
        },
        orientation: {
          type: 'string',
          enum: ['landscape', 'portrait', 'square', 'any'],
          description: 'Preferred image orientation (default "landscape").'
        },
        strictNoAttribution: {
          type: 'boolean',
          description: 'If true, only return CC0 / Public Domain images requiring zero attribution.'
        },
        limit: {
          type: 'integer',
          minimum: 1,
          maximum: 16,
          description: 'Max candidates to return (default 8).'
        },
        downloadUrl: {
          type: 'string',
          description: 'Optional public HTTPS image URL to safely download and validate locally.'
        },
        outputDir: {
          type: 'string',
          description: 'Destination directory when downloadUrl is provided (defaults to temp dir).'
        },
        fileStem: {
          type: 'string',
          description: 'Optional sanitized filename stem when downloading.'
        }
      }
    },
    handler: async (args) => {
      const downloadUrl = typeof args.downloadUrl === 'string' ? args.downloadUrl.trim() : ''
      if (downloadUrl) {
        const targetDir =
          typeof args.outputDir === 'string' && args.outputDir.trim()
            ? path.resolve(args.outputDir.trim())
            : path.join(getWebExportsRoot(), 'mcp-images')
        if (targetDir.includes('\0')) return errorResult('Invalid outputDir.')
        const downloaded = await downloadPublicImageSafe({
          url: downloadUrl,
          outputDir: targetDir,
          fileStem: typeof args.fileStem === 'string' ? args.fileStem : undefined
        })
        return jsonText({
          downloaded: true,
          ...downloaded,
          nextRecommendedStep:
            'Call amy_crop_image to fit this downloaded image cleanly to your slide slot aspect ratio before embedding.'
        })
      }

      const query = typeof args.query === 'string' ? args.query.trim() : ''
      if (!query) return errorResult('Provide `query` to search or `downloadUrl` to download.')

      const res = await client.invoke<{ candidates?: unknown[] }>('images:searchOpenStock', {
        query,
        orientation: typeof args.orientation === 'string' ? args.orientation : 'landscape',
        strictNoAttribution: Boolean(args.strictNoAttribution),
        limit: Math.max(1, Math.min(16, Number(args.limit) || 8))
      })
      const candidates = Array.isArray(res?.candidates) ? res.candidates : []
      return jsonText({
        query,
        count: candidates.length,
        candidates
      })
    }
  })

  // ============================================================================
  // TOOL 12: amy_crop_image (Smart Saliency / Aspect-Ratio / Panel Cropper)
  // ============================================================================
  server.registerTool({
    name: 'amy_crop_image',
    description:
      'Smart-crop, trim borders, panel-slice (via normalized cropBox), or resize an image to match an exact PPT slide slot aspect ratio with EXIF correction and zero distortion. Optionally copies directly into a session assets/images/ folder.',
    inputSchema: {
      type: 'object',
      required: ['inputPath', 'outputPath'],
      properties: {
        inputPath: { type: 'string', description: 'Absolute path to source PNG/JPG/WebP image.' },
        outputPath: {
          type: 'string',
          description: 'Absolute destination path (must differ from inputPath; source is never overwritten).'
        },
        aspectRatio: {
          type: 'string',
          description: 'Target aspect ratio such as "16:9", "4:3", "1:1", "3:4", "21:9".'
        },
        width: { type: 'integer', minimum: 16, maximum: 4096, description: 'Optional exact output width in px.' },
        height: { type: 'integer', minimum: 16, maximum: 4096, description: 'Optional exact output height in px.' },
        maxWidth: { type: 'integer', minimum: 64, maximum: 4096, description: 'Optional max output width clamp.' },
        focus: {
          type: 'string',
          enum: ['smart', 'center', 'top', 'bottom', 'left', 'right'],
          description: 'Crop anchor strategy (default "smart" — edge saliency focal center).'
        },
        cropBox: {
          type: 'object',
          description: 'Optional normalized region { x, y, width, height } in [0..1] to slice a sub-panel before fitting.',
          properties: {
            x: { type: 'number', minimum: 0, maximum: 0.99 },
            y: { type: 'number', minimum: 0, maximum: 0.99 },
            width: { type: 'number', minimum: 0.01, maximum: 1 },
            height: { type: 'number', minimum: 0.01, maximum: 1 }
          },
          required: ['x', 'y', 'width', 'height']
        },
        autoTrim: { type: 'boolean', description: 'Trim uniform solid margins before cropping.' },
        format: { type: 'string', enum: ['png', 'webp', 'jpeg'], description: 'Output format override.' },
        quality: { type: 'integer', minimum: 50, maximum: 98, description: 'Compression quality for webp/jpeg.' },
        sessionId: {
          type: 'string',
          description: 'Optional Amy-PPT session ID to also copy the cropped image into its assets/images/ folder.'
        }
      }
    },
    handler: async (args) => {
      const inputPath = typeof args.inputPath === 'string' ? args.inputPath.trim() : ''
      const outputPath = typeof args.outputPath === 'string' ? args.outputPath.trim() : ''
      if (!inputPath || !outputPath) {
        return errorResult('Both `inputPath` and `outputPath` are required.')
      }

      let cropBox: { x: number; y: number; width: number; height: number } | undefined
      if (args.cropBox !== undefined) {
        if (!args.cropBox || typeof args.cropBox !== 'object') {
          return errorResult('`cropBox` must be an object with numeric { x, y, width, height }.')
        }
        const rawBox = args.cropBox as Record<string, unknown>
        if (
          typeof rawBox.x !== 'number' ||
          typeof rawBox.y !== 'number' ||
          typeof rawBox.width !== 'number' ||
          typeof rawBox.height !== 'number' ||
          !Number.isFinite(rawBox.x) ||
          !Number.isFinite(rawBox.y) ||
          !Number.isFinite(rawBox.width) ||
          !Number.isFinite(rawBox.height)
        ) {
          return errorResult('`cropBox` requires finite numeric x, y, width, height in [0..1].')
        }
        cropBox = { x: rawBox.x, y: rawBox.y, width: rawBox.width, height: rawBox.height }
      }

      const allowedFocus = new Set<ImageCropFocus>(['smart', 'center', 'top', 'bottom', 'left', 'right'])
      let focus: ImageCropFocus = 'smart'
      if (args.focus !== undefined) {
        if (typeof args.focus !== 'string' || !allowedFocus.has(args.focus as ImageCropFocus)) {
          return errorResult(`Invalid focus "${String(args.focus)}". Allowed: smart, center, top, bottom, left, right.`)
        }
        focus = args.focus as ImageCropFocus
      }

      let format: 'png' | 'webp' | 'jpeg' | undefined
      if (args.format !== undefined) {
        if (args.format !== 'png' && args.format !== 'webp' && args.format !== 'jpeg') {
          return errorResult(`Invalid format "${String(args.format)}". Allowed: png, webp, jpeg.`)
        }
        format = args.format
      }

      const parseStrictNumber = (val: unknown, name: string): number | undefined => {
        if (val === undefined) return undefined
        if (typeof val !== 'number' || !Number.isFinite(val)) {
          throw new Error(`\`${name}\` must be a finite number.`)
        }
        return val
      }

      const result = await cropSlideImage({
        inputPath,
        outputPath,
        aspectRatio: typeof args.aspectRatio === 'string' ? args.aspectRatio : undefined,
        width: parseStrictNumber(args.width, 'width'),
        height: parseStrictNumber(args.height, 'height'),
        maxWidth: parseStrictNumber(args.maxWidth, 'maxWidth'),
        focus,
        cropBox,
        autoTrim: Boolean(args.autoTrim),
        format,
        quality: parseStrictNumber(args.quality, 'quality')
      })

      let sessionRelativePath: string | undefined
      const sessionId = typeof args.sessionId === 'string' ? args.sessionId.trim() : ''
      if (sessionId) {
        const detail = await client.invoke<SessionDetailRecord>('session:get', sessionId)
        const projectDir = detail?.session?.projectDir
        if (!projectDir || !fs.existsSync(projectDir)) {
          return errorResult(`Session "${sessionId}" has no writable project directory.`)
        }
        const imagesDir = path.join(projectDir, 'assets', 'images')
        fs.mkdirSync(imagesDir, { recursive: true })
        const fileName = path.basename(result.outputPath)
        const destPath = path.join(imagesDir, fileName)
        if (path.resolve(result.outputPath).toLowerCase() !== path.resolve(destPath).toLowerCase()) {
          fs.copyFileSync(result.outputPath, destPath)
        }
        sessionRelativePath = `./assets/images/${fileName}`
      }

      return jsonText({
        ...result,
        ...(sessionRelativePath ? { sessionRelativePath } : {})
      })
    }
  })

  // ============================================================================
  // TOOL 13: amy_list_font_schemes (12 Curated Open-Source/Local Font Pairings)
  // ============================================================================
  server.registerTool({
    name: 'amy_list_font_schemes',
    description:
      'List all 12 curated open-source & local font pairing schemes (Noto Sans/Serif SC, ZCOOL XiaoWei, Ma Shan Zheng, HarmonyOS Sans SC, Space Grotesk, Inter, etc.), their host availability, converter capabilities, and 40-style font recommendations.',
    inputSchema: {
      type: 'object',
      properties: {
        styleKey: {
          type: 'string',
          description: 'Optional curated style key to look up its recommended font scheme.'
        }
      }
    },
    handler: async (args) => {
      const [schemesRes, converterInfo] = await Promise.all([
        client.invoke<{ items?: unknown[] }>('fonts:listSchemes').catch(() => ({ items: [] })),
        client.invoke('fonts:converterInfo').catch(() => null)
      ])
      const styleKey = typeof args.styleKey === 'string' ? args.styleKey.trim().toLowerCase() : ''
      const recommendedSchemeId = styleKey
        ? Object.hasOwn(STYLE_RECOMMENDED_FONT_SCHEMES, styleKey)
          ? STYLE_RECOMMENDED_FONT_SCHEMES[styleKey]
          : 'modern-chinese'
        : undefined
      return jsonText({
        schemes: Array.isArray(schemesRes?.items) ? schemesRes.items : [],
        ...(recommendedSchemeId ? { styleKey, recommendedSchemeId } : {}),
        converterCapabilities: converterInfo
      })
    }
  })

  // ============================================================================
  // MCP RESOURCES (4 Core URIs)
  // ============================================================================
  server.registerResource({
    uri: 'amy://guide/design-contract',
    name: 'Amy-PPT Slide Design & PPTX Compatibility Contract',
    description: 'Exact 1600x900 HTML/SVG/Chart.js & Anti-Habit contract for authoring zero-defect slides.',
    mimeType: 'text/markdown',
    reader: () => DESIGN_CONTRACT_MARKDOWN
  })

  server.registerResource({
    uri: 'amy://rules/unified',
    name: 'Amy-PPT Unified Layout & Anti-Habit Rules',
    description: 'Active single-source layout rules and anti-habit guard configuration.',
    mimeType: 'application/json',
    reader: async () => JSON.stringify(await readLayoutRules(client), null, 2)
  })

  server.registerResource({
    uri: 'amy://styles/catalog',
    name: 'Amy-PPT Curated Style Catalog',
    description: 'All 40 curated Pangmen-grade visual styles available in Amy-PPT.',
    mimeType: 'application/json',
    reader: async () => {
      const items = await waitForStylesAvailable(client)
      return JSON.stringify(
        items.map((s) => ({
          id: s.id,
          styleKey: s.styleKey || s.style || s.id,
          label: s.label || s.styleKey || s.id,
          category: s.category || '',
          description: s.description || ''
        })),
        null,
        2
      )
    }
  })

  server.registerResource({
    uri: 'amy://sessions/list',
    name: 'Amy-PPT Sessions Directory',
    description: 'Current list of presentation sessions in Amy-PPT Web Studio.',
    mimeType: 'application/json',
    reader: async () => {
      const list = await client.invoke<SessionListRecord[]>('session:list')
      return JSON.stringify(list || [], null, 2)
    }
  })

  // ============================================================================
  // MCP PROMPTS (3 Reusable High-Craft Workflows)
  // ============================================================================
  server.registerPrompt({
    name: 'design-custom-ppt',
    description:
      'High-craft Agent-co-authored PPT workflow (Astra/Claude/GLM mode): design custom slides -> enforce Amy-PPT anti-habit rules -> visual Chromium QA -> patch -> export editable .pptx.',
    arguments: [
      { name: 'topic', description: 'Presentation topic or theme.', required: true },
      { name: 'pageCount', description: 'Number of slides (default 8).', required: false },
      { name: 'styleDirection', description: 'Desired visual aesthetic (e.g., Minecraft voxel, Swiss editorial, Apple keynote).', required: false }
    ],
    render: (args) => {
      const topic = args.topic || 'Untitled Presentation'
      const pageCount = args.pageCount || '8'
      const styleDirection = args.styleDirection || 'Editorial modern high-contrast'
      return {
        description: `Co-design and produce a ${pageCount}-slide presentation on "${topic}" via Amy-PPT MCP.`,
        messages: [
          {
            role: 'user',
            content: {
              type: 'text',
              text: [
                `Please build a ${pageCount}-slide 16:9 presentation on "${topic}" in "${styleDirection}" style using Amy-PPT MCP:`,
                '1. First read `amy://guide/design-contract` and call `amy_rules({ action: "get" })` so every slide obeys Amy-PPT Unified Anti-Habit Rules (zero footnotes/page numbers/eyebrows/content-page title subtexts, zero Emoji, body >=18px, crisp inline SVG icons, Chart.js for data).',
                '2. Plan a varied, non-repeating slide rhythm (Cover, KPI/Chart, Framework, Diagram, Deep Dive, Summary/Ending) and call `amy_create_custom_deck`.',
                '3. Call `amy_render_preview({ sessionId, includeImages: true })` to inspect EVERY slide visually in real Chromium and check DOM overflow/font/anti-habit audit.',
                '4. Fix any visual or alignment imperfection via `amy_update_slide` and re-verify until all slides report `clean: true`.',
                '5. Export the final natively editable PowerPoint via `amy_export_deck({ sessionId, format: "pptx" })` and return both the `.pptx` path and the live Amy-PPT Web Studio URL.'
              ].join('\n')
            }
          }
        ]
      }
    }
  })

  server.registerPrompt({
    name: 'visual-audit-deck',
    description:
      'Visually audit an existing Amy-PPT session with real Chromium screenshots and fix any layout/overflow/anti-habit defects.',
    arguments: [{ name: 'sessionId', description: 'Existing Amy-PPT session ID.', required: true }],
    render: (args) => ({
      description: `Visual QA audit for Amy-PPT session ${args.sessionId || '<sessionId>'}.`,
      messages: [
        {
          role: 'user',
          content: {
            type: 'text',
            text: [
              `Please perform a strict visual QA audit on Amy-PPT session "${args.sessionId || ''}" :`,
              '1. Call `amy_render_preview({ sessionId, includeImages: true })` to capture real Chromium screenshots and DOM audit metrics for every slide.',
              '2. Inspect each image for overflow, text clipping, orphan lines, contrast issues, broken alignments, or anti-habit violations.',
              '3. Patch any defective slide with `amy_update_slide` and re-render until every slide is visually clean.'
            ].join('\n')
          }
        }
      ]
    })
  })

  server.registerPrompt({
    name: 'multi-agent-ppt-pipeline',
    description:
      'Full Multi-Agent Orchestration Blueprint (Research + Web/AI Image Gen + Smart Crop + Custom Deck Build + Multimodal Chromium QA by GLM/Astra/Subagent + Editable PPTX Export).',
    arguments: [
      { name: 'topic', description: 'Presentation topic.', required: true },
      { name: 'paletteDirection', description: 'Color & visual theme (e.g., Electric Sapphire Blue).', required: false },
      { name: 'pageCount', description: 'Number of slides (default 8).', required: false }
    ],
    render: (args) => {
      const topic = args.topic || 'Embodied AI'
      const palette = args.paletteDirection || 'Deep Electric Sapphire Blue'
      const pageCount = args.pageCount || '8'
      return {
        description: `Orchestrate a multi-agent ${pageCount}-slide "${topic}" deck (${palette}) end-to-end via Amy-PPT MCP.`,
        messages: [
          {
            role: 'user',
            content: {
              type: 'text',
              text: [
                `Run the full Amy-PPT Multi-Agent Production Pipeline for "${topic}" (${pageCount} slides, aesthetic: "${palette}"):`,
                'Stage 1 [Research & Typography]: Gather up-to-date factual data; read `amy://guide/design-contract`, call `amy_rules({ action: "get" })`, and call `amy_list_font_schemes()` to select a 100%-available open-source/local pairing.',
                'Stage 2 [Visual Asset Sourcing & Smart Cropping]: Generate bespoke hero/concept visuals (or call `amy_search_web_images` to fetch open-licensed photos), then run `amy_crop_image` on EVERY image to match exact slide-slot aspect ratios (zero distortion, zero source overwrite).',
                'Stage 3 [Co-Design & Build]: Author differentiated, non-repeating 1600×900 slides (HUD corner brackets, Chart.js gradient charts, clean tables, inline SVG diagrams, cropped studio visuals) and pack them with `amy_create_custom_deck({ title, slides, assets })`.',
                'Stage 4 [Multimodal Multi-Agent Visual QA]: Call `amy_render_preview({ sessionId, includeImages: true })` to capture real Chromium PNGs + overflow/font/distortion/anti-habit audit; dispatch parallel reviewers (e.g., GLM + Astra + Strict QA Subagent) to critique every slide image, patch defects via `amy_update_slide`, and re-render until `allClean === true`.',
                'Stage 5 [Export & Verify]: Export editable PowerPoint via `amy_export_deck({ sessionId, format: "pptx" })` and inspect `ooxmlVerification` + `warnings`.'
              ].join('\n')
            }
          }
        ]
      }
    }
  })

  // ============================================================================
  // DESIGNER DISTILLATION CAPABILITIES (+5 Tools, +3 Resources, +1 Prompt)
  // ============================================================================
  // 为每个 MCP Server 实例分配独立受管资产作用域（目录 + sessionKey 双重隔离），防止跨会话引用或覆盖。
  const mcpAssetScope = `mcp-${nanoid(12)}`
  const mcpAssetWorkDir = path.join(os.tmpdir(), 'amy-ppt-designer-assets', mcpAssetScope)

  registerDesignerMcpCapabilities(server, client, {
    listDesignerSkills: () => listDesignerSkills(),
    getDesignerSkill: (designerId) => {
      try {
        return getDesignerSkill(designerId)
      } catch {
        return null
      }
    },
    listRegisteredAssets: () => listRegisteredAssets(mcpAssetScope, mcpAssetWorkDir),
    getRegisteredAsset: (assetId) =>
      getRegisteredAsset(assetId, mcpAssetWorkDir, mcpAssetScope),
    registerDesignAsset: (input) =>
      registerDesignAsset({
        id: input.id,
        role: input.role,
        source: input.source ?? 'local',
        localPath: input.filePath,
        sourceUrl: input.sourceUrl,
        rightsStatus: input.rightsStatus,
        sessionKey: mcpAssetScope,
        workDir: mcpAssetWorkDir
      }),
    compileDesignerDeck: (bundle, input, assets) => compileDesignerDeck(bundle, input, assets),
    checkCustomSlideQuality: async (input) => {
      const layoutRules = input.layoutRules ?? (await readLayoutRules(client))
      const report = checkCustomSlideQuality({
        pageNumber: input.pageNumber,
        title: input.title,
        html: input.html,
        slideSize: input.slideSize,
        layoutRules,
        layoutIntent: input.layoutIntent,
        designerContext: {
          designerId: input.designerId,
          designerPolicy: input.designerPolicy,
          designerPageRole: input.designerPageRole,
          designerSlots: input.designerSlots
        }
      })
      return {
        ...report,
        qualityStatus: report.passed ? 'passed' : 'failed'
      }
    },
    importCompiledDeck: async ({ title, slideSize, slides, assets }) => {
      const imported = await importWrappedDeckZip({
        title,
        slideSize,
        slides,
        assets
      })
      return {
        sessionId: imported.sessionId,
        previewUrl: imported.webUrl,
        warnings: imported.warnings
      }
    }
  })

  return server
}

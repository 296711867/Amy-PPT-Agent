import { useEffect, useMemo, useState } from 'react'
import { Check, Copy, Plug, RefreshCw, Terminal, Globe } from 'lucide-react'
import { Button } from '../ui/Button'
import { Card, CardContent, CardHeader, CardTitle } from '../ui/Card'

interface McpStatusInfo {
  ok: boolean
  name?: string
  version?: string
  protocolVersion?: string
  transport?: string
  tools?: string[]
  resources?: string[]
  prompts?: string[]
  error?: string
}

interface McpSettingsTabProps {
  lang: 'zh' | 'en'
}

const TOOL_DESCRIPTIONS: Record<string, { zh: string; en: string }> = {
  amy_list_styles: { zh: '浏览、检索或按主题智能推荐 40 套精选风格', en: 'Browse, search, or auto-recommend 40 curated styles' },
  amy_rules: { zh: '读取或修改全局防陋习与版式规则（SSOT）', en: 'Read or patch unified anti-habit layout rules' },
  amy_list_sessions: { zh: '列出全部演示项目或查看单项目页列表', en: 'List sessions or inspect full page list' },
  amy_generate_deck: { zh: '调用内置模型一键自主生成整套 PPT', en: 'Autonomously generate a full deck via configured LLM' },
  amy_generation_status: { zh: '查询生成进度、页面状态或重试失败单页', en: 'Poll progress, inspect pages, or retry a single slide' },
  amy_create_custom_deck: { zh: '由外部 AI 直接编排自定义 HTML/SVG/图表页并入库', en: 'Create live editable decks from custom Agent-authored HTML/SVG/Chart slides' },
  amy_update_slide: { zh: '按页码精准替换并校验单页内容', en: 'Surgically update & validate an individual slide' },
  amy_render_preview: { zh: '真实 Chromium 截图 + 溢出/字号/防陋习巡检（支持返回 PNG）', en: 'Headless Chromium PNG render + DOM/anti-habit audit' },
  amy_export_deck: { zh: '导出可编辑 .pptx / 图片 .pptx / .pdf / 离线 HTML .zip', en: 'Export editable .pptx, image .pptx, .pdf, or offline HTML .zip' },
  amy_delete_session: { zh: '清理临时草稿或测试演示会话', en: 'Delete a draft or temporary presentation session' }
}

export function McpSettingsTab({ lang }: McpSettingsTabProps): React.JSX.Element {
  const isZh = lang === 'zh'
  const [status, setStatus] = useState<McpStatusInfo | null>(null)
  const [loading, setLoading] = useState(false)
  const [mode, setMode] = useState<'http' | 'stdio'>('http')
  const [copiedKey, setCopiedKey] = useState<string | null>(null)
  const [copyFeedbackError, setCopyFeedbackError] = useState<string | null>(null)

  const backendOrigin = useMemo(() => {
    if (typeof window !== 'undefined' && window.location?.origin) {
      // In Vite dev mode (port 5178), external MCP clients should point directly to the API server (3210).
      if (window.location.port === '5178') {
        return `${window.location.protocol}//${window.location.hostname}:3210`
      }
      return window.location.origin
    }
    return 'http://127.0.0.1:3210'
  }, [])
  const httpEndpoint = `${backendOrigin}/mcp`

  const fetchStatus = async (signal?: AbortSignal): Promise<void> => {
    setLoading(true)
    try {
      const res = await fetch('/mcp', {
        headers: { Accept: 'application/json' },
        signal
      })
      if (signal?.aborted) return
      if (!res.ok) {
        setStatus({ ok: false, error: `HTTP ${res.status}` })
      } else {
        const data = (await res.json()) as McpStatusInfo
        if (!signal?.aborted) setStatus(data)
      }
    } catch (err) {
      if (signal?.aborted) return
      setStatus({ ok: false, error: err instanceof Error ? err.message : String(err) })
    } finally {
      if (!signal?.aborted) setLoading(false)
    }
  }

  useEffect(() => {
    const controller = new AbortController()
    void fetchStatus(controller.signal)
    return () => controller.abort()
  }, [])

  const httpConfigSnippet = useMemo(
    () =>
      JSON.stringify(
        {
          mcpServers: {
            'amy-ppt': {
              url: httpEndpoint
            }
          }
        },
        null,
        2
      ),
    [httpEndpoint]
  )

  const stdioConfigSnippet = useMemo(
    () =>
      JSON.stringify(
        {
          mcpServers: {
            'amy-ppt': {
              command: 'node',
              args: ['<PATH_TO_AMY_PPT>/dist/server/mcp.mjs'],
              env: {
                AMY_PPT_URL: backendOrigin
              }
            }
          }
        },
        null,
        2
      ),
    [backendOrigin]
  )

  const activeSnippet = mode === 'http' ? httpConfigSnippet : stdioConfigSnippet

  const handleCopy = async (key: string, text: string): Promise<void> => {
    setCopyFeedbackError(null)
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text)
      } else {
        const textarea = document.createElement('textarea')
        textarea.value = text
        textarea.style.position = 'fixed'
        textarea.style.opacity = '0'
        document.body.appendChild(textarea)
        textarea.select()
        const ok = document.execCommand('copy')
        document.body.removeChild(textarea)
        if (!ok) throw new Error('copy-unavailable')
      }
      setCopiedKey(key)
      setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 1800)
    } catch {
      setCopyFeedbackError(
        isZh ? '剪贴板不可用，请手动选中下方 JSON 复制。' : 'Clipboard unavailable. Please copy the JSON below manually.'
      )
    }
  }

  const tools = status?.tools || Object.keys(TOOL_DESCRIPTIONS)

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="flex flex-row items-center justify-between gap-3 p-5 pb-3">
          <div className="flex items-center gap-2.5">
            <Plug className="h-4 w-4 text-primary" />
            <CardTitle className="text-base">
              {isZh ? 'MCP 服务接入（让外部 AI 协作制作 PPT）' : 'MCP Server Integration'}
            </CardTitle>
          </div>
          <div className="flex items-center gap-2">
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium ${
                status?.ok
                  ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300'
                  : 'bg-amber-500/12 text-amber-700 dark:text-amber-300'
              }`}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${status?.ok ? 'bg-emerald-500' : 'bg-amber-500'}`}
              />
              {status?.ok
                ? isZh
                  ? `在线 · ${status.tools?.length ?? 10} 工具`
                  : `Online · ${status.tools?.length ?? 10} tools`
                : status?.error
                  ? isZh
                    ? `离线 (${status.error})`
                    : `Offline (${status.error})`
                  : isZh
                    ? '检测中'
                    : 'Checking'}
            </span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-7 px-2.5 text-xs"
              disabled={loading}
              onClick={() => void fetchStatus()}
            >
              <RefreshCw className={`mr-1 h-3 w-3 ${loading ? 'animate-spin' : ''}`} />
              {isZh ? '刷新' : 'Refresh'}
            </Button>
          </div>
        </CardHeader>

        <CardContent className="space-y-4 p-5 pt-0">
          <p className="text-xs leading-relaxed text-muted-foreground">
            {isZh
              ? '内置原生 Model Context Protocol（MCP）服务端，支持 Claude Desktop、Claude Code、Cursor、Antigravity、Codex/Astra、ZCode/GLM、Windsurf、Cline 等外部 AI 代理直接调用 Amy-PPT 规划、生成、自定义精修页面、Chromium 实机截图视觉审查与导出可编辑 .pptx。'
              : 'Built-in Model Context Protocol (MCP) server allowing Claude Desktop, Claude Code, Cursor, Antigravity, Codex/Astra, ZCode/GLM, Windsurf, and Cline agents to generate, co-author, visually verify in Chromium, and export editable .pptx decks.'}
          </p>
          {copyFeedbackError && (
            <p className="text-xs text-amber-600 dark:text-amber-400">{copyFeedbackError}</p>
          )}

          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant={mode === 'http' ? 'default' : 'outline'}
              className="h-8 gap-1.5 text-xs"
              onClick={() => setMode('http')}
            >
              <Globe className="h-3.5 w-3.5" />
              {isZh ? 'Streamable HTTP（推荐）' : 'Streamable HTTP'}
            </Button>
            <Button
              type="button"
              size="sm"
              variant={mode === 'stdio' ? 'default' : 'outline'}
              className="h-8 gap-1.5 text-xs"
              onClick={() => setMode('stdio')}
            >
              <Terminal className="h-3.5 w-3.5" />
              {isZh ? 'Stdio CLI（支持自动拉起服务）' : 'Stdio CLI (Auto-Start)'}
            </Button>
          </div>

          <div className="rounded-xl border border-border/80 bg-muted/40 p-3.5">
            <div className="mb-2 flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-foreground">
                {mode === 'http'
                  ? isZh
                    ? `HTTP 端点：${httpEndpoint}`
                    : `Endpoint: ${httpEndpoint}`
                  : isZh
                    ? 'Stdio 命令行配置（将路径替换为本机仓库目录）'
                    : 'Stdio CLI Config (replace with local repo path)'}
              </span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-7 gap-1 px-2.5 text-xs"
                onClick={() => void handleCopy(mode, activeSnippet)}
              >
                {copiedKey === mode ? (
                  <>
                    <Check className="h-3 w-3 text-emerald-600" />
                    {isZh ? '已复制' : 'Copied'}
                  </>
                ) : (
                  <>
                    <Copy className="h-3 w-3" />
                    {isZh ? '复制配置' : 'Copy JSON'}
                  </>
                )}
              </Button>
            </div>
            <pre className="overflow-x-auto rounded-lg bg-background/90 p-3 font-mono text-[12px] leading-relaxed text-foreground">
              {activeSnippet}
            </pre>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="p-5 pb-3">
          <CardTitle className="text-base">
            {isZh ? '已暴露的 MCP 工具能力（10 项核心工具）' : 'Available MCP Tools'}
          </CardTitle>
        </CardHeader>
        <CardContent className="p-5 pt-0">
          <div className="grid gap-2 sm:grid-cols-2">
            {tools.map((name) => {
              const desc = TOOL_DESCRIPTIONS[name]
              return (
                <div
                  key={name}
                  className="rounded-lg border border-border/70 bg-background/60 px-3 py-2.5"
                >
                  <div className="font-mono text-xs font-semibold text-primary">{name}</div>
                  <div className="mt-1 text-xs leading-relaxed text-muted-foreground">
                    {desc ? (isZh ? desc.zh : desc.en) : name}
                  </div>
                </div>
              )
            })}
          </div>
        </CardContent>
      </Card>
    </div>
  )
}

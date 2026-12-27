# Amy-PPT Native MCP Server (`amy-ppt-mcp`)

Amy-PPT Web 2.0 内置原生 **Model Context Protocol (MCP)** 服务端，支持 **Claude Desktop、Claude Code、Cursor、Antigravity、Codex/Astra、ZCode/GLM、Windsurf、Cline** 等任意 MCP 客户端直接协同创作、实机视觉审查并导出可编辑 `.pptx`。

## 两种传输方式

### 1. Streamable HTTP（推荐，零子进程开销）

随 `pnpm start` 自动挂载在主服务的 `/mcp` 端点（默认 `http://127.0.0.1:3210/mcp`，仅允许本机 Origin 防 DNS 重绑定）：

```json
{
  "mcpServers": {
    "amy-ppt": {
      "url": "http://127.0.0.1:3210/mcp"
    }
  }
}
```

### 2. Stdio CLI（通用兼容，支持自动拉起后台服务）

适用于 Claude Desktop、Antigravity、Codex、ZCode 等标准 Stdio MCP 宿主。如果本地 `AMY_PPT_URL` 尚未启动，MCP 进程会自动拉起 `dist/server/index.mjs`，并在断开时自动回收：

```json
{
  "mcpServers": {
    "amy-ppt": {
      "command": "node",
      "args": ["C:/path/to/Amy-PPT-Agent-main/dist/server/mcp.mjs"],
      "env": {
        "AMY_PPT_URL": "http://127.0.0.1:3210"
      }
    }
  }
}
```

> 首次使用前请先在仓库根目录执行 `pnpm run build` 生成 `dist/server/mcp.mjs` 与 `dist/server/index.mjs`。

---

## 两种 AI 协作制片模式

### 模式 A：一键托管生成（调用 Amy-PPT 内置模型链路）
1. `amy_list_styles({ topic })` — 自动匹配 40 套精选风格
2. `amy_generate_deck({ topic, brief, pageCount, styleKey, wait: true })` — 自动走完规划、并发生成与质量门禁
3. `amy_generation_status({ sessionId, retryPageId? })` — 查询进度或原位重试失败单页
4. `amy_export_deck({ sessionId, format: "pptx" })` — 导出可编辑 `.pptx`

### 模式 B：高定共创 + 多模态视觉 QA（Astra / Claude / GLM 协同模式）
1. 读取资源 `amy://guide/design-contract` 与 `amy_rules({ action: "get" })`
2. 外部强模型直接编写高定 HTML/SVG/Chart.js 页面数组，调用 `amy_create_custom_deck` — 自动包裹 `1600×900` 官方页面壳、强制执行 Amy-PPT 全局防陋习门禁，并作为可编辑项目导入 Web 工作台
3. 调用 `amy_render_preview({ sessionId, includeImages: true })` — 启动真实无头 Chromium 渲染每一页，返回溢出/字号/底部小字/报错巡检报告与原生 `image/png` 视觉块供多模态模型逐页挑刺
4. 调用 `amy_update_slide({ sessionId, pageNumber, html })` 精准修补瑕疵页
5. 调用 `amy_export_deck({ sessionId, format: "pptx", outputPath })` 导出原生可编辑 `.pptx` 并附带 OOXML 结构校验

---

## 暴露原语清单

- **10 项核心 Tools**：`amy_list_styles`、`amy_rules`、`amy_list_sessions`、`amy_generate_deck`、`amy_generation_status`、`amy_create_custom_deck`、`amy_update_slide`、`amy_render_preview`、`amy_export_deck`、`amy_delete_session`
- **4 项 Resources**：`amy://guide/design-contract`、`amy://rules/unified`、`amy://styles/catalog`、`amy://sessions/list`
- **2 项 Prompts**：`design-custom-ppt`、`visual-audit-deck`

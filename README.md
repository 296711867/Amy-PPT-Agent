<div align="center">
  <img src="docs/assets/amy-ppt-brand.svg" alt="Amy-PPT" width="720" />

# Amy-PPT Web 2.0

**纯 Web 架构 · 极简一键创作 · 40 套旁门级精选风格 · 全局统一「PPT 陋习清零」规则引擎 · 原生 MCP 协作**

[快速开始](#本地开发与运行) · [MCP 接入](./docs/MCP.md) · [统一创作规则](#统一创作规则与-ppt-陋习清零) · [项目结构](./PROJECT_STRUCTURE.md) · [更新记录](./CHANGELOG.md)

</div>

Amy-PPT 2.0 全面舍弃桌面端 Electron，重构为**纯 Web 双源隔离架构（Node 22 + Vite + React 19）**。采用极简现代 SaaS 创作工作台布局与统一暖杏珊瑚视觉语言，融合 `oh-my-ppt` 3.2 风格库与 PDF 本地解析能力，并重构全局单一真相源（SSOT）规则体系，彻底消除「各种底部小字」「标题下乱加小字/英文副标」「眉标标签」等 AI PPT 常见陋习。

## 核心进化（v2.0.0 Web Edition）

- **100% 纯 Web 双源安全架构**：
  - 彻底移除 Electron、`electron-builder`、`electron-vite` 与 `<webview>`。
  - 主应用服务（`127.0.0.1:3210`）提供 HTTP RPC、SSE 事件流、文件上传与短时下载凭证；独立预览源（`127.0.0.1:3211`）隔离渲染幻灯片 `<iframe>` 并通过类型化 `postMessage` 协议驱动可视化编辑器。
  - 无头渲染（PDF/PNG/视频/PPTX 导出与缩略图/渲染验收）基于 `playwright-core` 复用本机 Chrome/Edge 单例连接池。
  - 本地敏感凭据升级为 AES-256-GCM（`enc:v2:`）加密存储。
- **极简一键创作体验**：
  - 首页居中单卡双标签（`快速生成 PPT` / `PPT 美化 / 导入`）：一句话主题、粘贴正文或拖入 PDF/Word/Markdown/图片即可直出，底部仅保留「设计风格」「轻量设置」「开始制作 PPT」三项控制。
  - 内置 **40 套旁门级精选设计风格**（全部重构多页预览并服从统一规则），支持画廊预览、导入企业 PPTX 模板、以及 **智能风格推荐**。
  - **内置原生 MCP Server（Streamable HTTP `/mcp` + Stdio CLI）**：支持 Claude Desktop、Cursor、Antigravity、Codex/Astra、ZCode/GLM 直接调用 10 项核心工具实现自主生成、高定共创、Chromium 实机截图视觉审查、单页精修与可编辑 `.pptx` 导出，详见 [MCP 接入指南](./docs/MCP.md)。
  - 完整保留可视化元素编辑、网格浏览、版本历史、AI 美化、整套换风格与多格式导出（可编辑 PPTX、PDF、PNG、长图、视频、独立 HTML 包）。
- **统一创作规则与 PPT 陋习清零**：
  - 所有规则统一收敛至单一配置中心（独立一级页面 `/rules`，与系统设置共用同一份真相源 `src/shared/layout-rules.ts` v4）。
  - 一次设置，自动贯穿**大纲规划、设计契约、单页生成、失败重试、新增页、整套改稿、AI 美化、风格切换、AI 策划对话及 MCP 外部共创**全链路，全部 40 套风格与 10 套系统技能已剥离冲突规则并统一服从全局规则。
  - 默认全开 **7 项 PPT 陋习硬门禁**（提示词 + 静态 DOM 门禁 + 渲染字号核验三重强制）：
    1. **彻底禁止各种底部小字**（页脚条、版权/汇报人/日期、右下角页码、底部来源/脚注、免责声明）
    2. **禁止主标题下加小字/副标题**（常规内容页主标题下禁加副标题、英文翻译、导语灰字）
    3. **禁止标题上方眉标/英文小标签**（如 `PART 01`、`OVERVIEW`、`SECTION 02`）
    4. **禁止模块标题下加微缩副标**
    5. **禁止底部硬塞总结横条**
    6. **禁止伪网页控件与装饰噪音**（假导航/按钮/胶囊堆砌、Emoji 充当图标）
    7. **封死 12px 辅助小字后门**（全页严格遵守正文 ≥18px / 标题 ≥24px 下限）

## 技术栈

- **服务端**：Node.js 22+ · HTTP/SSE RPC Bus · `playwright-core` · `unpdf` · SQLite / libSQL + Drizzle ORM
- **前端**：React 19 · TypeScript · Vite 7 · Tailwind CSS v4 · Zustand · React Router 7
- **Agent 与导出**：LangChain + DeepAgents · `@arcsin1/html2pptx@0.2.1` · `@arcsin1/presentation-editor-runtime@0.0.8` · Chart.js
- **测试**：Vitest + happy-dom

## 本地开发与运行

环境要求：Node.js 20/22+、pnpm 10.10.0、本机已安装 Chrome 或 Edge 浏览器。

```bash
pnpm install
# 开发模式（前端 http://localhost:5178 + 后端 API :3210 + 独立预览源 :3211）
pnpm dev

# 生产构建与启动（访问 http://127.0.0.1:3210，同时开放 HTTP MCP：http://127.0.0.1:3210/mcp）
pnpm run build
pnpm start

# 或作为 Stdio MCP Server 启动（详见 docs/MCP.md）
pnpm run mcp
```

验证命令：

```bash
pnpm run typecheck
pnpm test
pnpm run build
```

## 模型配置

打开浏览器访问应用后，点击右上角模型胶囊或进入「系统设置 → 模型配置」，添加并启用您的文本模型（支持 OpenAI / Responses / Anthropic / Gemini / 智谱 / DeepSeek / Kimi）。

> 若从旧版桌面端迁移历史 SQLite 数据库，原有 Electron 加密的旧 API Key（`enc:v1:`）需在设置中重新输入一次以升级为 Web AES-256-GCM（`enc:v2:`）加密存储；所有历史会话与项目文件完全保留。

## 项目结构

```text
src/server/     纯 Web Node 服务层（双源 HTTP/SSE、原生 MCP Server、安全挂载、Playwright 渲染池、AES-256-GCM 凭据）
src/main/       Agent 运行时、生成/编辑/美化链路、SQLite 持久化、PDF/DOCX/PPTX 导入导出、质量门禁
src/renderer/   React 19 Web SPA（极简首页、统一规则中心 /rules、40 套精选风格库、MCP 接入面板、可视化编辑器）
src/shared/     前后端共享协议与统一规则单一真相源（layout-rules.ts v4、preview-protocol.ts）
resources/      40 套旁门级精选内置风格、10 套系统 Skills（v3.0.0）、字体与运行时资源
tests/unit/     Vitest 单元测试与规则审计回归套件
```

## License

Amy-PPT 是基于 [arcsin1/oh-my-ppt](https://github.com/arcsin1/oh-my-ppt) 的二次开发项目，采用 Apache License 2.0 协议，详见 [LICENSE](./LICENSE) 与 [NOTICE](./NOTICE)。

# Amy-PPT Native MCP Server (`amy-ppt-mcp`)

Amy-PPT Web 2.0 内置原生 **Model Context Protocol (MCP)** 服务端，支持 **Claude Desktop、Claude Code、Cursor、Antigravity、Codex/Astra、ZCode/GLM、Windsurf、Cline** 等任意 MCP 客户端直接完成**开源搜图 → 智能裁图 → 字体搭配 → 高定建稿 → Chromium 实机视觉质检 → 多模型迭代精修 → 原生可编辑 `.pptx` 导出**全链路制片。

---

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

## 四种 AI 协作制片模式

### 模式 A：一键托管生成（调用 Amy-PPT 内置模型链路）
1. `amy_list_styles({ topic })` — 自动匹配 56 套精选风格
2. `amy_list_font_schemes({ styleKey })` — 查询该风格推荐的开源字体搭配
3. `amy_generate_deck({ topic, brief, pageCount, styleKey, wait: true })` — 自动走完规划、并发生成与防陋习门禁
4. `amy_generation_status({ sessionId, retryPageId? })` — 查询进度或原位重试失败单页
5. `amy_export_deck({ sessionId, format: "pptx" })` — 导出原生可编辑 `.pptx`

### 模式 B：高定共创 + 实机视觉 QA（单 Agent / 外部强模型模式）
1. 读取资源 `amy://guide/design-contract` 与 `amy_rules({ action: "get" })`
2. 外部强模型直接编写高定 HTML/SVG/Chart.js 页面数组，调用 `amy_create_custom_deck`（支持通过 `assets` 自动打包本地高定配图至 `assets/images/`），强制通过 Amy-PPT 全局防陋习门禁并导入 Web 工作台
3. 调用 `amy_render_preview({ sessionId, includeImages: true })` — 启动真实无头 Chromium 渲染每一页，自动巡检 **DOM 溢出、最小字号、底部小字、图片破损、图像拉伸失真（`distortedImages`）、过度裁切（`clippedImages`）、中文孤字换行（`orphanLines`）、Emoji 与控制台报错**，并返回原生 `image/png` 视觉块供多模态模型逐页挑刺
4. 调用 `amy_update_slide({ sessionId, pageNumber, html })` 精准修补瑕疵页
5. 调用 `amy_export_deck({ sessionId, format: "pptx", outputPath })` 导出原生可编辑 `.pptx` 并附带 OOXML 幻灯片数与可编辑文本 Run 校验

### 模式 C：多 Agent 协同制片编排（`multi-agent-ppt-pipeline`）
内置标准多 Agent 编排提示模板，适合 **主控编排 Agent + 联网调研/架构设计 Agent（如 Astra）+ 生图/搜图裁图工具 + 多模态审校 Agent（如 GLM / 严格只读子代理）** 协作：
1. **调研与蓝图**：联网核查事实与统计口径，读取 `amy://guide/design-contract` 与 `amy_list_font_schemes` 锁定视觉语言与字体方案
2. **素材准备与智能裁图**：
   - 使用 `amy_search_web_images` 检索 Openverse / Wikimedia 开源授权图库并安全下载（内置全量 IPv4/IPv6 私有段拦截 + DNS 钉死防重绑定 + 10MB 流式截断 + 图像魔数校验），或配合外部 AI 生图产出定制主视觉
   - 使用 `amy_crop_image` 调用内置 Pillow Worker（`resources/scripts/image-crop.py`）执行 EXIF 自动矫正、显著性智能裁图（`focus: "smart"`）、归一化 `cropBox` 多图分切与无损缩放，确保与幻灯片槽位比例严丝合缝
3. **建稿打包**：通过 `amy_create_custom_deck({ title, slides, assets })` 一次性打包所有本地素材（强制文件名白名单、非软链、≤15MB 与图像魔数校验）
4. **实机渲染 + 多模型交叉视觉 QA**：调用 `amy_render_preview` 生成 1600×900 真实截图与结构化质检报告，分发给多模态审查模型挑出图表刻度、零轴基准、孤字换行、图片接缝与数据诚实度缺陷
5. **迭代精修 + 双轨交付**：通过 `amy_update_slide` 返工至全页 `allClean: true` 且 `orphanLines = 0`，最后导出可编辑 `.pptx` 与独立离线 HTML 演示包

### 模式 D：设计师风格蒸馏与八阶段双轨制片（`amy_designer_workflow`）
面向游戏/二次元/品牌二创的高一致性制片流水线，完整操作规范见 [`docs/DESIGNER-WORKFLOW.md`](./DESIGNER-WORKFLOW.md)（与 MCP 资源 `amy://designers/workflow` 单一真相源同步），设计师蒸馏架构见 [`docs/DESIGNER-DISTILLATION.md`](./DESIGNER-DISTILLATION.md)，真实案例复盘见 [`docs/design/designer-workflow-case-study.md`](./design/designer-workflow-case-study.md)：
1. **需求确认与加载设计师**：调用 `amy_list_designer_skills` 与 `amy_get_designer_skill({ designerId: "dianshi-qwq", includePrompts: true })`，读取 `SKILL.md`、DNA、Policy、5 套 UI 家族、12 套原型及多图生底图配方
2. **官方视觉与三层字体取证（可选）**：调用 `amy_extract_web_assets({ url, mode: "browser", downloadTop: 6, captureScreenshot: true, includeScreenshotImage: true })` 在严格 SSRF 钉死沙箱内提取主视觉图、Logo、色板、截图与三层 `fontEvidence`（`declared` / `loaded` / `rendered`），遇登录/验证码墙立即停止
3. **内容蓝图、双轨选择与专属字体准备**：确定整稿文案与每页计划字段，根据复杂度在轨道 A（`archetype`）与轨道 B（`custom`）之间选轨；需要项目专属双字重字体时运行 `python scripts/designer-workflow/cli.py fonts` 生成覆盖 GB2312 + 全稿字符的静态 Regular 400 / Bold 700 TrueType 字体并校验 `fsType=0`
4. **素材预处理**：按槽位比例用 `amy_crop_image` 裁图，结合多图参考配方生成无字干净底图；手绘不规则相框运行 `cli.py frame` 执行真实 Alpha BFS 内窗合成；复杂装饰 SVG 按需运行 `cli.py svg` 执行 3× 透明 PNG 预光栅化
5. **受管资产登记与双轨建稿**：调用 `amy_register_design_assets` 校验 SHA-256 / Alpha / `contentBox`，随后按轨道调用 `amy_compose_designer_deck`（轨道 A）或 `amy_create_custom_deck`（轨道 B，`validateQuality: true` + 可选 `fonts` 打包），双轨均强制 `qualityStatus === "passed"` 方可放行
6. **Chromium 全页预览与精修**：分批调用 `amy_render_preview({ sessionId, includeImages: true })` 逐页核查溢出、失真、孤字、人物保护区与视觉节奏，按需返工
7. **原生 PPTX 导出与结构核验**：调用 `amy_export_deck({ sessionId, format: "pptx" })`，核验 `ooxmlVerification`（页数、原生可编辑文字 Run、`embeddedFonts` 字重槽位、`usedTypefaces` 与 0 警告）
8. **PowerPoint 实机验收与诚实交付**：运行 `python scripts/designer-workflow/cli.py verify --delivery final` 执行 Windows PowerPoint 1600×900 回渲对照、无预装环境新增汉字编辑保存复开与局部 ROI 像素对比，按 `passed | failed | not_run` 诚实报告验收状态

---

## 完整原语清单（18 Tools · 8 Resources · 4 Prompts）

### 18 项核心 Tools

| 工具名 | 作用 | 关键能力与安全护栏 |
|---|---|---|
| `amy_list_styles` | 浏览与推荐设计风格 | 56 套精选风格 + 基于主题的智能推荐 |
| `amy_list_font_schemes` | 查询开源字体预设与转换器 | 12 套精选字体方案、本机可用性、风格映射与 WOFF2/CJK 分片能力 |
| `amy_rules` | 读取/更新统一创作规则 | 操作全局单一真相源（7 项防陋习硬门禁即时生效） |
| `amy_list_sessions` | 列出工作台会话 | 查看已有演示文稿会话、页数与实时访问链接 |
| `amy_generate_deck` | 一键托管生成整套 PPT | 支持 `wait: true` 同步等待全流程完成 |
| `amy_generation_status` | 查询进度或单页原位重试 | 支持 `retryPageId` 原位重生失败单页 |
| `amy_search_web_images` | 开源图库检索与安全下载 | Openverse/Wikimedia 搜索 + **DNS 钉死 SSRF 防护** + 全量 IPv6 过滤 + 魔数校验 |
| `amy_crop_image` | 智能显著性裁图与分切 | Pillow EXIF 矫正、`smart` 显著性中心、`cropBox` 分切、原子替换、防覆盖与维度上限护栏 |
| `amy_create_custom_deck` | 高定 HTML/SVG/Chart 建稿 | 自动包装 1600×900 官方壳、`assets` & `fonts`（`assets/fonts/` 魔数校验）安全打包、强制执行防陋习门禁，返回 3 态 `qualityStatus` |
| `amy_update_slide` | 单页定点精修替换 | 替换指定 `pageNumber`/`pageId` 并复跑质量门禁 |
| `amy_render_preview` | Chromium 实机渲染与全检 | 输出 PNG 截图 + 溢出/字号/失真/过度裁切/中文孤字/Emoji/报错全维度审计 |
| `amy_export_deck` | 多格式导出与 OOXML 核验 | 支持 `pptx`（可编辑 + 中文 EOT 自动嵌入）、`pptx-image`、`pdf`、`html-zip` 与自动文本 Run / 嵌入字体核验 |
| `amy_delete_session` | 清理临时草稿会话 | 保持 Web 工作台整洁 |
| `amy_list_designer_skills` | 列出已安装设计师蒸馏包 | 返回已通过校验的设计师目录、家族、原型与语料统计 |
| `amy_get_designer_skill` | 读取设计师完整 Skill 资产 | 返回 `SKILL.md`、DNA、可信 Policy、家族、原型与多图配方（不暴露本机路径） |
| `amy_extract_web_assets` | 公开官网素材、色板与字体取证 | **DNS 钉死 SSRF 防护** + 隔离浏览器 `route.fulfill` + 三层 `fontEvidence`（`declared`/`loaded`/`rendered`）+ Fake-IP 诊断 + 登录/验证码墙自动止损 |
| `amy_register_design_assets` | 受管设计资产分析与登记 | 限受管目录、非软链、≤15MB，自动计算 SHA-256、Alpha 与紧致 `contentBox` |
| `amy_compose_designer_deck` | 设计师风格确定性建稿 | 12 原型 × 5 家族编译 + 服务端可信 `DesignerPolicy` 门禁（拒收客户端伪造策略或 HTML） |

### 8 项 Resources

- `amy://guide/design-contract` — 1600×900 画布契约、PPTX 导出兼容性规范与防陋习细则
- `amy://rules/unified` — 当前生效的全局单一真相源规则 JSON
- `amy://styles/catalog` — 56 套精选设计风格完整目录
- `amy://sessions/list` — 当前 Web 工作台会话列表
- `amy://designers/catalog` — 已安装设计师蒸馏包目录 JSON
- `amy://designers/workflow` — **Amy Designer Workflow 1.0** 八阶段双轨制片操作规范（与 `docs/DESIGNER-WORKFLOW.md` 同步）
- `amy://designers/dianshi-qwq/guide` — 电石QWQ 蒸馏设计指南（`SKILL.md` + DNA + 完整工作流）
- `amy://designers/dianshi-qwq/archetypes` — 电石QWQ 5 套 UI 家族与 12 套版式原型规范 JSON

### 4 项 Prompts

- `design-custom-ppt` — 外部强模型高定共创标准工作流
- `visual-audit-deck` — 基于 Chromium 实机截图的逐页视觉挑刺工作流
- `multi-agent-ppt-pipeline` — 端到端多 Agent 协作制片编排（调研 → 搜图/生图 → 智能裁图 → 建稿 → 多模型对抗审查 → 可编辑交付）
- `amy_designer_workflow` — 八阶段双轨设计师二创制片工作流（支持 `track: auto | archetype | custom` 与 `delivery: draft | final`，完整覆盖官网三层字体取证、双字重打包、相框内窗合成、双轨建稿与 PowerPoint 实机验收）

### 配套离线制片 CLI（`scripts/designer-workflow/cli.py`）

高定二创中涉及字库子集化、Alpha 泛洪相框合成、离线 3× 复杂 SVG 光栅化与 Windows PowerPoint COM 实机验收等本地重操作，通过独立离线工具箱执行（亦可通过 `pnpm run designer:workflow -- <subcommand>` 调用）：

- `fonts` — 生成覆盖 GB2312 一二级 6,763 字 ∪ 终稿用字的 Regular 400 + Bold 700 静态 TrueType 双字重字体（只读校验 `fsType=0` 与双字重 `cmap` 对称差为 0）
- `frame` — 4 邻域 BFS 透明内窗泛洪与真实 Alpha 蒙版合成（含边界泄漏守卫，自动输出合成图、`.mask.png` 与三联 `.preview.png`）
- `svg` — 基于清单的选择性 3× 透明 PNG 预光栅化（复用 `playwright-core`，全阻断外网与脚本执行，SHA-1 内容去重）
- `verify` — L2 OOXML 结构核验 + L3 Windows PowerPoint 1600×900 回渲 + L4 独立副本新增汉字编辑保存复开 + 独立 ROI 局部像素对比，输出诚实三态（`passed | failed | not_run`）报告与统一退出码（`0/1/2/3`）

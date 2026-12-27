# Amy-PPT 设计师蒸馏引擎（Designer Distillation）

`feat/designer-distillation` 分支为 Amy-PPT 新增了一套**可复用的多设计师风格蒸馏体系**，能够把真实人类设计师的二创 PPT 作品集离线蒸馏为标准化、零隐私泄露的 **Designer Skill Pack**，并原生接入 MCP 工具链与八阶段双轨制片工作流（完整操作规范见 [`docs/DESIGNER-WORKFLOW.md`](./DESIGNER-WORKFLOW.md)，实战案例复盘见 [`docs/design/designer-workflow-case-study.md`](./design/designer-workflow-case-study.md)）：

> **官网视觉与三层字体取证 → 蓝图定型、双轨选择与全字库双字重准备 → 智能裁图 / 手绘相框内窗合成 / 复杂 SVG 选择性预光栅 → 受管资产登记（Alpha / `contentBox` / SHA-256） → 确定性 12 原型或高定建稿（强制 `qualityStatus=passed`） → Chromium 实机视觉精修 → 原生可编辑 `.pptx` 导出（中文 EOT 嵌入 + OOXML 核验） → PowerPoint 实机双端回渲、零预装编辑复开与局部 ROI 验收**

---

## 1. 四层解耦架构（支持扩展任意多位设计师）

为避免把单一 IP 皮肤和设计师排版习惯写死在一起，整个体系严格拆为 4 层：

| 层级 | 载体 | 职责 |
|---|---|---|
| **1. Designer DNA & Policy** | `resources/designer-skills/<id>/{manifest.json, dna.json, policy.json, SKILL.md}` | 记录跨 IP 稳定的排版规律（安全边距、5 级字阶、字数密度参考、破框占比、装饰上限）及显式语义豁免边界（`logo` / `presenter` / `chapter` / `badge`） |
| **2. UI Family Skin** | `families/<family-id>.json`（5 套） | 色彩体系、字体配对、面板透明度/圆角、矢量几何母题（如暗金星芒细线、都市酸绿斜切、复古电影压暗、轻盈空气感、潮玩大色块） |
| **3. Layout Archetype** | `archetypes/A01..A12.json`（12 套） | 1600×900 确定性像素槽位、角色（`cover`/`toc`/`section`/`character`/`content`/`ending`）、Z-Index 层级、锚点与字数上限 |
| **4. Multi-Ref Prompt Recipes** | `prompts/{background,component,visual-review}.md` | 指导多模态生图模型从多张参考 UI 中剥离文字/水印/人物，产出带文字保护安全区的干净 16:9 游戏氛围底图与组件 |

---

## 2. 首个官方蒸馏包：`dianshi-qwq`（电石QWQ）

基于 **64 份真实二创作品集（去重后 62 份，全量扫描 1,341 页，过滤 34 页个人联系信息隔离页，最终采用 1,047 页合格样本）** 经由离线蒸馏 CLI 生成并通过严格公开白名单校验：

- **5 大视觉家族**：
  1. `fantasy-dark-gold`（奇幻暗金 — 适合《鸣潮》《原神》等深蓝夜幕与暖金星芒题材）
  2. `urban-tech`（都市科技 — 适合《绝区零》《明日方舟：终末地》等碳黑斜切荧光机能题材）
  3. `retro-cinema`（复古电影 — 适合《重返未来：1999》等胶片暗角与叙事长镜题材）
  4. `airy-romance`（轻盈浪漫 — 适合《无限暖暖》《恋与深空》等高明度柔光留白题材）
  5. `pop-cartoon`（潮玩卡通 — 适合明快大色块与高饱和圆角波普题材）
- **12 套可执行版式原型（`A01`–`A12`）**：涵盖沉浸式居中封面（`A01`）、左文右人破框封面（`A02`）、中央信息板封面（`A03`）、对称双人封面（`A04`）、纵向四条竖排目录（`A05`）、经典四行列表目录（`A06`）、双列 2×2 角色居中穿插目录（`A07`）、半屏立绘章节过渡页（`A08`）、角色档案卡与破框立绘（`A09`）、中置立绘左右四象限说明（`A10`）、左文右三联证据展陈页（`A11`）、三列图卡画廊页（`A12`）。

---

## 3. 如何蒸馏公司其他设计师的新作品集（5 分钟上线）

仓库内置离线蒸馏与隐私合规 CLI [`scripts/distill-designer/cli.py`](../scripts/distill-designer/cli.py)：

```bash
# 1. 从本地作品集目录离线蒸馏新设计师 Skill 包（自动 SHA-256 去重 + 4 分类清洗 + PII 自动隔离）
python scripts/distill-designer/cli.py distill \
  --portfolio "D:/path/to/designer-portfolio" \
  --designer-id "designer-alex" \
  --display-name "Alex" \
  --domain "game-fanwork" \
  --private-out "tmp/private-report-alex" \
  --public-out "resources/designer-skills/designer-alex"

# 2. 公开入库前必须通过零隐私白名单校验（拦截 QQ/微信/手机号/邮箱/本地路径/原图截图）
python scripts/distill-designer/cli.py verify-public-pack \
  --pack-dir "resources/designer-skills/designer-alex"
```

校验通过后，重启或刷新 Amy-PPT 服务端即可通过 `amy_list_designer_skills` 自动发现新设计师包，无需改动任何业务代码。

---

## 4. 安全与合规护栏

1. **零隐私入库红线**：`resources/designer-skills/` 仅允许纯结构 JSON 与模板化 Markdown；所有含个人联系方式（QQ/微信/手机/邮箱/自我介绍尾页）的样本页在蒸馏阶段自动归入 `pii-quarantine`，由 `verify-public-pack` 强制把关。
2. **SSRF 钉死防护**：`amy_extract_web_assets` 采用逐跳重定向校验、全量 IPv4/IPv6 私有保留段拦截、固定 DNS 地址连接及隔离无头浏览器 `route.fulfill`（严禁浏览器直连外网），遇到登录墙或人机验证（`accessLimited: true`）立即停止，绝不绕过。
3. **服务端可信策略门禁**：`amy_compose_designer_deck` 严格拒绝客户端夹带 `policy` / `designerPolicy` / 原始 `html` 或绕过质量门禁；仅允许使用服务端 `skill-registry` 加载的可信 `DesignerPolicy`，对默认非设计师模式零回归。
4. **原生可编辑性保证**：所有原型版式基于 `html2pptx` 三元安全原语构建（零 `clip-path`/`backdrop-filter`/`transform`/`writing-mode`），透明立绘按 `contentBox` 紧密缩放，深色主题徽章采用描边高亮芯片以消除背景截屏误判残影，尽量保留正文、标题、标签与普通形状的原生可编辑性，并结合 `scripts/designer-workflow/cli.py verify` 完成 Chromium 与 Microsoft PowerPoint 双端实机验收。

---

## 5. 官网字体统一与双端高保真工程规范

基于真实 IP 实战复盘，项目在 MCP 与导出链路中沉淀了以下可复用能力：

1. **三层官网字体取证（`amy_extract_web_assets` → `fontEvidence`）**：除基础 `palette.fonts` 外，同步提取 `declared`（CSS `@font-face` 声明与字体文件来源）、`loaded`（`document.fonts` 运行时状态）与 `rendered`（代表性标题/正文/数字节点的计算字体及 Chromium CDP `CSS.getPlatformFontsForNode` 实渲平台字体）。绝不自动抓取并再分发商业字体；对动态子集化商业字体，应先匹配全字库开源 TrueType 替代字体后再进入排版阶段。
2. **MCP 统一字体打包与自动 `.pptx` 嵌入**：`amy_create_custom_deck` 支持可选 `fonts` 参数（严格校验安全文件名、普通非符号链接文件、20MB 上限与 TTF/OTF/WOFF/WOFF2 魔数），写入会话 `assets/fonts/` 后由原有 `font-collect.ts` 统一生成 EOT 嵌入 `.pptx`，实现 Chromium 与 PowerPoint 双端字体一致。
3. **OOXML 嵌入字体验证与真实无预装环境回渲（`amy_export_deck` → `ooxmlVerification`）**：导出完成后自动解析 `ppt/presentation.xml`（`<p:embeddedFontLst>` 各字重槽位）、`ppt/fonts/*` 与 `ppt/slides/slide*.xml`（`a:latin` / `a:ea` 实际引用的 `typeface`）。**实战警示**：曾出现 `.pptx` 中已含 `.fntdata` 且 PowerPoint COM 返回 `Embedded=-1`，但因 `fonteditor-core` 将 EOT 头 `UnicodeRange`/`CodePageRange` 错误按大端写入且 `TTFWriter` 重写破坏中文 `OS/2` 区间，导致无预装字体机器上实渲全部回退宋体（已在 `src/main/io/html-pptx/font-collect.ts` 根治修复：小端序修正 + 单文件原始 TrueType 无损直包）；因此必须以**无预装字体环境的 PowerPoint 实机回渲 + 编辑保存复开**作为最终验收基准，避免假阳性交付。
4. **双端分层渲染准则**：标题、正文与标签保持原生可编辑文本；普通圆角卡保持原生形状；含复杂路径/描边/滤镜的装饰图标转为 3× 透明 PNG 防 PowerPoint 裁切；不规则手绘相框先做 Alpha 内窗合成再入画布防矩形露角；细分隔线需在 PowerPoint 回渲中逐条核验可见性。
5. **非公网 Fake-IP 明确诊断**：`amy_extract_web_assets` 在严格保持 SSRF 全段拦截的前提下，对命中 `198.18.0.0/15`（RFC 2544 / 常见本地代理 Fake-IP 网段）的 DNS 解析返回明确的 `NON_PUBLIC_DNS_ANSWER` 诊断建议，不放宽任何安全白名单。

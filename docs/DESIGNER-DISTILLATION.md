# Amy-PPT 设计师蒸馏引擎（Designer Distillation）

`feat/designer-distillation` 分支为 Amy-PPT 新增了一套**可复用的多设计师风格蒸馏体系**，能够把真实人类设计师的二创 PPT 作品集离线蒸馏为标准化、零隐私泄露的 **Designer Skill Pack**，并原生接入 MCP 工具链，实现：

> **官网/页面素材勘探 → 智能裁图 & 多图参考生成无字干净游戏 UI 底图 → 受管资产登记（Alpha / `contentBox` / SHA-256） → 确定性 12 原型 × 5 视觉家族排版编译 → 受控 `DesignerPolicy` 防陋习门禁 → Chromium 实机视觉巡检 → 100% 原生可编辑 `.pptx` 导出**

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
  --source-dir "D:/path/to/designer-portfolio" \
  --designer-id "designer-alex" \
  --display-name "Alex" \
  --output-dir "resources/designer-skills/designer-alex" \
  --private-report-dir "tmp/private-report-alex"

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
4. **原生可编辑性保证**：所有版式基于 `html2pptx` 三元安全原语构建（零 `clip-path`/`backdrop-filter`/`transform`/`writing-mode`），透明立绘按 `contentBox` 紧密缩放，深色主题徽章采用描边高亮芯片以彻底消除背景截屏误判残影，实现 Chromium 与 Microsoft PowerPoint 回渲双端高保真一致与 100% 原生可编辑文本。

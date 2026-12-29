<div align="center">
  <img src="docs/assets/amy-ppt-brand.svg" alt="Amy-PPT" width="720" />

# Amy-PPT Web 2.0

**纯 Web 双源架构 · 极简一键创作 · 56 套 v8.0 正交差异化骨相模板 · 设计师蒸馏与八阶段双轨制片流 · 12 套开源字体预设与 CJK 轻量分片 · 全局统一「PPT 陋习清零」门禁 · 18 工具原生 MCP 与多 Agent 协同制片**

[核心特性海报](#产品视觉海报与核心亮点) · [设计师蒸馏与制片工作流](#设计师蒸馏与八阶段双轨制片工作流) · [v8.0 模板系统](#56-套-v80-正交骨相模板系统) · [实机作品展廊](#官方实机作品展廊showcase) · [多 Agent 制片流](#多-agent-协同制片与-mcp-编排) · [字体与轻量分片](#开源字体搭配与轻量级字体转换工具) · [MCP 接入](./docs/MCP.md) · [快速开始](#本地开发与运行)

<br />

  <img src="docs/showcase/promo/hero-poster.jpg" alt="Amy-PPT Web 2.0 发布主视觉海报：让想法，精彩登场" width="960" />

</div>

Amy-PPT 2.0 全面舍弃桌面端 Electron，重构为**纯 Web 双源隔离架构（Node 22 + Vite + React 19）**。采用极简现代 SaaS 创作工作台布局，深度融合 `oh-my-ppt` 风格与 PDF 本地解析能力，重构全局单一真相源（SSOT）规则引擎，内置 **12 套开源字体搭配 + WOFF2/CJK 按需分片工具**、**可复用设计师蒸馏体系（`dianshi-qwq`）与八阶段双轨高定制片工作流**，并开放 **18 Tools · 8 Resources · 4 Prompts 原生 MCP 服务端**，实现外部顶级模型（GPT-6.3-Astra / Claude / GLM-5.3 等）从「设计师加载 → 官网视觉与字体取证 → 专属双字重与素材预处理 → 双轨建稿 → Chromium × PowerPoint 双端实机验收」的端到端自动化制片。

---

## 产品视觉海报与核心亮点

以下视觉海报均取材自 Amy-PPT Web 2.0 实机界面、56 套 v8.0 模板引擎与双旗舰实机案例：

| 纯 Web 一键创作工作台 | 56 套 v8.0 正交设计风格 · 18 种数据原型 |
| :---: | :---: |
| <img src="docs/showcase/promo/feature-web-studio.jpg" alt="纯 Web 一键生成演示工作台" width="460" /> | <img src="docs/showcase/promo/feature-styles-fan.jpg" alt="56 套设计风格扇形展开" width="460" /> |
| **12 套开源字体 · 4-Worker CJK 分片（7.88 MB → 147 KB）** | **统一创作规则 · 7/7 项 PPT 陋习清零硬门禁** |
| <img src="docs/showcase/promo/feature-fonts-slicing.jpg" alt="12 套开源字体与 4-Worker CJK 分片降容 98%" width="460" /> | <img src="docs/showcase/promo/feature-rules-7of7.jpg" alt="统一创作规则七项陋习清零" width="460" /> |
| **旗舰案例 01：深蓝科技《具身智能》** | **旗舰案例 02：像素体素《我的世界 Minecraft》** |
| <img src="docs/showcase/promo/feature-embodied-3d.jpg" alt="旗舰案例具身智能深蓝三维画廊" width="460" /> | <img src="docs/showcase/promo/feature-minecraft-vox.jpg" alt="旗舰案例我的世界体素美学" width="460" /> |

<details>
<summary><b>展开查看：Amy-PPT Web 2.0 官方发布宣传片 12 幕核心分镜总览（1080p · 124 BPM 卡点）</b></summary>
<br />
<div align="center">
  <img src="docs/showcase/promo/promo-storyboard-12.jpg" alt="Amy-PPT Web 2.0 官方宣传片 12 幕分镜总览" width="960" />
</div>
</details>

---

## 设计师蒸馏与八阶段双轨制片工作流

> “我把我自己蒸馏了。” —— 将真实设计师的二创作品集离线提炼为可复用 Skill Pack，再把一次从 83 分打磨至 98 分的真实高定交付沉淀为标准制片工作流与离线 CLI 工具箱。

<div align="center">
  <img src="docs/assets/designer-workflow-architecture.svg" alt="Amy Designer Workflow 1.0：从设计师蒸馏到双端高保真交付架构图" width="960" />
</div>

- **离线设计师蒸馏引擎**（[`docs/DESIGNER-DISTILLATION.md`](./docs/DESIGNER-DISTILLATION.md) · `scripts/distill-designer/cli.py`）：
  - 首个公开设计师包 `dianshi-qwq` 从 **64 份真实作品集（去重 62 份，全量扫描 1,341 页，自动隔离 34 页 PII 隐私页，采用 1,047 页合格样本）** 提炼出 **5 套视觉家族 × 12 套可执行版式原型 × 4 层解耦 DNA/Policy/多图配方**，严格通过 `verify-public-pack` 零隐私、零原图白名单校验。
- **八阶段双轨高定制片规范**（[`docs/DESIGNER-WORKFLOW.md`](./docs/DESIGNER-WORKFLOW.md) · MCP `amy_designer_workflow` & `amy://designers/workflow`）：
  - 支持 **轨道 A（`archetype` · `amy_compose_designer_deck` 确定性快速出稿）** 与 **轨道 B（`custom` · `amy_create_custom_deck` 强 IP 高定 / 专属双字重字体 / 手绘 UI）** 自动或显式路由，双轨均强制 `qualityStatus === "passed"`。
  - 配套离线制片 CLI（`python scripts/designer-workflow/cli.py {fonts|frame|svg|verify}`，亦可用 `pnpm run designer:workflow`）：覆盖 **GB2312 ∪ 终稿全字库双字重构建（只读 `fsType=0`）**、**手绘相框 Alpha BFS 内窗合成（含边界泄漏守卫）**、**复杂 SVG 选择性 3× 透明 PNG 预光栅化**，以及 **Windows PowerPoint 1600×900 回渲 + 零预装环境编辑保存复开 + 局部 ROI 像素对比** 的诚实三态验收（`passed | failed | not_run`）。
- **四实战案例沉淀与底层根因回流**（[案例 01](./docs/design/designer-workflow-case-study.md) · [案例 02](./docs/design/designer-workflow-case-study-02-golden-spatula.md) · [案例 03](./docs/design/designer-workflow-case-study-03-shanhai-qilv.md) · [案例 04](./docs/design/designer-workflow-case-study-04-lili-xiaorenguo.md) · [`docs/design/generation-issue-log.md`](./docs/design/generation-issue-log.md) `I-27`–`I-33`）：
  - **案例 01 ·《星布谷地》八页圆黑暖童话**（v1 83 → v2 96 → **v3 98/100**）：根治中文 EOT 头部大端位掩码与单文件 TTF 二次重写回退宋体缺陷（`I-27`，`font-collect.ts`），沉淀手绘相框 BFS 内窗合成与 4 条细分隔线 ROI 取证（`I-28`）。
  - **案例 02 ·《金铲铲之战》十二页 12 原型全集（`A01`–`A12` 零重复）**（v1 86 → **v2 96/100 PASS**，`cli.py verify --delivery final` **8/8 & 12/12 ROI 全通过**，156 可编辑文本段 + P11 原生 `<a:tbl>` 真表格）：根治简体中文 Windows 双字重嵌入式 CJK 字体 CP936 丢失与 `0x0804` `nameID=16` 碰撞回退（`I-29`，`scripts/designer-workflow/fonts.py`）以及原生表格 `<a:tcPr>` 边框顺序违规黑框缺陷（`I-30`，`table-ooxml-normalizer.ts`）。
  - **案例 03 ·《山海奇旅》十五页云海浮空治愈模板全集（15 种独立版式）**（Chromium **15/15 `[CLEAN]`** · `FloatopiaRound` 双字重嵌入零回退 · **184** 可编辑文本段 + **P13 首测真原生可双击编辑 Excel `<c:chart>`**，Windows PowerPoint COM `comCharts: 1`）：实战排雷自定义片段外壳冲突（`I-31`）与居中图文胶囊锚点重叠（`I-32`），同步验证混排字号基线规范化（`text-box-normalizer.ts`）。
  - **案例 04 ·《粒粒的小人国》十五页微缩书桌绘本模板全集（15 种独立版式）**（Chromium **15/15 `[CLEAN]`** · **15/15 全原生零降级、零导出警告** · `AnimulaRound` 双字重嵌入零回退 · **212** 可编辑文本段 + **P13 真原生 Excel `<c:chart>`**，`comCharts: 1`）：实现双官网视觉取证到零警告实机全通，定位并固化 Chart.js X 轴零旋转直通原生图表规范（`I-33`）与 Flex 短日期框防测宽裁切规范（`I-32`）。
- **三大 100% 原创可复用高定素材套件**（`resources/designer-kits/`，Apache-2.0 · `thirdPartyIpFree: true`）：
  - **黑金海克斯套件**（[`hextech-black-gold`](./resources/designer-kits/hextech-black-gold/manifest.json)，案例 02 沉淀）：6 张 1600×900 暗金舞台底图 + 10 份几何矢量 SVG + 19 份 3× 透明 PNG 饰件与零消失细线，适配电竞、策略、奇幻与深色发布会主题。
  - **云海浮空治愈系套件**（[`pastel-cloud-isle`](./resources/designer-kits/pastel-cloud-isle/manifest.json)，案例 03 沉淀）：4 张 1600×900 晴空浮云/草坪露台/暖阳蜜糖/星夜新月底图 + 6 份矢量 SVG + 6 份 3× 安全饰件 + 原生 Excel 柱状图色板预设，适配轻社交、疗愈、生活方式与清新品牌提案。
  - **暖阳微缩手账书桌套件**（[`miniature-storybook-desk`](./resources/designer-kits/miniature-storybook-desk/manifest.json)，案例 04 沉淀）：4 张 1600×900 暖阳书桌芽杯/晨露三叶草/蜂蜜手工台/星夜灯串底图 + 6 份手绘波浪星芒/纽扣缝线/时间轴矢量 SVG + 6 份 3× 安全饰件 + 零旋转 Excel 图表预设，适配微缩童话、手作绘本、文创与温暖叙事专题。

| 黑金海克斯套件（案例 02 · `fantasy-dark-gold`） | 云海浮空治愈系套件（案例 03 · `airy-romance`） |
| :---: | :---: |
| <img src="docs/showcase/designer-kits/hextech-black-gold-kit.jpg" alt="黑金海克斯高定原创素材套件总览（100% 原创无第三方 IP · 案例 02 沉淀）" width="460" /> | <img src="docs/showcase/designer-kits/pastel-cloud-isle-kit.jpg" alt="云海浮空治愈系高定原创素材套件总览（100% 原创无第三方 IP · 案例 03 沉淀）" width="460" /> |

<div align="center">
  <img src="docs/showcase/designer-kits/miniature-storybook-desk-kit.jpg" alt="暖阳微缩手账书桌高定原创素材套件总览（100% 原创无第三方 IP · 案例 04 沉淀）" width="960" />
</div>

---

## 56 套 v8.0 正交骨相模板系统

对标 `pptx.cn` 商业级演示排版范式，并由 **GPT-6.3-Astra 架构设计与渲染器编写 + ZCode GLM-5.3 与 Chromium 实机多轮联合质检**，Amy-PPT 内置模板已全面扩充升级至 **56 套 v8.0.0（40 套 v7.0 经典行业模板 + 16 套 v8.0 全新品类与视觉流派）**，彻底告别「一套骨架换色套壳」：

- **正交防撞版骨相矩阵**（`scripts/style-v7/`）：
  - **12 种封面构图**：v7.0 八大经典构图（地平线聚光 / 编辑分幅 / 瑞士重叠圆 / 拱门出血 / 东方卷轴印章 / 工程控制台 / 学术双框 / 杂志巨型字）+ **v8.0 四大全新封面体系**（新粗野海报 / 经典框式手绘与报刊 / 杂志报头画册 / 智驾仪表弧与酸性全景波形）与全套行业专属矢量主视觉。
  - **12 种目录路径 & 12 种章节过渡页**：新增粗野错位硬阴影阶梯、连续波浪彩带四列、双栏报刊索引、粉笔虚线方格目录，以及八锚点矢量选框、38:62 硬分割双栏、同心印章双框、精密刻度标尺折带章节页。
  - **18 种跨结构族正文与数据原型**：v7.0 十二大数据原型 + **v8.0 六大全新商业与教学原型**（`S13` 五层转化漏斗 / `S14` 四层战略金字塔 / `S15` 2×2 环形进度仪表 / `S16` 五阶递增 KPI 阶梯 / `S17` 主指标+五项水平进度排名 / `S18` 五节点顺时针闭环），配 **8 种标题头**、**12 种表面材质** 与 **20 套纯矢量 SVG 母题**。
  - **16 套 v8.0 新增题材与风格流派**：个人简历黑白线框、曜黑燃橙创业 BP、燕麦焦糖轻奢招商、HR 靛蓝珊瑚招聘复盘、ESG 森绿双碳年报、律所曜灰古铜合规、墨绿粉笔黑板公开课、孟菲斯紫黄波普、新粗野明黄锐黑、酸性赛博黑绿电竞、白橙极简几何杂志、复古藏青双框报刊、二十四节气秋分暖金、汽车智驾玄青 HUD、砂岩建筑空间作品集、拿铁棕白咖啡画册。
  - **56/56 风格专属连贯故事线（112/112 独立正文页）**：每套模板从封面、目录、章节到两页正文语义 100% 连贯；Chromium 实机 280 页全检 **56/56 零错误**（零 `<18px` 小字、零文本裁切、零意外 `…` 省略号、零 `textLength` 挤压失真、零 1–2 字孤行、零英文眉标与底部页脚噪音）。
- **同步反哺全局排版技能库**（`resources/skills/amy-ppt-layout/references/catalog.md`）：累计沉淀 10 大新增高实用商业与教学结构原型（含 `conversion-funnel`、`donut-gauge-2x2`、`stepped-staircase`、`progress-ranking`、`cycle-5node`、`gantt-roadmap`、`wave-timeline` 等）。

<div align="center">
  <img src="docs/showcase/styles-v8-overview.jpg" alt="Amy-PPT v8.0 全新 16 套题材与视觉流派模板总览" width="960" />
  <br />
  <img src="docs/showcase/styles-v7-overview.jpg" alt="Amy-PPT v7.0 40 套经典行业模板精选总览" width="960" />
</div>

---

## 官方实机作品展廊（Showcase）

以下两套 8 页完整作品均由 **Amy-PPT Native MCP 实机生成、无头 Chromium 1600×900 实机渲染验收并导出原生可编辑 `.pptx`**，零底部页码版权、零内容页副标题、零 Emoji、零文本溢出。

### 案例一：《具身智能：人工智能迈入物理世界》（深邃电光蓝 · 8 页旗舰版）

> **制片链路**：联网产业调研 → GPT-6.3-Astra 高思考共创蓝图 → 定制视觉生成 + Pillow 智能裁图/基线对齐 → MCP `amy_create_custom_deck` 打包 6 张高定素材 → Chromium 实机渲染 + 图像失真/孤字自动检测 → **GLM-5.3 + Astra + 严格只读子代理三方多模态挑刺返工** → 最终 8/8 页零溢出、零孤字、零失真，导出含 **152 个可编辑文本 Run** 的原生 `.pptx`（[下载 PPTX](./outputs/embodied-ai-blue/具身智能-Embodied-AI.pptx) · [查看 QA 报告](./outputs/embodied-ai-blue/qa-report.json)）。

| P1 封面主视觉 | P2 产业规模与交付 | P3 01 灵巧操作突破 | P4 世界模型 × VLA 双闭环 |
| :---: | :---: | :---: | :---: |
| <img src="docs/showcase/embodied-ai-blue/slide-01.jpg" alt="具身智能 P1 封面" width="240" /> | <img src="docs/showcase/embodied-ai-blue/slide-02.jpg" alt="具身智能 P2 规模" width="240" /> | <img src="docs/showcase/embodied-ai-blue/slide-03.jpg" alt="具身智能 P3 灵巧手" width="240" /> | <img src="docs/showcase/embodied-ai-blue/slide-04.jpg" alt="具身智能 P4 双闭环架构" width="240" /> |
| **P5 三形态展台与标杆矩阵** | **P6 02 工业产线实测** | **P7 工位 ROI 与零轴回本** | **P8 场景数据飞轮收束** |
| <img src="docs/showcase/embodied-ai-blue/slide-05.jpg" alt="具身智能 P5 三形态矩阵" width="240" /> | <img src="docs/showcase/embodied-ai-blue/slide-06.jpg" alt="具身智能 P6 产线落地" width="240" /> | <img src="docs/showcase/embodied-ai-blue/slide-07.jpg" alt="具身智能 P7 投资回本" width="240" /> | <img src="docs/showcase/embodied-ai-blue/slide-08.jpg" alt="具身智能 P8 数据飞轮" width="240" /> |

### 案例二：《我的世界 Minecraft 探索指南》（高定像素体素风 · 8 页）

> **制片链路**：GPT-6.3-Astra 高定像素风设计体系 + 原生 SVG 立体方块插画 + Chart.js 数据图表 → Amy-PPT MCP 统一规则校验与 Chromium 实机渲染 → 导出原生可编辑 `.pptx`（[下载 PPTX](./outputs/minecraft-intro/我的世界-Minecraft介绍.pptx) · [查看 QA 报告](./outputs/minecraft-intro/qa-report.json)）。

| P1 像素风封面 | P2 核心魅力与数据 | P3 经典游戏模式 | P4 世界维度探索 |
| :---: | :---: | :---: | :---: |
| <img src="docs/showcase/minecraft/slide-01.jpg" alt="Minecraft P1" width="240" /> | <img src="docs/showcase/minecraft/slide-02.jpg" alt="Minecraft P2" width="240" /> | <img src="docs/showcase/minecraft/slide-03.jpg" alt="Minecraft P3" width="240" /> | <img src="docs/showcase/minecraft/slide-04.jpg" alt="Minecraft P4" width="240" /> |
| **P5 红石工程与逻辑** | **P6 生态模组与共创** | **P7 教育价值与应用** | **P8 启程结语** |
| <img src="docs/showcase/minecraft/slide-05.jpg" alt="Minecraft P5" width="240" /> | <img src="docs/showcase/minecraft/slide-06.jpg" alt="Minecraft P6" width="240" /> | <img src="docs/showcase/minecraft/slide-07.jpg" alt="Minecraft P7" width="240" /> | <img src="docs/showcase/minecraft/slide-08.jpg" alt="Minecraft P8" width="240" /> |

---

## 多 Agent 协同制片与 MCP 编排

Amy-PPT 内置 **Streamable HTTP（`/mcp`）+ Stdio CLI** 双模原生 MCP Server，开放 **18 项 Tools · 8 项 Resources · 4 项 Prompts**（详见 [docs/MCP.md](./docs/MCP.md)），内置标准 `multi-agent-ppt-pipeline` 与 `amy_designer_workflow` 编排协议，将多模型对抗审查与设计师高定制片沉淀为可复用的工程工作流：

<div align="center">
  <img src="docs/showcase/promo/feature-mcp-pipeline.jpg" alt="Amy-PPT 13 工具原生 MCP 五节点多智能体协作与 Chromium 质检自愈管线" width="880" />
</div>

```text
[1] 调研与规划       联网核查真实数据与口径 + 读取 amy://guide/design-contract & amy_list_font_schemes
        │
[2] 素材获取与裁图    AI 生图 / amy_search_web_images (SSRF DNS 钉死 + 魔数校验)
        │             ──▶ amy_crop_image (Pillow 显著性裁图 / cropBox 分切 / 不覆盖保护)
        ▼
[3] 高定建稿入库      amy_create_custom_deck (自动打包 assets/images/ + 统一防陋习门禁校验)
        │
[4] 实机渲染质检      amy_render_preview (1600×900 Chromium 截图 + 溢出/字号/失真/孤字/Emoji 全检)
        │
[5] 多模型对抗审校    GLM-5.3 多模态挑刺 + Astra 高思考架构审校 + 严格子代理安全/事实核查
        │             ──▶ amy_update_slide 定点精修直到全页洁净
        ▼
[6] 原生双轨交付      amy_export_deck 导出原生可编辑 .pptx (OOXML 文本 Run 核验) + 离线 HTML 包
```

---

## 开源字体搭配与轻量级字体转换工具

针对中文 PPT 在 Web 渲染与离线导出中常见的「字体包动辄 10MB+、中英混排割裂、商业字体版权风险」痛点，Amy-PPT 2.0 构建了完整的开源字体体系与轻量级转换工具链（独立工作台 `/fonts`）：

- **12 套精选字体搭配预设**（`src/shared/font-schemes.ts`）：
  - **10 套内置零版权风险开源预设**：现代中文（思源黑体 + Inter）、典雅社论（思源宋体 + Playfair）、国际科技（Space Grotesk + 思源黑体）、人文书卷（站酷小薇体）、书法东方（马善政毛笔）、潮流几何、极简瑞士、代码极客等，自动映射到全部 **56 套旁门级精选风格**（选择 `auto` 时按模板自动匹配最佳字体搭配）。
  - **2 套本机系统扩展预设**：鸿蒙企业（`HarmonyOS Sans SC`）与经典办公（本机回环安全扫描 + 每进程 HMAC 令牌鉴权，**绝不将商业闭源字体打包进开源仓库**）。
- **4 进程并行轻量级字体转换与 CJK 分片器**（`resources/scripts/font-convert.py`）：
  - 支持任意 `.ttf` / `.otf` / `.ttc` / 可变字体静态实例化 → 压缩为高压缩率 `.woff2`，并按 CJK 常用字频切分为多片 `unicode-range` 按需加载分片（内置磁盘哈希缓存，命中 `<50ms`；实测 7.88 MB 鸿蒙黑体切分后首屏加载仅 **~147 KB**）。
  - 内置 OpenType `OS/2.fsType` 嵌入权限合规检测、XSS 字符转义保护与纯 Node `woff2-encoder` 兜底；Web 工作台自有 UI 字体已全部转换为 WOFF2（体积缩减 **63%**）。

---

## 核心进化（v2.0.0 Web Edition）

- **100% 纯 Web 双源安全架构**：
  - 彻底移除 Electron、`electron-builder`、`electron-vite` 与 `<webview>`。
  - 主应用服务（`127.0.0.1:3210`）提供 HTTP RPC、SSE 事件流、文件上传、HTTP MCP 与短时下载凭证；独立预览源（`127.0.0.1:3211`）隔离渲染幻灯片 `<iframe>` 并通过类型化 `postMessage` 协议驱动可视化编辑器。
  - 无头渲染基于 `playwright-core` 复用本机 Chrome/Edge 单例连接池；本地敏感凭据升级为 AES-256-GCM（`enc:v2:`）加密存储。
- **极简一键创作体验**：
  - 首页居中单卡双标签（`快速生成 PPT` / `PPT 美化 / 导入`）：一句话主题、粘贴正文或拖入 PDF/Word/Markdown/图片即可直出，底部聚合「设计风格」「字体搭配」「轻量设置」「开始制作 PPT」。
  - 内置 **56 套旁门级精选设计风格**（v8.0 全面正交骨相升级并绑定推荐字体预设），支持画廊预览、导入企业 PPTX 模板、以及 **智能风格推荐**。
- **统一创作规则与 PPT 陋习清零**：
  - 所有规则统一收敛至单一配置中心（独立一级页面 `/rules`，与系统设置共用单一真相源 `src/shared/layout-rules.ts` v4），自动贯穿大纲规划、单页生成、整套改稿、AI 美化、风格切换与 MCP 外部共创全链路。
  - 默认全开 **7 项 PPT 陋习硬门禁**（提示词 + 静态 DOM 门禁 + Chromium 渲染字号/孤字/失真核验三重强制）：
    1. 彻底禁止各种底部小字（页脚条、版权/汇报人/日期、右下角页码、底部来源/脚注、免责声明）
    2. 禁止内容页主标题下加小字/副标题/英文翻译/灰字导语
    3. 禁止标题上方英文眉标标签（如 `PART 01`、`OVERVIEW`、`SECTION 02`）
    4. 禁止模块标题下加微缩副标
    5. 禁止底部硬塞总结横条
    6. 禁止伪网页控件与装饰噪音（假导航/按钮堆砌、Emoji 充当图标）
    7. 封死 12px 辅助小字后门（严格遵守正文 ≥18px / 标题 ≥24px 下限）

---

## 技术栈

- **服务端**：Node.js 22+ · HTTP/SSE RPC Bus · Native MCP (Streamable HTTP + Stdio) · `playwright-core` · `unpdf` · SQLite / libSQL + Drizzle ORM
- **前端**：React 19 · TypeScript · Vite 7 · Tailwind CSS v4 · Zustand · React Router 7
- **图形与字体工具链**：Python Pillow（智能显著性裁图）· `fontTools` + `brotli`（4 进程 WOFF2 / CJK `unicode-range` 分片）
- **Agent 与导出**：LangChain + DeepAgents · `@arcsin1/html2pptx@0.2.1` · `@arcsin1/presentation-editor-runtime@0.0.8` · Chart.js
- **测试**：Vitest + happy-dom

---

## 本地开发与运行

环境要求：Node.js 20/22+、pnpm 10.10.0、本机已安装 Chrome 或 Edge 浏览器（使用智能裁图与 CJK 字体分片需 Python 3 + `Pillow` / `fonttools` / `brotli`）。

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
src/server/               纯 Web Node 服务层（双源 HTTP/SSE、18 Tools / 8 Resources / 4 Prompts 原生 MCP、SSRF 钉死防护、Playwright 渲染池、AES-256-GCM）
src/main/                 Agent 运行时、设计师蒸馏注册表与原型编译器（designer/）、字体转换与中文 EOT 修复（html-pptx/）、SQLite 持久化、导入导出与质量门禁
src/renderer/             React 19 Web SPA（极简首页、字体工作台 /fonts、统一规则中心 /rules、56 套精选风格库、MCP 接入面板）
src/shared/               前后端共享协议、设计师结构契约（shared/designer/）、12 套字体预设与 56 套风格映射（font-schemes.ts）、统一规则真相源（layout-rules.ts v4）
scripts/distill-designer/ 离线设计师作品集蒸馏与零隐私白名单校验 CLI（distill / verify-public-pack）
scripts/designer-workflow/ 八阶段双轨制片离线工具箱（fonts / frame / svg / verify 统一 CLI 与单元测试）
scripts/style-v7/         56 套 v8.0 正交骨相模板引擎（v7+v8 壳层渲染器、18 种正文原型、56 套专属行业故事线与批量构建脚本）
resources/                56 套 v8.0 精选内置风格、10 套系统 Skills、公开设计师蒸馏包（designer-skills/dianshi-qwq/）、Python Worker、开源字体与离线运行时
docs/                     MCP 接入指南（MCP.md）、设计师蒸馏（DESIGNER-DISTILLATION.md）、八阶段制片规范（DESIGNER-WORKFLOW.md）、实战案例复盘与原创工程示意图（assets/）
outputs/                  官方实机示例产物（具身智能深邃电光蓝 & Minecraft 高定像素风：可编辑 PPTX + 离线 HTML + QA 报告）
tests/unit/               Vitest 单元测试、设计师蒸馏与工作流契约测试、中文 EOT 嵌入回归与 MCP 安全防护套件
```

## License

Amy-PPT 是基于 [arcsin1/oh-my-ppt](https://github.com/arcsin1/oh-my-ppt) 的二次开发项目，采用 Apache License 2.0 协议，详见 [LICENSE](./LICENSE) 与 [NOTICE](./NOTICE)。

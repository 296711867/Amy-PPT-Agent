# 案例 03 · 15 页云海浮空模板全集与原生可编辑 Excel 图表首测

> 《山海奇旅》十五页云海治愈系高定模板合集制片复盘
>
> 关联分支 `feat/designer-distillation`  
> 关联提交 `f7a1afe`（混排基线修复与保真门控原生 Excel 图表）  
> 关联素材套件 [`resources/designer-kits/pastel-cloud-isle/`](../../resources/designer-kits/pastel-cloud-isle/manifest.json)（100% 原创无第三方 IP · Apache-2.0）  
> 操作规范见 [Amy Designer Workflow](../DESIGNER-WORKFLOW.md)

## 1. 项目背景与工程验证目标

继 [案例 01（《星布谷地》8 页）](./designer-workflow-case-study.md) 与 [案例 02（《金铲铲之战》12 页）](./designer-workflow-case-study-02-golden-spatula.md) 后，本案例将 `dianshi-qwq` 轨道 B 高定制片流扩展至 **15 页超长不重样游戏专属模板全集**，重点验证三项全新生产能力：

1. **三路并行高思考批量制片**：由三路 GPT-6.3-Astra（高思考模式）按 `P01–P05` / `P06–P10` / `P11–P15` 并发编排 15 套互不重复的 1600×900 版式，统一共享同一套晴空云海视觉语言与圆体字阶。
2. **原生可编辑 Excel 图表首测（`nativeCharts: "editable"`）**：在 P13 落地标准 Chart.js 柱状图，首次在完整 15 页高定交付中端到端验证保真门控升级为真 OOXML `<c:chart>` + 内嵌 `.xlsx` 工作簿，以及行内混排字号基线规范化（`300 万+`）。
3. **跨端实机排雷与原创沉淀**：暴露并定位自定义幻灯片完整 HTML 文档外壳冲突（`I-31`）、居中图文胶囊 PowerPoint 锚点重叠（`I-32`）及倾斜手账卡片降级边界，同时剥离全部第三方 IP，将 100% 原创的晴空云海背景与矢量饰件沉淀为公开套件。

本文仅公开制片方法、脱敏实机验证数据、工程根因与 100% 原创素材套件预览。官方游戏素材、商业官网页面截图与私人 `.pptx` 文件保留在本地私人工作区，不进入公开仓库。

## 2. 15 页不重样版式矩阵（晴空云海 × 蜜糖奶油 × 星夜三幕节奏）

全套围绕 `dianshi-qwq` 的 `airy-romance` 视觉家族派生晴空治愈色板（`#EBF7FF` 云海晴空底 / `#26A1FF` 晴空蓝主色 / `#153A5B` 深海主文 / `#FFC93C` 暖阳蜜糖黄 / `#3FB57F` 草坪薄荷绿 / `#141E42` 星夜靛蓝），严格执行统一防陋习门禁（全页字号 ≥ 20 px、零页脚页码、零英文眉标、零 Emoji）。

| 页码 | 主题任务 | 独立版式架构 | 原生可编辑文本 Run |
|---:|---|---|---:|
| P01 | 全屏浮空云海封面 | 晴空云海全景 + 左柔光护栏 + 居中亮标 + 底部四枚主题标签胶囊 | 7 |
| P02 | 四联竖卡旅程目录 | 4 列等宽竖向云端卡片（序章 `01`–`04` 与色标圆章） | 17 |
| P03 | 篇章一晴空扉页 | 浮空草坪露台全幅底图 + 雕塑数字 `01` 与云海宣言 | 3 |
| P04 | 复古电视框世界观 | 复古晴空电视展示框 + 右侧三阶轻体验核心卖点 | 11 |
| P05 | 多元国度三联画册 | 左大右二非对称三联国度景观视窗 | 19 |
| P06 | 四象限浮空岛建 | 中央双环主视窗 + 四角对称地形/建造/交互/风格卡片 | 18 |
| P07 | 竖幅手办涂鸦阶梯 | 材质色卡标签（牛仔/针织/皮革/镂空）+ 阶梯展示列 | 15 |
| P08 | 篇章二星夜邻里扉页 | 深靛新月星夜全幅转场 + 熟人社区群像圆章预览 | 14 |
| P09 | 角色档案一 · 活页手账 | 拟真双页螺旋活页手账本档案（含轻微倾斜视觉卡，触发防重影保护） | 0（防重影保真） |
| P10 | 角色档案二 · 烘焙便签 | 暖黄烘焙手账与贴纸便签差异化档案（含轻微倾斜视觉卡，触发防重影保护） | 0（防重影保真） |
| P11 | 2×2 超能邻居矩阵 | 四宫格圆角手账卡片 + 性格标签与反差语录 | 26 |
| P12 | 星夜双栏反套路对比 | 深邃星夜双栏对决卡 + 中央鎏金 `VS` 勋章 | 20 |
| P13 | 口碑数据与原生图表 | **左标准 Chart.js → 真 Excel `<c:chart>` 柱状图** + 右混排基线齐平 KPI（`300 万+`） | 13 |
| P14 | 空岛画廊与演进轴 | 上三联场景明信片 + 下晴空至暖阳渐变 SVG 演进时间轴 | 16 |
| P15 | 云海矢量收官尾页 | 居中矢量云朵环绕宣言 + 三枚交付亮点胶囊 | 5 |
| **合计** | **15 页 15 种独立版式** | **13 页全原生文本 + 1 处原生 Excel 图表 + 2 页复杂倾斜手账安全保真** | **184** |

> 诚实记录：P09 与 P10 在实验性采用 CSS 倾斜贴纸活页手账构图时，导出器防重影检测识别到旋转层背景文字残影并主动降级为无重影高保真整页图；该经验直接沉淀为后续案例 04 的硬约束——**正文档案卡禁止对文字容器使用 `transform: rotate(...)`**，从而在案例 04 实现 15/15 零降级全原生可编辑交付。

## 3. 三轮迭代排雷与双端实机验收结果

| 验收维度 | 实测结果 |
|---|---|
| **Chromium 1600×900 质检** | **15 / 15 `[CLEAN]`**（`minFont >= 20px`、`ov=(0,0)`、`orphans=0`、`dist=0`、`clip=0`） |
| **专属双字重嵌入字体** | `FloatopiaRound`（开源 `ChillRoundGothic` 静态 Regular 400 + Bold 700，`fsType=0`，别名补齐 `U+FF5E -> U+301C`，覆盖 6,890 码位，稿件缺字 `0`） |
| **OOXML 字体与文本核验** | `usedTypefaces: ["FloatopiaRound"]`、`embeddedFontCount: 2`（零宋体回退）、`totalEditableTextRuns: 184` |
| **原生 Excel 图表验真** | `nativeChartsSummary: { upgraded: 1, preserved: 0 }`、`nativeChartCount: 1`、`embeddedWorkbookCount: 1` |
| **Windows PowerPoint COM** | `slideCount: 15`、`comCharts: 1`、15 页 1600×900 全量实机回渲通过 |
| **PPTX 文件体积** | `21,330,921` B（20.34 MB），无修复弹窗 |

三轮关键排雷项（已沉淀至 [生成链路问题台账](./generation-issue-log.md) `I-31`–`I-32`）：

1. **禁止输出完整 `<!DOCTYPE html>` 文档外壳（`I-31`）**：v1 批次二（P06–P10）误带完整 `<!DOCTYPE html><html>...<body>` 包装，导致 `wrapCustomSlideHtml` 跳过母版运行时注入并在导出时报错；剥离外壳仅保留 `<style> + <div class="shXX">` 片段后即刻恢复。
2. **清除 `<figcaption>` 与 `<h1>` 紧邻兄弟 `<span>` 误触门禁**：将图片注记改为普通 `<div>`，角色卡片大名使用独立 `<div class="char-name">`，顺利通过 `validateQuality: true`。
3. **居中图文胶囊 PowerPoint 图标文字触碰（`I-32`）**：v2 实机 PowerPoint 回渲中，P01 / P04 / P05 居中 Flex 胶囊内的 `<svg>` 与 `<span>` 发生轻微锚点触碰；改为 `justify-content: flex-start` + `<div class="pill-text" style="display:block;text-align:left;white-space:nowrap;">` 后在 v3 彻底消除。

## 4. 沉淀：100% 原创可复用《云海浮空治愈系》素材套件

已剥离全部第三方游戏原画与品牌标识，将 **100% 自研原创、零第三方 IP（`thirdPartyIpFree: true`，Apache-2.0）** 的云海浮空治愈系底图、矢量饰件与 3× 透明 PNG 整理入库：

- **套件路径**：[`resources/designer-kits/pastel-cloud-isle/`](../../resources/designer-kits/pastel-cloud-isle/manifest.json)
- **包含内容**：
  - `backgrounds/`（4 张 1600×900 无字治愈系底图：晴空浮云 / 浮空草坪露台 / 暖阳蜜糖浮岛 / 靛蓝新月星夜）
  - `svg/`（6 份原创矢量源：晴空波浪标题饰条、双色星芒簇、手账活页装订环、晴空渐变四节点时间轴轨道、复古电视天线饰头、星夜 `VS` 勋章）
  - `ornaments/`（6 份经 `cli.py svg --scale 3` 生成的 3× 高清透明 PNG PowerPoint 安全饰件）
  - `chartPreset`：预置晴空蓝至暖阳橙 6 阶柱状图色板与静态圆体推荐配置，可直接配合 `nativeCharts: "editable"` 一键生成真 Excel 图表。

<div align="center">
  <img src="../showcase/designer-kits/pastel-cloud-isle-kit.jpg" alt="云海浮空治愈系高定原创素材套件总览（100% 原创无第三方 IP · 案例 03 沉淀）" width="960" />
</div>

## 5. 公开边界复核

- 设计师公开包 `resources/designer-skills/dianshi-qwq/` 保持零修改，持续通过 `verify-public-pack` 校验。
- 本仓库不包含任何第三方游戏角色立绘、官方实机截图、商业字体或含第三方素材的 `.pptx` 文件。

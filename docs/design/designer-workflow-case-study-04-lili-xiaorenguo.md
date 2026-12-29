# 案例 04 · 15 页微缩书桌绘本模板全集与零警告双端精修

> 《粒粒的小人国》（Animula Nook）十五页暖阳微缩手账风高定模板全集制片复盘
>
> 关联分支 `feat/designer-distillation`  
> 关联素材套件 [`resources/designer-kits/miniature-storybook-desk/`](../../resources/designer-kits/miniature-storybook-desk/manifest.json)（100% 原创无第三方 IP · Apache-2.0）  
> 操作规范见 [Amy Designer Workflow](../DESIGNER-WORKFLOW.md)

## 1. 项目背景与演进突破

在完整吸纳 [案例 03（《山海奇旅》15 页）](./designer-workflow-case-study-03-shanhai-qilv.md) 的实战排雷规则后，本案例对《粒粒的小人国》（*Animula Nook*）执行完整八阶段 `dianshi-qwq` 轨道 B 高定制片，实现 **15 页 100% 全原生可编辑、零导出警告（`warnings: []`）、零整页栅格降级、原生双字重圆体零回退、原生可编辑 Excel `<c:chart>` 直通升级** 五项全满贯交付。

本案例重点验证四项工程与美学实践：

1. **双官网交叉视觉与字体取证**：同步勘察中文官网与国际官网，提取统一暖阳微缩书桌色板（`#FFD267` 暖阳金 / `#FFF9EE` 奶油画纸 / `#3A2418` 深可可 / `#3E824F` 晨露叶绿 / `#181624` 星夜暮蓝棕）与标志性手绘金波浪下划线 + 三颗放射水滴星芒 UI 语言。
2. **三路高思考零缺陷首过**：将 `I-31`（纯 HTML 片段）、`I-32`（左对齐图文胶囊）与“角色档案禁用文字旋转”全部前置写入三路并行提示词，首轮即达成 Chromium **15/15 `[CLEAN]`**。
3. **PowerPoint COM 实机精度二次精修**：通过真实 Microsoft PowerPoint COM 1600×900 逐页回渲，精准发现并根治两处跨端细节——P13 Chart.js X 轴自动斜排触发原生图表门控（`I-33`）与 P14 Flex 自适应日期框末位测宽裁切（`I-32`）。
4. **沉淀高通用性暖调原创套件**：剥离全部第三方 IP，沉淀 4 张 1600×900 暖阳微缩书桌/晨露三叶草/蜂蜜手工台/星夜灯串原创背景与 6 套手绘风格 3× 安全饰件。

本文仅公开制片方法、脱敏实机验证数据、工程根因与 100% 原创素材套件预览。官方游戏素材、官网截图与私人 `.pptx` 文件保留在本地私人工作区，不进入公开仓库。

## 2. 15 页零重复版式与全原生文本分布

全套 15 页实现 **15/15 页全部原生可编辑（0 页整页栅格降级）**，累计导出 **212 处原生可编辑文本 Run** 与 **1 处真 Excel `<c:chart>`**，导出警告为 `0`：

| 页码 | 主题任务 | 独立版式架构 | 原生文本 Run |
|---:|---|---|---:|
| P01 | 暖灯书桌全幅封面 | 全幅书桌台灯微缩场景 + 左暖深棕护栏 + 金波浪星芒 + 三枚左对齐图文胶囊 | 5 |
| P02 | 四卷微缩手账目录 | 暖阳书桌画纸底（右缘留白避让陶瓷芽杯）+ 左明信片 + 右四级阶梯索引卡 | 17 |
| P03 | 篇章一手工台扉页 | 暖杏手工台非对称扉页 + 半透明章号 `01` + 右侧拍立得双图错落叠层 | 9 |
| P04 | 尺度转换三大法则 | 晨露三叶草背景 + 左故事主卡（含双微缩比例胶囊）+ 右三阶横栏法则卡 | 15 |
| P05 | 三大核心生活循环 | 1+2 非对称 Bento 视窗（左主循环大窗 + 右双横向精炼循环卡） | 14 |
| P06 | 四维营造星畔家园 | 经典电石四象限环绕结构：双层暖金中心展示窗 + 左右对称四支柱卡片 | 20 |
| P07 | 装扮探索双栏专题 | 50/50 杂志等宽双栏深度专题页（顶全幅 16:9 实景 + 下色系分隔三要点） | 9 |
| P08 | 篇章二星夜邻里扉页 | 高反差星夜暖灯串全幅暗调扉页 + 右侧 2×2 错落金环头像星阵 | 11 |
| P09 | 角色档案一 · 暗调沉浸 | 全幅实景沉浸档案 + 左侧深可可手账卡（复刻官网金波浪 + 三颗水滴星芒） | 13 |
| P10 | 角色档案二 · 浅色画室 | 差异化浅暖画室双栏档案：左胶带画框与调色圆点条 + 右奶油档案卡 | 13 |
| P11 | 2×2 人气邻里矩阵 | 四宫格实景+圆形头像双层手账矩阵（多元原住民人设与角色徽章） | 25 |
| P12 | 体验革新左右对决 | 灰棕传统痛点卡 vs 暖金微缩新范式高光卡 + 中央暖阳金 `VS` 勋章 | 20 |
| P13 | 全球预约跃迁图表 | **左标准 Chart.js → 真 Excel `<c:chart>` 柱状图**（`maxRotation: 0`）+ 右三色 KPI 卡 | 11 |
| P14 | 场景画廊与演进轴 | 上四联场景明信片（带纽扣虚线装饰）+ 下 6 px 暖金 SVG 轨道四节点路标 | 25 |
| P15 | 星光夜茶会收官尾页 | 星夜暖灯串与苔藓萤火沉浸尾页 + 居中仪式感宣言 + 三枚多端收官胶囊 | 5 |
| **合计** | **15 页 15 种独立版式** | **15/15 全原生可编辑 · 0 降级 · 0 导出警告 · 1 真 Excel `<c:chart>`** | **212** |

## 3. 三轮制片闭环与关键排雷（`v1 → v2 → v3`）

| 轮次 | 关键发现与动作 | Chromium 15 页质检 | OOXML & PowerPoint COM 结果 |
|---|---|---|---|
| `v1` | 视觉审校立刻定位相对资源路径需使用 `./assets/images/` 且 `<style>` 顶部需显式声明 `@font-face`（`./assets/fonts/`） | 15/15 骨架 `[CLEAN]` | 修正资源路径与双字重 `@font-face` 后销毁草稿会话 |
| `v2` | 全 27 份素材与 `AnimulaRound` 完整加载；**PowerPoint COM 实机回渲精准抓出两处跨端细节**：P13 X 轴自动斜排触发 `special-axis:x` 门控；P14 Flex 自适应 `.date` 容器在 PowerPoint 测宽下末位裁切（`2025.09` → `2025.0`） | 15/15 `[CLEAN]` | `usedTypefaces: ["AnimulaRound"]`，`comCharts: 0`（P13 暂保高清位图） |
| **`v3`（终版）** | P13 X 轴缩短标签并设 `maxRotation: 0, minRotation: 0, autoSkip: false`；P14 `.date` 显式加宽至 `width: 240px`；清理旧草稿保留唯一终版会话 | **15/15 `[CLEAN]`** | **`warnings: []`、`totalEditableTextRuns: 212`、`nativeChartCount: 1`、`embeddedWorkbookCount: 1`、`comCharts: 1`** |

### 3.1 官网字体取证与 `AnimulaRound` 双字重嵌入

官网实机取证确认中文与国际站点主视觉及界面主要使用圆润终端圆体风格（汉仪幼圆 / 方正爽趣体系）。轨道 B 选用气质高度贴合、具备 SIL OFL 1.1 开源授权且 `fsType=0` 的静态 TrueType 源字体 `ChillRoundGothic`（Regular 400 + Bold 700），经 `scripts/designer-workflow/cli.py fonts` 构建统一家族 `AnimulaRound`：

- `AnimulaRound-Regular.ttf`：`3,143,832` B（2.998 MiB），覆盖 **6,890** 码位（GB2312 6,763 汉字 + 95 ASCII + 23 中文标点 + 终稿 806 唯一字符），`missingCount: 0`。
- `AnimulaRound-Bold.ttf`：`3,077,488` B（2.935 MiB），覆盖 **6,890** 码位，`coverageDifferenceCount: 0`，`manuscriptMissingCount: 0`。
- 终版 `.pptx`（`23,024,776` B / 21.96 MB）OOXML 核验：`embeddedFontCount: 2`，`usedTypefaces: ["AnimulaRound"]`，PowerPoint COM 实机全 15 页零宋体回退。

### 3.2 根因回流摘要（详见 `generation-issue-log.md`）

- **`I-33`（Chart.js X 轴自动斜排阻断原生图表升级）**：当分类标签略宽导致 Chart.js 自动旋转 X 轴刻度（`scale.labelRotation > 0`）时，保真门控 `chart-extractor.ts` 会标记 `unsupported-features:special-axis:x` 并保守回落为高清位图；通过精炼标签长度并显式配置 `maxRotation: 0, minRotation: 0, autoSkip: false`，即可在 Chromium 与 PowerPoint 双端保持水平锐利排版并 100% 直通升级为原生可编辑 Excel `<c:chart>`。
- **`I-32`（Flex 收缩宽度文字框在 PowerPoint 测宽裁切）**：`display: flex; flex-direction: column; align-items: center;` 下的无显式宽度短数字框（如 `2025.09`）在 Chromium 中恰好包裹文本，但 PowerPoint 文本盒内边距测宽略宽导致末位数字被截断；显式赋予足够宽度（如 `width: 240px; text-align: center;`）即可在双端 100% 完整显示。

## 4. 沉淀：100% 原创可复用《暖阳微缩手账书桌》素材套件

已剥离全部第三方游戏原画与角色素材，将 **100% 自研原创、零第三方 IP（`thirdPartyIpFree: true`，Apache-2.0）** 的暖阳书桌、晨露花园、蜂蜜手工台与星夜灯串底图及手绘饰件整理入库：

- **套件路径**：[`resources/designer-kits/miniature-storybook-desk/`](../../resources/designer-kits/miniature-storybook-desk/manifest.json)
- **包含内容**：
  - `backgrounds/`（4 张 1600×900 无字治愈系微缩实景底图：暖阳橡木书桌与陶瓷芽杯 / 晨露三叶草奶油画纸 / 暖杏手工台纽扣毛线 / 星夜暖灯串与萤火苔藓）
  - `svg/`（6 份原创矢量源：手绘暖金波浪下划线、三颗放射水滴星芒、手作纽扣虚线分隔条、6 px 暖金四节点时间轴轨道、暖阳金 `VS` 勋章、星夜收官金星波浪纹饰）
  - `ornaments/`（6 份经 `cli.py svg --scale 3` 生成的 3× 高清透明 PNG PowerPoint 安全饰件）
  - `chartPreset`：预置暖阳金至陶土橙 6 阶柱状图色板与水平零旋转配置，开箱支持 `nativeCharts: "editable"`。

<div align="center">
  <img src="../showcase/designer-kits/miniature-storybook-desk-kit.jpg" alt="暖阳微缩手账书桌高定原创素材套件总览（100% 原创无第三方 IP · 案例 04 沉淀）" width="960" />
</div>

## 5. 公开边界复核

- 设计师公开包 `resources/designer-skills/dianshi-qwq/` 保持零修改，持续通过 `verify-public-pack` 校验。
- 本仓库不包含任何第三方游戏角色立绘、官网实机截图、商业字体或含第三方素材的 `.pptx` 文件。

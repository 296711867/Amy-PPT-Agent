# 案例 02 · 12 原型零重复与双端根因回流

> 《金铲铲之战》十二页黑金海克斯高定演示文稿与多模板合集制片复盘
>
> 关联分支 `feat/designer-distillation`  
> 关联素材套件 [`resources/designer-kits/hextech-black-gold/`](../../resources/designer-kits/hextech-black-gold/manifest.json)（100% 原创无第三方 IP · Apache-2.0）  
> 操作规范见 [Amy Designer Workflow](../DESIGNER-WORKFLOW.md)

## 1. 项目背景与目标

在 [案例 01（《星布谷地》八页圆黑暖童话）](./designer-workflow-case-study.md) 跑通 Amy Designer Workflow 1.0 后，本案例检验同一套八阶段工作流与设计师包 `dianshi-qwq` 在**高信息密度、深色金属质感、全 12 套版式原型零重复**场景下的复现能力与工程边界。

本次交付同时承担三项工程验证目标：

1. **全原型覆盖**：单套 12 页（1600×900）完整跑遍 `dianshi-qwq` 的全部 12 套可执行版式原型（`A01`–`A12`），做到相邻零重复、页页可复用作高定母版。
2. **真原生表格实机验证**：在 P11 引入原生 HTML `<table>` → DrawingML `<a:tbl>`（5 行 × 3 列共 15 个可编辑单元格），检验 PowerPoint 实机表格边框与列对齐保真度。
3. **反哺引擎与原创套件**：将制片过程中定位的底层兼容缺陷回流至核心导出器与工作流 CLI，并剥离全部第三方 IP，将 100% 原创的黑金海克斯舞台底图、几何矢量饰件与细线贴图沉淀为公开可复用素材套件。

本文仅公开制片方法、工程根因、脱敏验证数据与 100% 原创素材套件预览。官方游戏角色立绘、实机截图、私人 PPTX 与双端真实画面对照图保留在本地私人工作区，不进入公开仓库。

## 2. 12 页零重复原型矩阵（`A01`–`A12` 全覆盖）

全套围绕 `dianshi-qwq` 的 `fantasy-dark-gold` 视觉家族构建统一设计系统（`#0A0D1C` 暗靛舞台 / `#15182B` 暗靛卡片 / `#EAC478` 主鎏金 / `#F7E39C` 亮香槟金 / `#56CFE1` 海克斯青 / `#F5EFE0` 象牙主文），严格遵循零陋习门禁（全页字号 ≥20 px、零页脚页码、零英文眉标与伪胶囊、零 Emoji、100% 原生可编辑文本与真表格）。

| 页码 | 主题任务 | 原型 | 核心构图与工程验证点 | 原生文本 Run |
|---:|---|---|---|---:|
| P01 | 全屏主视觉封面 | `A01` | 纯净视觉底图 + 分段暗靛遮罩（标题区不透明度 0.78–0.86）+ 居中亮金大标与金钻收束线 | 2 |
| P02 | 四列竖向人物导览目录 | `A05` | 四等宽纵向人物通道（`#80683E` 边框与分隔）+ 顶部统一鎏金饰条 | 13 |
| P03 | 斜切双分章节过渡页 | `A08` | 左侧视觉区 + 全高鎏金斜切条 + 右侧可编辑香槟金章节编号 `01` 与导语 | 4 |
| P04 | 中央异形套框四象限 | `A10` | `cli.py frame` 4-邻域 BFS 真实 Alpha 内窗合成六边金框 + 四角对称无框流程 | 17 |
| P05 | 皇冠错落三列图鉴 | `A12` | 中央卡片抬升 36 px 皇冠节奏 + 三列高挑卡片 + PowerPoint 安全细金分隔线 | 13 |
| P06 | 镜像棋盘格矩阵 | `A07` | 左右镜像 2×2 `[图标\|文字]` 棋盘结构 + 中央聚焦主视觉 + 底部细金收束 | 14 |
| P07 | 双阵营对峙 VS 页 | `A04` | 左暖金 vs 中轴金青菱钻竖线 vs 右海克斯青对峙双栏与双色短横线 | 22 |
| P08 | 原则横幅与双栏配装 | `A09` | 左上原则横幅（含竖向细金分隔）+ 左下攻防双栏（细灰横隔）+ 右侧高挑展示卡 | 22 |
| P09 | 四行阶梯图文条列 | `A06` | 四行左右交替阶梯缩进 + 独立金/青序号底板与竖向细隔线 + 高清图标 | 17 |
| P10 | 左大右三画廊判读 | `A11` | 左侧 16:9 纯净大图与判读框 + 右侧三张纵向等距图鉴卡（底部 `y=808` 精确齐平） | 13 |
| P11 | 丝带牌匾原生真表格 | `A03` | 鎏金勋章丝带双层暗靛牌匾 + **5×3 原生 `<a:tbl>` 真表格**（ECMA-376 合规边框） | 16 |
| P12 | 非对称收尾与致谢 | `A02` | 左侧大标、金钻细线与致谢落款（实机编辑探针锚点）+ 右侧鎏金双框聚焦收束 | 3 |
| 合计 | 12 原型零重复 | `A01`–`A12` | 12 页全原生可编辑（0 页整页栅格降级） | **156** |

## 3. 两轮制片、多模型对抗审校与评价演进

评价与问题清单由 **GPT-6.3-Astra 高思考双端视觉审核** 与 **ZCode GLM-5.4 独立审稿** 联合产出，并结合 `scripts/designer-workflow/cli.py verify --delivery final` 的 8 项实机硬验收结果综合放行。

| 版本 | GPT-6.3-Astra 评价 | ZCode GLM-5.4 复核 | `cli.py verify --delivery final` | 制片状态 |
|---|---:|---|---|---|
| v1 | 86/100 | 检出 P03 左缘细边、P05 侧卡边框偏弱、P11 第三列表头对齐 | 暴露中文字体回退、P11 黑框与多处 1–2 px 细线消失 | 定位两大底层根因（`I-29` / `I-30`），进入全面精修 |
| v2（终版） | **96/100（PASS，0 P0 / 0 P1）** | 全部建议已采纳合并 | **8/8 PASS · 12/12 ROI PASS** | 通过终审，沉淀原创套件并回流引擎修复 |

v1 至 v2 核心修复项：

- **根因级修复 `I-29`**：从 Google 可变字重实例切换为原生静态 TrueType 开源字体（`Sarasa UI SC`，SIL OFL 1.1，`fsType=0`），补齐 `OS/2.ulCodePageRange1` CP936 位与 Windows `zh-CN`（`0x0804`）分字重名称记录，彻底消除未预装中文 Windows PowerPoint 的宋体回退与乱码。
- **根因级修复 `I-30`**：修正原生 `<a:tbl>` 单元格 `<a:tcPr>` 子节点顺序（`<a:lnL/R/T/B>` 置于 `<a:solidFill>` 之前），恢复 P11 原生表格自定义鎏金边框与列内边距。
- **9 组 PowerPoint 安全细线替换**：针对 P05 / P07 / P08 / P09 / P10 实机退化的 1–2 px 细线，按 3× 透明 PNG 替换，跨端像素差降至 `0.0`。
- **构图与对比度精修**：P01 升级分段暗靛遮罩使标题对比度 ≥7.7:1；P03 提亮 `01` 至 `#B69D6D` 并移除 `aria-hidden` 恢复原生可编辑导出、裁除素材左缘 44 px 细边；P05 中央卡片皇冠抬升加大至 36 px、侧卡边框提亮至 `2px #9F844F`；P10 右侧三卡与左侧底部在 `y=808` 精确齐平。

## 4. 官网字体取证与根因 `I-29`（简体中文 Windows 嵌入字体回退）

### 4.1 官网三层字体取证

在阶段 02 使用 `amy_extract_web_assets` 对目标官网执行 `fontEvidence` 三层检查，确认官网使用系统字体回退栈（`"Microsoft YaHei"`, `Arial`, `sans-serif`），未下发专属商业 Webfont。

按工作流规范，轨道 B 为本项目选择气质匹配的 SIL Open Font License 1.1 原生静态 TrueType 中文字体来源（`Sarasa UI SC` Regular / Bold，基于思源黑体字形，`fsType=0`），派生统一双字重项目家族 `SpatulaSans`（Regular 400 + Bold 700，双文件各覆盖 **7,549** 个码位，完整覆盖 GB2312 一二级 6,763 汉字与全部终稿字符，双字重覆盖差异为 `0`）。

### 4.2 六步 A/B 隔离定位的三重根因

在 v1 实机验收中，即使已套用案例 01 的 EOT 端序修复（`I-27`），在**未预装目标字体的简体中文（`0x0804`）Windows PowerPoint** 中仍观测到宋体回退；通过六轮控制变量隔离实验（覆盖 `AddFontMemResourceEx`、`TTLoadEmbeddedFont`、`OS/2` 代码页位、可变字体实例与 `name` 表语言 ID），精确锁定三项叠加原因：

1. **`fontTools.subset` 清除了 `OS/2.ulCodePageRange1` 的 CP936 位（`0x00040000`）**：子集仅包含 GB2312 汉字区（16–87 区）与少量标点时，`fontTools.subset` 重算代码页位图并把 CP936 清回 `0x1`，导致 Windows GDI 仅注册单面非 CJK 字体（`numFontsAdded=1`）而非完整横/纵双面 CJK 字体（`numFontsAdded=2`）。
2. **简体中文 Windows（`0x0804`）双字重 `name` 表与 `nameID=16` 冲突**：当同一未安装 ASCII 家族同时嵌入 Regular 与 Bold 两份 EOT 时，若缺少 `(3, 1, 0x0804)` 记录，或该语言下的 `nameID=16`（Typographic Family）与 `(3, 1, 0x0409)` 英文家族名完全相同，简体中文版 PowerPoint 的 DirectWrite/GDI 私有字体查找会触发碰撞并静默回退至宋体；保持 `(3, 1, 0x0409)` 绑定共同家族名（Regular `FullName = family`、Bold `FullName = family Bold`），同时在 `(3, 1, 0x0804)` / `(3, 1, 0x0404)` 写入区分于英文家族的本地化家族名（`nameID=16 = "<Family> ZH"`、`nameID=4 = "<Family> ZH <Style>"`、`nameID=1 = "<Family> <Style>"`、`nameID=2 = "Regular"`）后，经 Windows PowerPoint COM 实机复测，Regular 400 与 Bold 700 均 100% 原生锐利渲染。
3. **可变字体双字重实例化的 GID 错位风险**：对 Google Variable CJK 字体（`fvar`）分别静态实例化 Regular 与 Bold 并在 PowerPoint 中作为同家族双字重嵌入时，Regular 文本出现字形错位乱码；改用**原生静态 TrueType** 开源字体来源后完全消除。

上述根因已全部回流至 `scripts/designer-workflow/fonts.py` 与 `scripts/designer-workflow/test_workflow.py`（详见 [生成链路问题台账](./generation-issue-log.md) `I-29`）。

## 5. 根因 `I-30`：原生 DrawingML 表格 `<a:tcPr>` 子节点顺序违规

### 5.1 现象与定位

P11 在 Chromium 中呈现深靛卡片配清晰细金单元格线与表头加粗金线，但由 `@arcsin1/html2pptx@0.2.1` 直接导出的原生 `<a:tbl>` 在 PowerPoint 中打开后，自定义金线全部消失并变成刺眼的默认纯黑网格线。

检查上游 `ooxml-writer` 源码及导出的 `ppt/slides/slide11.xml` 发现：每个单元格的 `<a:tcPr>` 将 `<a:solidFill>` 输出在了 `<a:lnL>/<a:lnR>/<a:lnT>/<a:lnB>` **之前**。这直接违反了 **ECMA-376 Part 1 §21.1.3.17 `CT_TableCellProperties`** 的 `<xsd:sequence>` 顺序规定（边框 `<a:ln*>` 必须严格位于填充 `EG_FillProperties` 之前）。PowerPoint 严格按 Schema 解析，丢弃乱序的 `<a:ln*>` 并回退到默认黑框。

### 5.2 回流核心导出器修复

新增纯函数模块 `src/main/io/html-pptx/table-ooxml-normalizer.ts`，并接入共享导出瓶颈 `src/main/io/export-handlers.ts`（同时惠及 Web 工作台一键导出与 MCP `amy_export_deck`）：

- 仅解析 `<a:tbl>` 内 `<a:tcPr>` 的**直接子元素**（确保嵌套在 `<a:lnL>` 内部的线色 `<a:solidFill>` 不被误拆），按 ECMA-376 顺序将 `<a:lnL/R/T/B/TlToBr/BlToTr>` 与 `<a:cell3D>` 稳定排在 `EG_FillProperties`（`<a:solidFill>` 等）之前。
- 对已合规的 `<a:tcPr>`、自闭合 `<a:tcPr/>` 与非表格 `<a:spPr>` 保持逐字节不变（幂等），且无表格修改时不重写压缩包；保留 `ppt/media/*` 零压缩等级与 `ppt/fonts/*` 原始字节。
- 配套完整单元测试 `tests/unit/html-pptx/table-ooxml-normalizer.test.ts`（详见 [生成链路问题台账](./generation-issue-log.md) `I-30`）。

## 6. 终版实机验收数据（`cli.py verify --delivery final`）

### 6.1 八项实机总览

| 检查项 | 状态 | 实测关键指标 |
|---|---|---|
| `ooxml` | `passed` | 12 页 · **156** 可编辑文本 Run · 2 份 `.fntdata`（Regular + Bold）· 仅引用 `SpatulaSans` · 0 警告 |
| `chromiumCoverage` | `passed` | 12/12 页 1600×900 完整覆盖，0 缺失 0 异常 |
| `powerpointRender` | `passed` | Windows PowerPoint COM 12/12 页 1600×900 实机回渲，`Embedded=-1` / `Embeddable=-1` |
| `fontEmbedding` | `passed` | `SpatulaSans` Regular & Bold 双槽位与 COM 嵌入状态一致 |
| `fontNotPreinstalled` | `passed` | 核查 553 条系统注册表项与 541 个字体文件，`installedFamilies=[]`（确认零预装） |
| `editReopen` | `passed` | P12（`TextBox 6`）追加原稿未出现的生僻汉字“璀璨” → 保存关闭重开：`edited=True`、`persisted=True`、`eastAsianFamily=SpatulaSans` |
| `regionContrast` | `passed` | **12/12 ROI 全通过**（全部 4/4 分段连续，其中 8 处跨端亮度差为 **`0.0`**） |
| `comparisons` | `passed` | 12/12 页左右并排 Chromium × PowerPoint 对照图完整生成 |

终版原生 `.pptx` 体积 `15,809,828` B（15.08 MB），`summary.finalDeliveryVerified = true`。

### 6.2 十二处校准 ROI 双端像素对照（全量脱敏读数）

| ROI 标识 | 页码 | Chromium 对比度 Δ | PowerPoint 对比度 Δ | 跨端差值 \|Δ\| | 分段连续性 | 结果 |
|---|---:|---:|---:|---:|---:|---|
| `p02-header-gold-line` | P02 | 84.6 | 85.0 | 0.4 | 4/4 | `passed` |
| `p04-hex-frame-top-rim` | P04 | 113.3 | 113.7 | 0.4 | 4/4 | `passed` |
| `p05-left-portrait-rule` | P05 | 76.3 | 76.3 | **0.0** | 4/4 | `passed` |
| `p05-center-portrait-rule` | P05 | 101.4 | 101.4 | **0.0** | 4/4 | `passed` |
| `p07-duel-center-divider` | P07 | 101.7 | 102.0 | 0.3 | 4/4 | `passed` |
| `p07-strategy-gold-rule` | P07 | 88.0 | 88.0 | **0.0** | 4/4 | `passed` |
| `p07-strategy-cyan-rule` | P07 | 75.0 | 75.0 | **0.0** | 4/4 | `passed` |
| `p08-banner-divider` | P08 | 54.5 | 54.5 | **0.0** | 4/4 | `passed` |
| `p09-divider-gold` | P09 | 64.0 | 64.0 | **0.0** | 4/4 | `passed` |
| `p09-divider-cyan` | P09 | 53.5 | 53.5 | **0.0** | 4/4 | `passed` |
| `p10-observation-rule` | P10 | 87.0 | 87.0 | **0.0** | 4/4 | `passed` |
| `p11-table-header-rule` | P11 | 82.1 | 104.5 | 22.3 | 4/4 | `passed` |

> P11 `p11-table-header-rule` 为原生 DrawingML `<a:tbl>` 表头 2 px 金线（25,400 EMU `#A7894C`），在 PowerPoint 矢量渲染下锐度略高于 Chromium 抗锯齿采样的 82.1（均远超 35.0 阈值且 4/4 分段完整）。

## 7. 沉淀：100% 原创可复用《黑金海克斯》素材套件

为让后续任意电竞、策略、奇幻或高端发布会主题都能直接复用本次打磨成熟的视觉底座，本案例已剥离全部游戏官方素材，将 **100% 自研原创、零第三方 IP（`thirdPartyIpFree: true`，Apache-2.0）** 的高定舞台底图、几何矢量饰件与 PowerPoint 安全细线整理入库：

- **套件路径**：[`resources/designer-kits/hextech-black-gold/`](../../resources/designer-kits/hextech-black-gold/manifest.json)
- **包含内容**：
  - `backgrounds/`（6 张 1600×900 无角色暗金舞台底图：通用舞台 / 中央六边光晕 / 金青双阵营对峙 / 非对称收尾 / 镜像章节 / 深暗表格专版）
  - `svg/`（10 份原创几何矢量源：六边异形套框、双宽页头金饰、封面/尾页金钻分割线、对峙中轴、斜切金条、勋章丝带、渐变暗罩等）
  - `ornaments/`（19 份 3× 高清透明 PNG：10 份装饰主件 + 9 份经实机验证的 PowerPoint 零消失细线，其中 `hex_frame_master.png` 可直接送入 `cli.py frame` 执行任意新图的 BFS 内窗合成）

<div align="center">
  <img src="../showcase/designer-kits/hextech-black-gold-kit.jpg" alt="黑金海克斯高定原创素材套件总览（100% 原创无第三方 IP）" width="960" />
</div>

## 8. 工程锚点与公开边界

### 本次新增与加固的仓库能力

- `src/main/io/html-pptx/table-ooxml-normalizer.ts` — ECMA-376 `<a:tcPr>` 子节点重排模块（修复 `I-30`）
- `src/main/io/export-handlers.ts` — 导出落盘前自动执行原生表格 OOXML 规范化
- `tests/unit/html-pptx/table-ooxml-normalizer.test.ts` — 表格边框顺序、幂等性、非表格隔离与 PPTX 打包往返回归
- `scripts/designer-workflow/fonts.py` & `test_workflow.py` — 保留 `OS/2` CP936 位、规范 Regular `FullName`、写入 Windows `zh-CN`/`zh-TW` 分字重名称记录并提示可变字体双字重风险（修复 `I-29`）
- `resources/designer-kits/hextech-black-gold/` — 100% 原创无第三方 IP 黑金海克斯可复用素材套件

### 公开边界复核

- 设计师公开包 `resources/designer-skills/dianshi-qwq/` 保持零修改，持续通过 `verify-public-pack` 固定白名单与隐私检查。
- 本仓库不包含任何第三方游戏角色立绘、实机截图、商业字体或含第三方素材的 `.pptx` 文件。

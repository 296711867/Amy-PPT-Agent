/**
 * Amy-PPT v7.0 SKILL.md Generator
 * Generates concrete, style-specific, anti-habit-compliant SKILL.md playbooks for all 40 styles,
 * preserving each style's design tokens while injecting exact v7.0 spatial DNA, header signature,
 * cover/TOC/divider/content archetypes, surface material, visual motif, and breathing-room rules.
 */

const COVER_DESC = {
  'horizon-glow': '地平线聚光（上空下景宽阔横幅，居中主标 + 低透明径向光晕 + 三层几何地平线）',
  'editorial-split-stripe': '编辑式分幅（左文右材质 2:1 非对称分幅，12px 垂直结构分界线 + 右侧线性视觉母题）',
  'swiss-overlapping-rings': '瑞士重叠圆（左侧强文字排版 + 右侧实心圆与细线空心圆交叠，整页留白超 50%）',
  'arch-bleed-band': '拱门出血构图（左侧沉稳信息区 + 右侧自然出血至底边的双层圆拱视觉画框）',
  'oriental-scroll-seal': '东方卷轴印章（右题左景，逐字竖排主标 + 题签细线 + 朱砂方印 + 左侧留白与山势）',
  'hud-corner-monolith': '工程控制台（四角定位折线框 + 左侧硬朗标题 + 右侧低透明工程网格与技术线框主体）',
  'academic-double-frame': '学术双框（4px 外框 + 1px 内框严格轴线对称，居中主标配细线分隔，克制庄重）',
  'magazine-giant-type': '杂志巨型字（文字本身即主视觉，两行 96–108px 错位基线超大标题 + 局部关键词主色突出）',
  'brutalist-poster': '新粗野海报（2.5px 硬边实线框 + 偏移实体色块阴影 + 几何点阵/孟菲斯元素，强视觉冲击）',
  'chalkboard-frame': '经典框式画册（双线虚框/报刊栏框/节气月窗构图，强主题沉浸氛围与清晰居中/非对称排版）',
  'editorial-masthead': '报头编辑画册（顶部双细线报头 + 大留白主标 + 右侧行业专属精密几何线稿，杂志级克制感）',
  'speed-arc-hud': '仪表弧线 HUD（左侧硬朗主标 + 右侧多层同心速度弧/波形与精密坐标刻度，科技路演高燃视觉）'
}

const TOC_DESC = {
  'vertical-rl-scroll': '古典竖排卷轴（右侧竖排「目录」+ 四条自右向左逐字竖排题签，细线贯穿）',
  'hex-medallion-4col': '四列六边形徽章（横向四卡 + 顶部 SVG 六边形图标徽章，无重型 3D 阴影）',
  'chamfer-hud-2x2': '切角 HUD 双栏矩阵（2×2 切角多边形容器，左侧大号序号 + 右侧横向章节名）',
  'capsule-hairline-4col': '无框胶囊细线列（彻底去掉整张白卡，用顶部胶囊头 + 1px 竖向细线划分四列）',
  'ring-dotted-rail': '左圆环右虚线引线（左侧圆环承载「目录」，四条虚线引导线连接右侧编号与标题）',
  'academic-grid-cards': '学术双栏编号栅格（2×2 极细边框结构卡，左上 54px 序号配局部上沿强调线）',
  'slanted-parallelogram': '斜切平行四边形卡（SVG 平行四边形几何底块 + 保持水平可读的正文字体）',
  'editorial-offset-list': '大留白阶梯偏移列表（左上「目录」锚点 + 右侧四行阶梯错位横排，行尾细线收束）',
  'brutalist-stacked-blocks': '新粗野阶梯块（左竖「目录」+ 右侧四条硬边偏移编号横条，强节奏感）',
  'wavy-ribbon-4col': '波浪彩带四列（顶部居中「目录」+ 贯通正弦彩带托起 01–04 圆形节点与四列大纲）',
  'masthead-index-rows': '报刊双栏索引（2×2 大号衬线/等宽编号配上下细栏线与右侧箭头锚点，优雅严谨）',
  'chalkboard-dashed-grid': '虚线方格矩阵（2×2 虚线 SVG 边框方格 + 圆形编号徽章与手绘箭头引导）'
}

const DIVIDER_DESC = {
  'bare-giant-gradient-num': '裸露巨幅渐变数字（居中 220–300px 超大章节号 + 居中章节标题，整页极度留白换气）',
  'double-frame-card': '双框浮雕结构卡（前后错位双矩形框承托大号序号与标题，严密对称）',
  'diagonal-chevron-band': '斜角折带箭头分割（左侧三层 SVG 折带箭头 + 右侧超大序号与章节标题）',
  'overlapping-circle-anchor': '相交圆环视觉锚点（左侧大号数字与标题 + 右侧实心与空心双圆交叠平衡）',
  'vertical-seal-plaque': '竖排印章人文扉页（右侧竖向题签逐字排标题 + 编号与朱砂方印 + 左侧大面积留白）',
  'dark-ring-spotlight': '暗场同心环聚光（深色聚光底 + 同心精密刻度环居中环抱章节号与标题）',
  'ceremonial-double-rule': '庄重双细线金轨（居中章节号与主标，下方双细线配中心菱形锚点对称收束）',
  'left-bleed-monolith': '左侧出血巨块（左侧出血至边缘的高对比主色块承托超大序号，右侧净底放标题）',
  'selection-box-focus': '锚点选框聚焦（8 个精准矢量选框角标框住章节标题 + 左侧竖向编号胶囊，现代极简）',
  'brutalist-split-slab': '新粗野硬分割（38:62 高对比左右切分，左巨号硬阴影色块 + 右硬边主体标题卡）',
  'concentric-seal-ring': '双框同心印章（经典双线外框 + 居中同心虚线环包裹圆形编号印章 + 下方大气标题）',
  'ruler-chevron-band': '刻度折带箭头（贯通中轴的像素刻度标尺 + >>>> 折带箭头引出大号章节号与标题）'
}

const CONTENT_DESC = {
  'dual-line-vs': '双渐变折线对比板（左右双面板顶部渐变折线 + 下方成对柱图 + 中央双向箭头）',
  'gantt-12': '12 列甘特路线图（左任务列 + 右 12 个中文月度网格 + 进度条与菱形里程碑）',
  'unit-area': '象形单位矩阵 + 面积曲线（左 10×10 几何象形占比矩阵 + 右核心指标条与零基线面积图）',
  'sine-timeline': '正弦波浪时间轴（贯穿画面的平滑波浪路径 + 上下交替 6 个里程碑节点）',
  'ortho-tree': '左核心正交分支树（左总控节点通过纯正交 90° 折线展开右侧 4 条一级/二级能力分支）',
  'compass-2x2': '中心罗盘四象限（正交双轴 + 中央圆环罗盘 + 四象限避让圆心的高清分区）',
  'arc-3v3': '左右三对三虚线弧对比（左右 3 组严格按行对齐的对照项，以虚线贝塞尔弧收束至中央对照圆）',
  'time-spine': '中轴交替时间脊（中央垂直时间脊轴 + 左右交替分布的 5 个关键里程碑）',
  'chamfer-bento': '三列切角梯形头 Bento（SVG 切角外框与梯形顶头 + 上大指标/下双要点分层，禁二次嵌套小卡）',
  'editorial-4col': '无框四栏社论（零卡片背景，仅以 1px 竖向细线 + 68px 序号划分四栏杂志版面）',
  'stacked-table': '堆叠柱图 + 对齐明细表（左三段堆叠柱状图 + 右同源右对齐等宽数字明细表）',
  'radial-core': '同心环核心辐射（中央核心双环 + 左右对称 6 节点短折线辐射，环线严居文字下方）',
  'conversion-funnel': '五阶转化漏斗（左 5 层对称梯形漏斗 + 右虚线引出阶段通过率徽章与洞察说明）',
  'pyramid-4tier': '四层战略金字塔（居中 4 层明度递进金字塔 + 左右交替水平折线阐释）',
  'donut-gauge-2x2': '2×2 环形进度仪表（四组精密双轨 SVG 圆环百分比指标 + 右侧结论短文）',
  'stepped-staircase': '五阶递增 KPI 阶梯（自左向右攀升的五列色块阶梯 + 顶部独立超大关键数字）',
  'progress-ranking': '总指标 + 五项水平占比条（左超大北极星指标卡 + 右五条高对比水平进度排名）',
  'cycle-5node': '五节点环形闭环（中央核心圆环 + 外围五边形极坐标节点与顺时针弧形箭头）'
}

const HEADER_DESC = {
  'accent-bar': '左侧主色竖条（9×50px 竖条 + 单行 44–46px 粗体主张标题）',
  'bottom-gradient-rule': '底部渐变强调线（无左侧色块，标题下方铺设由主色渐隐至透明的 5px 渐变线）',
  'double-vertical-bars': '双竖线庄重标头（主副双细竖线并列锚定单行标题，突出学术/政务/工程秩序）',
  'num-pill-inline': '前置序号胶囊（左侧紧凑业务模块序号胶囊 + 单行主张标题，绝不填入页码）',
  'hairline-full-underline': '通栏极细底线（全宽 1px 极细底线叠加起点 96px 实线强调，极致咨询/社论克制感）',
  'hud-bracket-tag': '工程折角标头（左右开口 SVG 折角括号轻盈包裹单行标题，强化精密科技质感）',
  'brutalist-tag-rule': '硬边标签底线（左侧实色硬边序号块 + 粗实线底轨锚定单行粗体主张标题）',
  'double-editorial-rule': '双线报头标头（上下极细报刊双栏线 + 左侧菱形锚标，凸显典雅杂志/报告秩序）'
}

const SURFACE_DESC = {
  flat: '纯色平面（无多余阴影与渐变，依靠精确留白、字阶与 1–2 色对比建立层级）',
  paper: '暖纸质感（米白/雅灰纸底配极淡 1px 细线，克制温和、长时间阅读无疲劳感）',
  glass: '轻玻璃通透（浅渐变底面 + 高透明度白卡 + 1px 亮描边，不依赖易失效的复杂模糊滤镜）',
  gradient: '商务柔和渐变（两至三色标定向柔和渐变，内页保持 80%+ 净底高对比）',
  night: '暗夜聚光（深邃暗底 + 局部低透明径向聚光，只让标题、数据与细边界发光）',
  hud: '工程线框 HUD（低透明正交网格 + 切角多边形 + 精细定位折角）',
  'silk': '绢纸东方（温润宣纸/青瓷浅底 + 低饱和晕染山势层次，雅致留白）',
  'champagne': '香槟金属（暖白或深底配三段克制金色渐变与双细线，拒绝俗气浮雕特效）',
  'brutalist': '新粗野硬边（干净画布 + 2.5px 实黑描边 + 5px 零模糊实色偏移阴影，视觉锋利）',
  'chalkboard': '哑光黑板（深墨绿黑板底面 + 精细粉笔虚线边框 + 暖金/纯白高对比板书层级）',
  'newspaper': '报刊典籍（温润羊皮/燕麦底面 + 双细线报刊外框与极淡竖向栏线，书卷雅正）',
  'cybergrid': '暗场微网格（深暗底面 + 超细像素坐标点阵与高对比锐线框，赛博/智驾精密质感）'
}

const MOTIF_DESC = {
  rays: '单焦点放射细射线',
  sketch: '轻盈手绘双线与简笔线稿',
  rings: '实心圆与极细空心圆交叠',
  pulse: '精密心电折线与细胞点阵',
  orbit: '椭圆轨道与三点星轨节点',
  leaf: '克制贝塞尔植物叶片轮廓',
  contour: '柔和多层级地形等高线',
  skyline: '三层极简几何建筑天际线',
  ribbon: '流畅双色渐变几何飘带',
  'double-rule': '双细线对称短线与中心菱形',
  grid: '低透明局部正交工程网格',
  seal: '传统朱砂方印与竖向题签细框',
  mountain: '三至五层水墨贝塞尔远山',
  lotus: '旋转对称敦煌莲瓣几何纹',
  network: '稀疏几何拓扑节点网络',
  circuit: '90° 正交精密电路与圆焊点',
  prism: '三至七面扁平几何晶面折光',
  bars: '等间距柱形与阶梯数据轮廓',
  brackets: '四角工程定位折角与开口框',
  waves: '平缓连续的声波/能源曲线'
}

export function buildV7SkillMarkdown(base, dna) {
  const c = base.colors
  const isCorporateClean = base.style === 'corporate-clean'
  const extraCorporateLines = isCorporateClean
    ? '\n- **克制密度专规**：不要把每个要点都拆成卡片，默认低到中密度；不要用圆角过大或阴影过重的卡片，优先用 1px 细线、表格行与留白组织商业汇报内容。'
    : ''

  const styleDontLines = (base.styleDonts || []).filter(Boolean)
  const mergedDonts = Array.from(
    new Set([
      ...styleDontLines,
      '严禁全篇连续两页复用同一套卡片网格骨架，必须跨结构族交替排布',
      '严禁引入超出本风格色系的彩虹多色卡片与刺眼白底 Excel 框',
      '严禁使用 Photoshop 3D 浮雕、复杂光晕滤镜或任何外部依赖素材'
    ])
  )

  return `${base.name.zh}（${base.name.en}）面向「${base.category}」场景打造。${base.description}

## 设计令牌（Design Tokens）

- **封面视觉底色**：\`${c.coverBg1}\` → \`${c.coverBg2}\`（封面主字 \`${c.coverText}\`）
- **内页净底画布**：\`${c.pageBg}\`（卡片/面板 \`${c.cardBg}\`，细边界 \`${c.border}\`）
- **核心双色系统**：主色 \`${c.primary}\`（浅阶 \`${c.primarySoft}\`）+ 强调色 \`${c.accent}\`（浅阶 \`${c.accentSoft}\`）
- **文字对比阶梯**：正文主墨 \`${c.textMain}\`，次级说明 \`${c.textMuted}\`
- **表面材质（Surface）**：\`${dna.surface}\` — ${SURFACE_DESC[dna.surface] || dna.surface}
- **视觉母题（Motif）**：\`${dna.motif}\` — ${MOTIF_DESC[dna.motif] || dna.motif}（封面 25%–45%、目录 5%–12%、章节 15%–35%、正文 ≤5%）

## 空间 DNA 与页面骨相（v7.0 防撞版规范）

本风格拥有独立的页面骨架与阅读路径，严禁退化为千篇一律的「左色块目录 + 竖条标题 + 三张圆角白卡」：

- **封面构图（\`${dna.cover}\`）**：${COVER_DESC[dna.cover]}
- **目录路径（\`${dna.toc}\`）**：${TOC_DESC[dna.toc]}（仅显示中文「目录」与结构编号，不加英文副标）
- **章节换气（\`${dna.divider}\`）**：${DIVIDER_DESC[dna.divider]}
- **内容页标题头（\`${dna.header}\`）**：${HEADER_DESC[dna.header]}（全篇正文页固定此标题头，不得擅自回退为通用竖条）
- **代表性正文双原型（跨结构族）**：
  1. \`${dna.slide4}\`：${CONTENT_DESC[dna.slide4]}
  2. \`${dna.slide5}\`：${CONTENT_DESC[dna.slide5]}
  - 在生成 6–15 页完整演示文稿时，请以这两种原型作为视觉锚点，在「数据可视化 / 时序路线 / 架构关联 / 矩阵分组 / 逻辑对照」五大结构族间交替变奏，确保任意相邻两页版式结构绝不重复。

## 配色纪律

严格遵守「1 主色 + 1 强调色 + 2 中性阶」控色法则：所有标题重点、图标、柱状图、折线图、表头与编号徽章统一复用 \`${c.primary}\` 与 \`${c.accent}\` 的明度阶梯。实行**重封面/过渡、净底高对比内页**原则——封面与章节过渡页可铺展氛围视觉，正文内容页 80% 以上保持 \`${c.pageBg}\` 洁净画布，确保投影与大屏高可读性。

## 排版

- **字体气质**：${base.fontMood}（推荐预设 \`${base.recommendedFontSchemeId}\`，由系统字体注册表自动匹配离线开源字体）。
- **字阶对比**：正文页主标题采用直陈核心观点的单行 Action Title（42–50px 粗体），模块标题 26–32px，关键 KPI 数字突出放大（48–68px），正文保持 20–24px 舒适可读尺寸，图表刻度与标注绝不低于 18px。

## 布局

采用 1600×900 绝对网格安全区与**低到中密度留白呼吸原则**：严格按本风格指定的标题头（\`${dna.header}\`）和材质语言（\`${dna.surface}\`）组织版面，优先使用细分割线、无框社论分栏、正交 SVG 架构线与纯净透明底图表取代层层嵌套的重阴影卡片；每页保证主次视觉重心鲜明并留出充足呼吸留白，严禁将所有要点机械堆砌进等宽圆角卡片。${extraCorporateLines}

## 适合场景

${base.scene || base.styleCase || base.category}

## 配图

${base.imageGuidance}

## 不要

${mergedDonts.map((d) => `- ${d}`).join('\n')}

> **统一规则声明**：本风格仅定义色彩、材质、母题与页面骨相基因；所有版式安全区、字号底线（正文 ≥18px）与「PPT 陋习清零」（零底部小字/页脚/页码/版权/总结横条、零内容页标题下小字、零 \`PART ONE / CONTENTS\` 英文眉标、零 Emoji）严格服从 Amy-PPT 全局统一创作规则。
`
}

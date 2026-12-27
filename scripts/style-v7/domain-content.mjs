import { STYLE_STORIES_A } from './style-stories-a.mjs'
import { STYLE_STORIES_B } from './style-stories-b.mjs'
import { STYLE_STORIES_V8 } from './style-stories-v8.mjs'

const STYLE_STORIES = {
  ...STYLE_STORIES_A,
  ...STYLE_STORIES_B,
  ...STYLE_STORIES_V8
}

/**
 * Domain-authentic, mathematically consistent Chinese sample datasets for all 12 v7.0 content archetypes,
 * tailored across all 40 unique styles (zero lorem ipsum, zero widows, zero English clutter).
 */

const CATEGORY_DOMAINS = {
  '科技/数字化': {
    'dual-line-vs': {
      title: '新架构在高并发场景下吞吐翻倍且首字延迟大幅下降',
      left: {
        name: '新一代推理引擎',
        metric: '4.8x',
        delta: '吞吐较旧版提升',
        spark: [22, 34, 46, 61, 78, 94],
        bars: [
          { label: '1月', v1: 28, v2: 46 },
          { label: '2月', v1: 35, v2: 58 },
          { label: '3月', v1: 42, v2: 70 },
          { label: '4月', v1: 54, v2: 86 },
          { label: '5月', v1: 66, v2: 98 }
        ]
      },
      right: {
        name: '传统基线集群',
        metric: '98ms',
        delta: '新引擎 P99 响应',
        spark: [18, 22, 25, 29, 34, 38],
        bars: [
          { label: '1月', v1: 24, v2: 31 },
          { label: '2月', v1: 26, v2: 34 },
          { label: '3月', v1: 28, v2: 37 },
          { label: '4月', v1: 30, v2: 40 },
          { label: '5月', v1: 32, v2: 43 }
        ]
      }
    },
    'gantt-12': {
      title: '全栈智能平台年度研发与规模化交付甘特路线图',
      tasks: [
        { name: '多模态底座预研', start: 1, end: 4, milestone: 3, tag: '基线冻结', tone: 'primary' },
        { name: '分布式算力调度', start: 2, end: 6, milestone: 5, tag: '万卡联调', tone: 'accent' },
        { name: '端侧量化与蒸馏', start: 4, end: 8, milestone: 7, tag: '延迟达标', tone: 'primary' },
        { name: '安全围栏与评测', start: 6, end: 10, milestone: 9, tag: '全量回归', tone: 'accent' },
        { name: '行业标杆灰度上线', start: 8, end: 11, milestone: 10, tag: '首批验收', tone: 'primary' },
        { name: '生态开放与商业化', start: 10, end: 12, milestone: 12, tag: '正式发布', tone: 'accent' }
      ]
    },
    'unit-area': {
      title: '活跃企业租户占比持续攀升，平台月调用量稳步突破',
      heroMetric: '78%',
      heroLabel: '核心生产系统渗透率',
      activeCount: 78,
      unitNote: '每个图标代表 1% 活跃租户',
      topMetrics: [
        { label: '日均调用量', value: '1.42亿' },
        { label: '服务可用性', value: '99.99%' },
        { label: '平均降本幅度', value: '62%' }
      ],
      series: [
        { label: '第一季', value: 24 },
        { label: '第二季', value: 39 },
        { label: '第三季', value: 58 },
        { label: '第四季', value: 84 },
        { label: '次年一季', value: 116 },
        { label: '次年二季', value: 142 }
      ]
    },
    'sine-timeline': {
      title: '企业级大模型从单点试点走向全链路智能协同的六步演进',
      nodes: [
        { step: '01', title: '知识入湖', desc: '打通非结构化文档与业务库' },
        { step: '02', title: '检索增强', desc: '建立高精度向量索引与溯源' },
        { step: '03', title: '工具编排', desc: '接入内部接口实现任务执行' },
        { step: '04', title: '多端协同', desc: '统一云边端推理路由与缓存' },
        { step: '05', title: '自动评测', desc: '构建持续回归质量与安全门禁' },
        { step: '06', title: '自主闭环', desc: '形成数据飞轮与业务持续增效' }
      ]
    },
    'ortho-tree': {
      title: '四大技术支柱协同构筑高可用企业级智能引擎底座',
      rootTitle: '全栈智能底座',
      rootSub: '统一调度与安全治理',
      branches: [
        { name: '异构算力虚拟化', desc: '支持多品牌加速卡混部与细粒度显存切片，集群利用率提升至 82%' },
        { name: '推理加速引擎', desc: '融合投机采样与前缀缓存复用，高并发场景首字延迟稳定低于百毫秒' },
        { name: '原生工具编排层', desc: '标准化协议对接外部数据源、工作流引擎与企业核心业务系统' },
        { name: '全链路安全合规', desc: '覆盖敏感词拦截、权限隔离、审计留痕与模型输出可信校验' }
      ]
    },
    'compass-2x2': {
      title: '以性能与成本为双轴划分四类典型企业智能应用场景',
      coreLabel: '场景矩阵',
      quadrants: [
        { code: '01', title: '实时交互客服', desc: '低延迟高并发响应，优先采用轻量蒸馏模型配前缀缓存' },
        { code: '02', title: '复杂研发与架构', desc: '强调长程推理与代码精准度，启用旗舰深度思考模型协同' },
        { code: '03', title: '离线文档批处理', desc: '吞吐优先于单次延迟，采用夜间弹性算力池大幅压缩成本' },
        { code: '04', title: '端侧隐私推理', desc: '数据不出本地内网，量化部署于边缘终端保障合规可控' }
      ]
    },
    'arc-3v3': {
      title: '新旧两代平台架构在交付效率与运维成本上的核心对照',
      leftTitle: '传统单体架构瓶颈',
      rightTitle: '新一代云原生智能架构',
      centerLabel: '架构演进',
      pairs: [
        { leftHead: '烟囱式资源孤岛', leftDesc: '各业务线独立采购算力，峰值排队而闲时浪费严重', rightHead: '全局弹性算力池', rightDesc: '按任务优先级动态扩缩容，综合资源利用率提升一倍' },
        { leftHead: '手工脚本拼接流程', leftDesc: '提示词与接口硬编码耦合，模型升级回归成本极高', rightHead: '声明式协议编排', rightDesc: '统一工具契约与自动化评测门禁，发布周期缩至天级' },
        { leftHead: '黑盒运行难以排障', leftDesc: '缺乏链路级耗时与幻觉监控，线上异常定位耗时久', rightHead: '全链路可观测治理', rightDesc: '实时追踪令牌消耗、延迟分位与质量评分，故障秒级定位' }
      ]
    },
    'time-spine': {
      title: '近五个季度核心技术里程碑持续夯实规模化商用基础',
      milestones: [
        { time: '2025 Q1', title: '底座架构定型', desc: '完成新一代异构调度内核设计与核心接口冻结' },
        { time: '2025 Q2', title: '百亿级检索上线', desc: '多模态混合检索引擎在核心研发部门全面投产' },
        { time: '2025 Q3', title: '延迟压缩 70%', desc: '引入分层显存缓存与动态批处理，突破高并发瓶颈' },
        { time: '2025 Q4', title: '协议生态开放', desc: '发布标准化工具接入规范，打通三十余个企业系统' },
        { time: '2026 Q1', title: '规模化行业交付', desc: '在金融、制造与能源三大行业完成百套生产集群交付' }
      ]
    },
    'chamfer-bento': {
      title: '三大核心模块以量化指标驱动企业数智化全面提速',
      columns: [
        {
          head: '算力调度中枢',
          metric: '82.4%',
          metricLabel: '集群平均有效利用率',
          points: [
            { k: '弹性混部', v: '在线推理与离线训练潮汐复用' },
            { k: '故障自愈', v: '坏卡秒级隔离与任务自动续跑' }
          ]
        },
        {
          head: '知识检索引擎',
          metric: '96.8%',
          metricLabel: '多模态问答溯源准确率',
          points: [
            { k: '版面还原', v: '精准解析复杂表格与工程图纸' },
            { k: '权限联动', v: '按组织架构实时过滤文档可见性' }
          ]
        },
        {
          head: '安全合规防线',
          metric: '100%',
          metricLabel: '核心接口审计覆盖率',
          points: [
            { k: '敏感脱敏', v: '入参出参双向实时检测与掩码' },
            { k: '私有部署', v: '支持全离线内网交付零外呼风险' }
          ]
        }
      ]
    },
    'editorial-4col': {
      title: '构建生产级智能系统的四项核心工程设计原则',
      highlightIdx: 0,
      columns: [
        { num: '01', title: '可观测优先', body: '所有模型调用必须沉淀完整耗时、令牌成本与命中率指标，告别盲目调参。', note: '度量驱动持续迭代' },
        { num: '02', title: '确定性护栏', body: '用结构化协议与自动化校验兜底概率输出，确保核心流程稳定不越界。', note: '关键节点零容错' },
        { num: '03', title: '成本可核算', body: '按任务难度分级路由大小模型，以单位业务产出衡量真实算力回报。', note: '拒绝无节制堆卡' },
        { num: '04', title: '渐进式演进', body: '先在高频明确场景跑通闭环，再将沉淀的数据飞轮复制到复杂业务域。', note: '小步快跑稳步扩张' }
      ]
    },
    'stacked-table': {
      title: '近五个版本在在线推理、批量加速与缓存命中上的吞吐构成',
      seriesNames: ['在线吞吐', '批量加速', '缓存复用'],
      rows: [
        { label: '版本 1.0', values: [120, 60, 40] },
        { label: '版本 2.0', values: [210, 110, 85] },
        { label: '版本 3.0', values: [320, 180, 140] },
        { label: '版本 4.0', values: [460, 250, 210] },
        { label: '版本 5.0', values: [620, 340, 290] }
      ]
    },
    'radial-core': {
      title: '围绕统一智能内核延伸六大企业级高价值能力域',
      coreTitle: '智能内核',
      coreSub: '多模态统一底座',
      items: [
        { title: '代码工程协同', desc: '需求拆解、架构审查与自动化测试闭环' },
        { title: '文档智能生成', desc: '报告、标书与演示文稿一键高定输出' },
        { title: '数据分析洞察', desc: '自然语言查询指标并自动生成可视化图表' },
        { title: '业务流程编排', desc: '跨系统工单流转与异常自动分级处置' },
        { title: '企业知识中枢', desc: '沉淀组织经验资产实现新员工快速赋能' },
        { title: '端边设备联动', desc: '连接物理产线与终端实现实时感知控制' }
      ]
    }
  },

  '商务汇报': {
    'dual-line-vs': {
      title: '重点大区业绩增速领跑大盘，高毛利产品占比显著抬升',
      left: {
        name: '核心优势大区',
        metric: '+38.6%',
        delta: '全年营收同比增速',
        spark: [32, 41, 50, 64, 77, 92],
        bars: [
          { label: '一季', v1: 42, v2: 58 },
          { label: '二季', v1: 50, v2: 69 },
          { label: '三季', v1: 59, v2: 81 },
          { label: '四季', v1: 71, v2: 96 }
        ]
      },
      right: {
        name: '行业均值基线',
        metric: '29.4%',
        delta: '核心产品综合毛利率',
        spark: [20, 24, 27, 30, 34, 39],
        bars: [
          { label: '一季', v1: 31, v2: 36 },
          { label: '二季', v1: 34, v2: 40 },
          { label: '三季', v1: 37, v2: 44 },
          { label: '四季', v1: 41, v2: 49 }
        ]
      }
    },
    'gantt-12': {
      title: '年度战略经营目标拆解与重点项目推进甘特计划',
      tasks: [
        { name: '大客户年度续约攻坚', start: 1, end: 4, milestone: 3, tag: '签约达标', tone: 'primary' },
        { name: '华东华南渠道深化', start: 2, end: 7, milestone: 6, tag: '网点翻倍', tone: 'accent' },
        { name: '旗舰产品线迭代升级', start: 3, end: 8, milestone: 7, tag: '新品上市', tone: 'primary' },
        { name: '供应链降本增效专项', start: 5, end: 10, milestone: 9, tag: '成本降8%', tone: 'accent' },
        { name: '海外核心市场试水', start: 7, end: 11, milestone: 10, tag: '首单交付', tone: 'primary' },
        { name: '年度经营复盘与预算', start: 10, end: 12, milestone: 12, tag: '锁定次年', tone: 'accent' }
      ]
    },
    'unit-area': {
      title: '核心大客户复购率升至高位，季度净现金流持续改善',
      heroMetric: '84%',
      heroLabel: '重点客户年度复购率',
      activeCount: 84,
      unitNote: '每个图标代表 1% 复购客户',
      topMetrics: [
        { label: '年度签约额', value: '6.85亿' },
        { label: '净现金流', value: '+1.42亿' },
        { label: '人效提升', value: '+26%' }
      ],
      series: [
        { label: '1月', value: 42 },
        { label: '3月', value: 56 },
        { label: '5月', value: 69 },
        { label: '7月', value: 84 },
        { label: '9月', value: 108 },
        { label: '12月', value: 136 }
      ]
    },
    'sine-timeline': {
      title: '从区域深耕到全国领跑的六阶段业务增长飞轮',
      nodes: [
        { step: '01', title: '精准洞察', desc: '锁定高净值行业核心痛点' },
        { step: '02', title: '标杆打样', desc: '打造头部客户可量化案例' },
        { step: '03', title: '方案标准化', desc: '沉淀可复制交付工具包' },
        { step: '04', title: '渠道裂变', desc: '引入优质伙伴放大覆盖半径' },
        { step: '05', title: '服务增购', desc: '通过持续运营拉升客单价' },
        { step: '06', title: '生态壁垒', desc: '形成长期复购与品牌溢价' }
      ]
    },
    'ortho-tree': {
      title: '围绕盈利增长总目标拆解四大职能协同落地路径',
      rootTitle: '高质量增长',
      rootSub: '营收与利润双提升',
      branches: [
        { name: '大客户价值深挖', desc: '推行铁三角专属服务机制，头部百强客户年均增购率提升至 42%' },
        { name: '产品结构优化', desc: '果断收缩低毛利定制单，高附加值标准方案占比突破六成' },
        { name: '交付周期提速', desc: '建立模块化实施资产库，单项目平均上线周期由 90 天缩至 38 天' },
        { name: '现金流精细管控', desc: '强化分阶段回款节点考核，应收账款周转天数压降 19 天' }
      ]
    },
    'compass-2x2': {
      title: '基于市场增速与竞争优势的四象限业务组合战略',
      coreLabel: '业务组合',
      quadrants: [
        { code: '01', title: '明星增长业务', desc: '高增速高份额核心引擎，倾斜研发与市场预算扩大领先优势' },
        { code: '02', title: '现金牛基盘', desc: '稳健贡献利润与现金流，聚焦自动化提效与续约留存' },
        { code: '03', title: '潜力孵化赛道', desc: '紧盯新兴行业增量需求，以小团队敏捷验证商业闭环' },
        { code: '04', title: '低效收缩业务', desc: '严控定制投入与亏损项目，逐步向标准产品线迁移转化' }
      ]
    },
    'arc-3v3': {
      title: '复盘上半年核心经营短板并锁定下半年三项破局动作',
      leftTitle: '阶段复盘核心瓶颈',
      rightTitle: '下半年攻坚破局举措',
      centerLabel: '复盘改进',
      pairs: [
        { leftHead: '华北渠道渗透不足', leftDesc: '本地伙伴数量偏少，大中型客户商机触达明显滞后', rightHead: '区域伙伴赋能计划', rightDesc: '新签二十家核心代理商，派驻专职售前驻点联合打单' },
        { leftHead: '非标定制拖累毛利', leftDesc: '个性需求占比过高导致交付人力超支，利润率承压', rightHead: '八二标准化交付', rightDesc: '核心底座严格统一，个性扩展全部收敛至可配置插件层' },
        { leftHead: '售中售后数据断层', leftDesc: '签约后客户使用深度追踪不足，续约前才被动补救', rightHead: '客户健康度预警', rightDesc: '上线活跃度周报与季度高层回访，提前半年锁定增购' }
      ]
    },
    'time-spine': {
      title: '公司近五年关键经营节点见证跨越式发展轨迹',
      milestones: [
        { time: '2022', title: '夯实产品底座', desc: '完成核心平台重构，首批三十家种子企业上线验证' },
        { time: '2023', title: '营收突破亿元', desc: '建立华东华南双中心，实现年度经营现金流转正' },
        { time: '2024', title: '渠道体系成型', desc: '签约全国百余家核心伙伴，标准产品占比超过半数' },
        { time: '2025', title: '头部客户领跑', desc: '服务五十强行业龙头，复购率与净推荐值创下新高' },
        { time: '2026', title: '迈向全球化布局', desc: '启动亚太与欧洲区域试点，开启第二增长曲线' }
      ]
    },
    'chamfer-bento': {
      title: '经营业绩、运营效率与客户口碑三大维度全面超额达标',
      columns: [
        {
          head: '业绩增长引擎',
          metric: '6.85亿',
          metricLabel: '全年实现合同签约额',
          points: [
            { k: '新签突破', v: '新增千万级大客户 14 家' },
            { k: '区域均衡', v: '华东以外区域占比升至 52%' }
          ]
        },
        {
          head: '组织交付效率',
          metric: '38天',
          metricLabel: '标准项目平均上线周期',
          points: [
            { k: '资产复用', v: '行业模板复用率达到 74%' },
            { k: '毛利改善', v: '综合交付毛利率提升 5.2%' }
          ]
        },
        {
          head: '客户长期口碑',
          metric: '92.6%',
          metricLabel: '重点客户年度续约率',
          points: [
            { k: '增购活跃', v: '老客户贡献 41% 年度增量' },
            { k: '响应时效', v: '紧急工单 15 分钟内介入' }
          ]
        }
      ]
    },
    'editorial-4col': {
      title: '穿越周期的四个核心经营判断与组织共识',
      highlightIdx: 1,
      columns: [
        { num: '01', title: '回到真实价值', body: '客户不再为概念买单，任何方案都必须在两个季度内给出可验证的效率或收益回报。', note: '以终为始算清账' },
        { num: '02', title: '坚持长期复购', body: '签约只是服务的起点，持续提升活跃度与留存率，才是企业最稳固的利润来源。', note: '续约胜过盲目拉新' },
        { num: '03', title: '做深不做宽', body: '与其在十个行业浅尝辄止，不如在三个优势赛道把交付体验做到无可替代。', note: '聚焦方能建立壁垒' },
        { num: '04', title: '保持财务克制', body: '严守健康现金流与人均产出底线，把每一分预算都投向高确定性增长点。', note: '稳健经营行稳致远' }
      ]
    },
    'stacked-table': {
      title: '五大核心业务区域全年在标准产品、定制服务与运维上的营收明细',
      seriesNames: ['标准产品', '行业方案', '运维增购'],
      rows: [
        { label: '华东大区', values: [145, 72, 48] },
        { label: '华南大区', values: [118, 64, 42] },
        { label: '华北大区', values: [96, 58, 36] },
        { label: '西南大区', values: [68, 42, 26] },
        { label: '海外试点', values: [44, 28, 16] }
      ]
    },
    'radial-core': {
      title: '以客户成功为核心构建六位一体企业经营协同飞轮',
      coreTitle: '客户成功',
      coreSub: '全周期价值交付',
      items: [
        { title: '精准市场洞察', desc: '深研行业趋势与政策动向提前卡位' },
        { title: '产品敏捷迭代', desc: '一线反馈直达研发每两周持续发版' },
        { title: '铁三角大客攻坚', desc: '销售、方案与交付协同拿下标杆订单' },
        { title: '标准化高效实施', desc: '沉淀方法论与工具包压缩上线周期' },
        { title: '数据驱动续费', desc: '实时跟踪活跃指标主动发掘增购机会' },
        { title: '伙伴生态共赢', desc: '开放能力培训赋能区域伙伴共同成长' }
      ]
    }
  },

  '学术/科研': {
    'dual-line-vs': {
      title: '提出方法在公开基准集上的综合精度与推理效率双双领先',
      left: {
        name: '本文提出方法',
        metric: '94.6%',
        delta: '综合识别平均精度',
        spark: [72, 79, 84, 89, 92, 95],
        bars: [
          { label: '数据集A', v1: 88, v2: 95 },
          { label: '数据集B', v1: 84, v2: 93 },
          { label: '数据集C', v1: 86, v2: 94 },
          { label: '数据集D', v1: 89, v2: 96 }
        ]
      },
      right: {
        name: '主流基线模型',
        metric: '-41%',
        delta: '参数量与算力开销',
        spark: [68, 71, 74, 77, 79, 82],
        bars: [
          { label: '数据集A', v1: 79, v2: 84 },
          { label: '数据集B', v1: 75, v2: 80 },
          { label: '数据集C', v1: 77, v2: 82 },
          { label: '数据集D', v1: 80, v2: 85 }
        ]
      }
    },
    'gantt-12': {
      title: '课题研究十二个月阶段任务拆解与论文成果进度规划',
      tasks: [
        { name: '文献调研与问题界定', start: 1, end: 3, milestone: 2, tag: '开题通过', tone: 'primary' },
        { name: '多源实验数据采集', start: 2, end: 5, milestone: 4, tag: '基准构建', tone: 'accent' },
        { name: '核心算法设计与推导', start: 4, end: 8, milestone: 7, tag: '理论收敛', tone: 'primary' },
        { name: '消融与对比实验验证', start: 7, end: 10, milestone: 9, tag: '指标领先', tone: 'accent' },
        { name: '顶会论文撰写与投稿', start: 9, end: 11, milestone: 10, tag: '初稿投递', tone: 'primary' },
        { name: '开源复现与结题答辩', start: 10, end: 12, milestone: 12, tag: '答辩验收', tone: 'accent' }
      ]
    },
    'unit-area': {
      title: '跨模态样本覆盖率达到研究预期，模型收敛曲线平滑稳定',
      heroMetric: '91%',
      heroLabel: '长尾难例有效召回率',
      activeCount: 91,
      unitNote: '每个图标代表 1% 复核样本',
      topMetrics: [
        { label: '样本规模', value: '12.4万' },
        { label: '消融增益', value: '+6.8%' },
        { label: '方差收敛', value: '0.012' }
      ],
      series: [
        { label: '10轮', value: 58 },
        { label: '20轮', value: 74 },
        { label: '30轮', value: 83 },
        { label: '40轮', value: 89 },
        { label: '50轮', value: 93 },
        { label: '60轮', value: 95 }
      ]
    },
    'sine-timeline': {
      title: '完整科研实验闭环的六个关键验证阶段与质量控制',
      nodes: [
        { step: '01', title: '假设提出', desc: '梳理现有理论局限明确创新点' },
        { step: '02', title: '数据清洗', desc: '去除噪声偏差严格划分验证集' },
        { step: '03', title: '模型构建', desc: '设计轻量化跨模态特征融合模块' },
        { step: '04', title: '对比基准', desc: '在同硬件条件下公平复现基线' },
        { step: '05', title: '消融分析', desc: '逐项验证每个子模块的边际贡献' },
        { step: '06', title: '泛化实测', desc: '在真实跨场景样本上验证鲁棒性' }
      ]
    },
    'ortho-tree': {
      title: '课题研究内容围绕核心科学问题拆解为四大子模块',
      rootTitle: '核心研究框架',
      rootSub: '理论与实证闭环',
      branches: [
        { name: '表征对齐机制', desc: '引入自适应跨尺度注意力，显著缓解多源异构数据间的语义鸿沟' },
        { name: '抗噪鲁棒损失', desc: '构造动态置信度加权目标函数，在 20% 标注噪声下保持稳定收敛' },
        { name: '轻量化推理压缩', desc: '结合结构化剪枝与知识蒸馏，在边缘设备实现毫秒级实时推理' },
        { name: '可解释性可视化', desc: '输出关键特征归因热力图与置信区间，支撑专家复核与机理分析' }
      ]
    },
    'compass-2x2': {
      title: '以精度增益与计算代价为双轴评估四类代表性算法范式',
      coreLabel: '方法定位',
      quadrants: [
        { code: '01', title: '本文融合架构', desc: '兼顾高精度与低算力开销，位于帕累托最优前沿区域' },
        { code: '02', title: '超大规模基座', desc: '精度表现优异但训练与部署成本高昂，难以落地受限终端' },
        { code: '03', title: '传统启发式方法', desc: '计算轻量可解释性强，但在复杂非结构场景下泛化不足' },
        { code: '04', title: '未压缩多阶段网络', desc: '级联延迟叠加且误差逐层放大，工程部署维护难度较高' }
      ]
    },
    'arc-3v3': {
      title: '本研究在核心假设、建模机制与实验结论上与既有文献的对照',
      leftTitle: '既有研究局限',
      rightTitle: '本文核心创新突破',
      centerLabel: '学术对照',
      pairs: [
        { leftHead: '单一模态假设过强', leftDesc: '依赖理想光照与完整输入，缺失传感器时性能骤降', rightHead: '多模态容错对齐', rightDesc: '支持任意单模态缺失下的特征补全，鲁棒性提升 18%' },
        { leftHead: '黑盒预测缺乏依据', leftDesc: '仅输出分类概率，领域专家难以验证推理链条合理性', rightHead: '结构化归因解释', rightDesc: '同步给出关键证据区域与不确定度估计，便于人工复审' },
        { leftHead: '小样本迁移成本高', leftDesc: '新场景需重新采集数万标注样本，泛化周期漫长', rightHead: '少样本快速微调', rightDesc: '仅需百例标注即可完成新域适配，平均精度保持 91%' }
      ]
    },
    'time-spine': {
      title: '该研究领域近五年核心学术脉络与方法演进梳理',
      milestones: [
        { time: '2021', title: '单模态监督突破', desc: '大规模标注基准推动单一任务识别精度逼近人类水平' },
        { time: '2022', title: '自监督预训练兴起', desc: '掩码重建与对比学习大幅降低对精细人工标注的依赖' },
        { time: '2023', title: '跨模态统一表征', desc: '图文音多模态编码空间打通，零样本泛化能力显著增强' },
        { time: '2024', title: '高效推理与压缩', desc: '稀疏激活与低比特量化成为边缘侧落地研究的焦点方向' },
        { time: '2025', title: '可信与物理对齐', desc: '聚焦因果推断、不确定度校准与真实复杂环境闭环验证' }
      ]
    },
    'chamfer-bento': {
      title: '三大核心实验维度全面验证所提框架的有效性与泛化力',
      columns: [
        {
          head: '主实验基准精度',
          metric: '94.6%',
          metricLabel: '四组公开集平均 F1 值',
          points: [
            { k: '超越基线', v: '较最优对比模型提高 3.4%' },
            { k: '统计显著', v: '五折交叉验证 p 值小于 0.01' }
          ]
        },
        {
          head: '推理与存储效率',
          metric: '18.4ms',
          metricLabel: '单帧端到端平均推理耗时',
          points: [
            { k: '参数精简', v: '总参数量压降至 24.8M' },
            { k: '显存友好', v: '单卡即可完成全流程复现' }
          ]
        },
        {
          head: '跨场景迁移鲁棒',
          metric: '91.2%',
          metricLabel: '未见分布测试集保持率',
          points: [
            { k: '抗噪能力', v: '高噪声干扰下掉点不足 2%' },
            { k: '开源可复现', v: '完整权重与评测脚本已归档' }
          ]
        }
      ]
    },
    'editorial-4col': {
      title: '课题总结的四项主要学术贡献与后续探索方向',
      highlightIdx: 0,
      columns: [
        { num: '01', title: '理论边界明晰', body: '从信息论视角推导出跨模态特征对齐的误差上界，为结构设计提供数学依据。', note: '完善基础理论支撑' },
        { num: '02', title: '统一轻量化架构', body: '摒弃冗余多分支堆叠，以共享骨干实现高精度与低计算开销的平衡统一。', note: '适合受限终端部署' },
        { num: '03', title: '高质量开放基准', body: '构建涵盖多类长尾难例的标准化评测数据集，助力同行公平开展复现比较。', note: '推动社区透明评测' },
        { num: '04', title: '未来延展课题', body: '下一步将探索持续在线学习与动态分布漂移检测，进一步拓宽实际应用边界。', note: '面向开放动态环境' }
      ]
    },
    'stacked-table': {
      title: '消融实验中各核心模块对综合指标、召回率与鲁棒性的逐层贡献',
      seriesNames: ['基础主干', '对齐模块', '抗噪损失'],
      rows: [
        { label: '基线模型', values: [78, 0, 0] },
        { label: '加特征对齐', values: [78, 8, 0] },
        { label: '加抗噪损失', values: [78, 0, 6] },
        { label: '联合架构', values: [78, 10, 7] },
        { label: '完整优化版', values: [80, 11, 8] }
      ]
    },
    'radial-core': {
      title: '围绕核心科学假设构建六大协同支撑的科研方法论体系',
      coreTitle: '科学假设',
      coreSub: '多维实证体系',
      items: [
        { title: '前沿文献综述', desc: '系统梳理近五年顶会脉络定位真实缺口' },
        { title: '严谨数学建模', desc: '推导收敛性质与误差上界夯实理论根基' },
        { title: '基准数据构建', desc: '多源采集双盲清洗消除潜在采样偏差' },
        { title: '公平对比实验', desc: '同配置复现主流基线保证指标客观可信' },
        { title: '消融机理验证', desc: '定量拆解各子组件对最终性能的真实贡献' },
        { title: '开放代码复现', desc: '沉淀标准实验脚手架保障学术成果可验证' }
      ]
    }
  },

  '政务/国央企': {
    'dual-line-vs': {
      title: '数字政务改革推动网办率跃升，群众办事平均耗时大幅压缩',
      left: {
        name: '一网通办高频事项',
        metric: '96.4%',
        delta: '全程网上办理比例',
        spark: [58, 66, 74, 83, 91, 96],
        bars: [
          { label: '商事登记', v1: 72, v2: 96 },
          { label: '民生社保', v1: 78, v2: 98 },
          { label: '工程审批', v1: 61, v2: 92 },
          { label: '税务服务', v1: 82, v2: 99 }
        ]
      },
      right: {
        name: '改革前传统窗口',
        metric: '-68%',
        delta: '平均材料与跑动压减',
        spark: [42, 46, 51, 55, 59, 63],
        bars: [
          { label: '商事登记', v1: 48, v2: 56 },
          { label: '民生社保', v1: 52, v2: 61 },
          { label: '工程审批', v1: 38, v2: 45 },
          { label: '税务服务', v1: 55, v2: 64 }
        ]
      }
    },
    'gantt-12': {
      title: '年度重点民生实事与治理能力提升工程推进甘特表',
      tasks: [
        { name: '政策细则制定印发', start: 1, end: 3, milestone: 2, tag: '方案落地', tone: 'primary' },
        { name: '市县数据中台贯通', start: 2, end: 6, milestone: 5, tag: '百项共享', tone: 'accent' },
        { name: '基层便民站点升级', start: 4, end: 8, milestone: 7, tag: '全域覆盖', tone: 'primary' },
        { name: '专项督查与效能评估', start: 6, end: 10, milestone: 9, tag: '中期验收', tone: 'accent' },
        { name: '示范标杆经验推广', start: 8, end: 11, milestone: 10, tag: '现场观摩', tone: 'primary' },
        { name: '年度绩效考核与归档', start: 10, end: 12, milestone: 12, tag: '全面收官', tone: 'accent' }
      ]
    },
    'unit-area': {
      title: '政务服务好评率稳步走高，跨部门数据共享调用量创新高',
      heroMetric: '95%',
      heroLabel: '群众办事综合满意度',
      activeCount: 95,
      unitNote: '每个图标代表 1% 满意群众',
      topMetrics: [
        { label: '归集数据项', value: '48.6亿' },
        { label: '免证办事项', value: '620项' },
        { label: '审批提速', value: '68%' }
      ],
      series: [
        { label: '2021', value: 18 },
        { label: '2022', value: 32 },
        { label: '2023', value: 54 },
        { label: '2024', value: 82 },
        { label: '2025', value: 118 },
        { label: '2026', value: 152 }
      ]
    },
    'sine-timeline': {
      title: '深化营商环境与数字治理现代化的六大阶段实施路径',
      nodes: [
        { step: '01', title: '顶层统筹', desc: '健全跨部门联动工作专班' },
        { step: '02', title: '清单梳理', desc: '全面清理冗余证明与审批环节' },
        { step: '03', title: '平台融通', desc: '打通省市县三级业务数据底座' },
        { step: '04', title: '场景创新', desc: '推出一件事一次办集成服务' },
        { step: '05', title: '基层减负', desc: '推行报表一次填报多方共享' },
        { step: '06', title: '长效评价', desc: '以群众口碑倒逼服务持续优化' }
      ]
    },
    'ortho-tree': {
      title: '锚定高质量发展目标构建四大重点民生与治理支撑体系',
      rootTitle: '高效能治理',
      rootSub: '服务为民协同增效',
      branches: [
        { name: '智慧政务服务', desc: '推行高频事项掌上办、免证办与就近办，切实减少群众跑腿次数' },
        { name: '城市运行监测', desc: '汇聚交通、应急、生态等实时体征数据，实现风险隐患早预警快处置' },
        { name: '营商环境护航', desc: '建立惠企政策精准直达机制，实现补贴资金免申即享高效兑现' },
        { name: '乡村振兴赋能', desc: '推动数字基础设施向乡村延伸，完善产销对接与基层公共服务供给' }
      ]
    },
    'compass-2x2': {
      title: '统筹发展与安全，系统推进四大重点领域改革任务',
      coreLabel: '重点任务',
      quadrants: [
        { code: '01', title: '产业提质增效', desc: '壮大先进制造与数字经济集群，增强区域内生增长动力' },
        { code: '02', title: '民生福祉改善', desc: '聚焦教育医疗养老托育短板，办好年度十项重点民生实事' },
        { code: '03', title: '绿色生态转型', desc: '严守生态保护红线，协同推进降碳减污扩绿与清洁能源替代' },
        { code: '04', title: '底线风险防控', desc: '压实安全生产与数据合规责任，提升应急响应与韧性保障水平' }
      ]
    },
    'arc-3v3': {
      title: '聚焦群众与企业急难愁盼，实现治理模式三大根本转变',
      leftTitle: '传统治理痛点难点',
      rightTitle: '现代化改革落地成效',
      centerLabel: '改革跨越',
      pairs: [
        { leftHead: '多头审批重复交材', leftDesc: '部门数据互不相通，企业开办需跑多个窗口重复填表', rightHead: '一窗受理数据复用', rightDesc: '电子证照自动调用核验，高频事项平均压减材料七成' },
        { leftHead: '政策知晓度不均衡', leftDesc: '中小微企业难以精准匹配扶持条款，申报周期较长', rightHead: '惠企政策精准推送', rightDesc: '基于企业画像智能匹配政策红利，实现资金直达快享' },
        { leftHead: '基层报表负担偏重', leftDesc: '多条线重复统计数据，耗费基层干部大量服务精力', rightHead: '一表通享减负增效', rightDesc: '建立统一基层数据台账，腾出更多时间深入一线解难题' }
      ]
    },
    'time-spine': {
      title: '五年笃行实干，区域治理与民生服务迈上全新台阶',
      milestones: [
        { time: '2022', title: '启动数字底座建设', desc: '完成政务云集约整合与基础人口法人库统一归集' },
        { time: '2023', title: '推行一网通办攻坚', desc: '三百余项高频民生与涉企审批事项实现全程网上办理' },
        { time: '2024', title: '深化城市韧性治理', desc: '建成市域运行管理中心，应急处置平均响应提速一半' },
        { time: '2025', title: '拓展乡村数字普惠', desc: '实现乡镇便民服务站千兆覆盖与智慧农业示范落地' },
        { time: '2026', title: '迈向全域智治新篇', desc: '全面推广跨省通办与惠企直达，打造全国改革示范标杆' }
      ]
    },
    'chamfer-bento': {
      title: '政务提速、产业跃升与生态向好三大战线交出亮眼答卷',
      columns: [
        {
          head: '政务服务效能',
          metric: '96.4%',
          metricLabel: '高频事项全程网办率',
          points: [
            { k: '时限压缩', v: '承诺办结时限平均缩减 68%' },
            { k: '就近可办', v: '建成 15 分钟便民服务圈' }
          ]
        },
        {
          head: '惠企赋能实绩',
          metric: '18.6亿',
          metricLabel: '直达快享惠企扶持资金',
          points: [
            { k: '主体活力', v: '新增规上科技企业 240 家' },
            { k: '融资减负', v: '普惠金融综合利率下行' }
          ]
        },
        {
          head: '绿水青山底色',
          metric: '94.2%',
          metricLabel: '全年空气质量优良天数比',
          points: [
            { k: '清洁替代', v: '可再生能源装机占比攀升' },
            { k: '和美乡村', v: '建成省级示范村 86 个' }
          ]
        }
      ]
    },
    'editorial-4col': {
      title: '下一阶段狠抓落实的四项工作要求与机制保障',
      highlightIdx: 0,
      columns: [
        { num: '01', title: '坚持问题导向', body: '深入企业车间与社区网格开展一线调研，把群众反映最集中的堵点列为头号攻坚清单。', note: '真调研解真难题' },
        { num: '02', title: '强化协同联动', body: '打破条块分割与数据壁垒，建立跨部门联合审批与闭环督办台账，杜绝推诿扯皮。', note: '一盘棋统筹推进' },
        { num: '03', title: '严守安全底线', body: '同步筑牢网络安全、数据分级保护与安全生产防线，确保重大工程行稳致远。', note: '高水平安全护航' },
        { num: '04', title: '注重实绩考评', body: '摒弃形式主义与过度留痕，以可量化民生改善和企业获得感作为核心检验标尺。', note: '务实笃行见实效' }
      ]
    },
    'stacked-table': {
      title: '五大重点领域年度财政专项投入与带动社会资本明细（亿元）',
      seriesNames: ['财政引导', '国企配套', '社会参与'],
      rows: [
        { label: '交通基建', values: [42, 68, 54] },
        { label: '数字政务', values: [28, 36, 22] },
        { label: '医疗教育', values: [52, 24, 18] },
        { label: '生态环保', values: [34, 48, 38] },
        { label: '乡村振兴', values: [38, 32, 29] }
      ]
    },
    'radial-core': {
      title: '以人民满意为中心统筹推进六大现代化治理体系建设',
      coreTitle: '人民满意',
      coreSub: '现代化治理核心',
      items: [
        { title: '法治透明政务', desc: '权责清单公开透明依法行政规范运行' },
        { title: '精准惠企服务', desc: '政策直达快享持续优化一流营商环境' },
        { title: '数智城市运行', desc: '全要素感知预警提升城市安全韧性' },
        { title: '普惠民生保障', desc: '补齐教育医疗养老托育公共服务短板' },
        { title: '绿色低碳转型', desc: '统筹产业升级与生态保护协同共进' },
        { title: '基层共治共享', desc: '科技赋能减负增效激发社区治理活力' }
      ]
    }
  },

  '文化/文旅': {
    'dual-line-vs': {
      title: '数字特展带动青年客群大幅增长，文创复购表现远超常规临展',
      left: {
        name: '数字沉浸特展季',
        metric: '62万人',
        delta: '单展期累计观展人次',
        spark: [28, 42, 58, 76, 88, 96],
        bars: [
          { label: '首月', v1: 45, v2: 72 },
          { label: '次月', v1: 58, v2: 88 },
          { label: '三月', v1: 64, v2: 94 },
          { label: '四月', v1: 52, v2: 82 }
        ]
      },
      right: {
        name: '常规静态临展均值',
        metric: '168元',
        delta: '特展文创人均客单价',
        spark: [24, 29, 32, 35, 34, 38],
        bars: [
          { label: '首月', v1: 28, v2: 34 },
          { label: '次月', v1: 31, v2: 38 },
          { label: '三月', v1: 30, v2: 36 },
          { label: '四月', v1: 26, v2: 32 }
        ]
      }
    },
    'gantt-12': {
      title: '年度城市级数字文博特展全周期策展与运营排期计划',
      tasks: [
        { name: '学术策展与文物定级', start: 1, end: 3, milestone: 3, tag: '大纲审定', tone: 'primary' },
        { name: '高精度三维数字采集', start: 2, end: 5, milestone: 5, tag: '模型验收', tone: 'accent' },
        { name: '展陈空间与光影设计', start: 4, end: 7, milestone: 6, tag: '样板测试', tone: 'primary' },
        { name: '主题文创研发与打样', start: 5, end: 9, milestone: 8, tag: '百款定型', tone: 'accent' },
        { name: '媒体预热与早鸟开票', start: 8, end: 10, milestone: 9, tag: '首轮售罄', tone: 'primary' },
        { name: '特展盛大启幕与研学', start: 9, end: 12, milestone: 12, tag: '全国巡展', tone: 'accent' }
      ]
    },
    'unit-area': {
      title: '年轻白领与亲子研学成为观展主力，全网传播热度持续攀升',
      heroMetric: '72%',
      heroLabel: '35 岁以下青年观众占比',
      activeCount: 72,
      unitNote: '每个图标代表 1% 青年观众',
      topMetrics: [
        { label: '数字复原文物', value: '120件' },
        { label: '全网话题曝光', value: '3.8亿' },
        { label: '文创转化率', value: '34%' }
      ],
      series: [
        { label: '第1周', value: 26 },
        { label: '第3周', value: 48 },
        { label: '第6周', value: 76 },
        { label: '第9周', value: 94 },
        { label: '第12周', value: 112 },
        { label: '第16周', value: 128 }
      ]
    },
    'sine-timeline': {
      title: '观众沉浸式游览动线串联六大东方美学体验节点',
      nodes: [
        { step: '01', title: '序厅入画', desc: '水墨光影长卷开启时空对话' },
        { step: '02', title: '器物溯源', desc: '近距离赏析青瓷与矿物重彩' },
        { step: '03', title: '数字复原', desc: '超清动态演绎千年壁画细节' },
        { step: '04', title: '声景雅集', desc: '古乐器声场还原风雅生活' },
        { step: '05', title: '非遗手作', desc: '亲手体验印染拓片与茶席' },
        { step: '06', title: '文创带走', desc: '将东方审美融入当代日常' }
      ]
    },
    'ortho-tree': {
      title: '以传统美学现代表达为核，构建四大文博展陈与商业支柱',
      rootTitle: '东方美学焕新',
      rootSub: '学术与体验共生',
      branches: [
        { name: '色彩与纹样谱系', desc: '系统提炼天青、石青、朱砂与泥金典藏色阶，统一视觉语言' },
        { name: '虚实融合展陈', desc: '珍贵原件静谧陈列搭配无感投影交互，做到雅致不喧宾夺主' },
        { name: '分层研学课程', desc: '面向亲子家庭与高校青年定制导览手册与深度专题沙龙' },
        { name: '生活化文创矩阵', desc: '围绕香器、织物、纸品与数字藏品打造高复购率衍生好物' }
      ]
    },
    'compass-2x2': {
      title: '兼顾学术厚度与大众传播的四象限展陈内容规划',
      coreLabel: '策展坐标',
      quadrants: [
        { code: '01', title: '镇馆典藏原件', desc: '坚守严谨考据与恒湿保护，确立整场大展的学术压舱石' },
        { code: '02', title: '沉浸光影空间', desc: '以大尺度动态画卷放大视觉震撼，自然激发社交平台自发传播' },
        { code: '03', title: '非遗匠人共创', desc: '邀请当代工艺美术师联名驻场，连接历史技艺与活态传承' },
        { code: '04', title: '城市漫游联动', desc: '串联周边书店、茶室与夜游街区，放大文旅消费溢出效应' }
      ]
    },
    'arc-3v3': {
      title: '新一代沉浸式文博特展相比传统陈列实现三大体验跃升',
      leftTitle: '传统陈列常见局限',
      rightTitle: '当代新策展体验突破',
      centerLabel: '体验焕新',
      pairs: [
        { leftHead: '展柜隔阂感较强', leftDesc: '单一文字展板说明冗长，非专业观众难以读懂背后故事', rightHead: '故事化空间叙事', rightDesc: '按历史时空起承转合排布展厅，让每件器物自己开口说话' },
        { leftHead: '观展停留时间短', leftDesc: '走马观花拍照打卡后迅速离场，缺乏深度情感共鸣', rightHead: '多感官交互留驻', rightDesc: '融合听觉导览与手作体验，观众平均驻留时长延至 95 分钟' },
        { leftHead: '纪念品同质严重', leftDesc: '简单印图贴标缺乏设计感，难以引发年轻人自发收藏', rightHead: '当代审美实用器物', rightDesc: '提取纹样与釉色重新设计日用器物，文创客单价提升一倍' }
      ]
    },
    'time-spine': {
      title: '东方造物美学从宋韵清雅到数字重彩的五个代表阶段',
      milestones: [
        { time: '第一境', title: '石色初成', desc: '取天然矿石研磨成彩，奠定敦煌壁画千年不褪的色彩根基' },
        { time: '第二境', title: '天青入窑', desc: '宋代青瓷以极简器型与温润釉色成就东方留白审美巅峰' },
        { time: '第三境', title: '卷轴书画', desc: '诗书画印融为一体，形成独具韵律的竖排阅读与题跋秩序' },
        { time: '第四境', title: '匠心传承', desc: '当代非遗传承人守正创新，令古法织染与漆艺重归生活' },
        { time: '第五境', title: '数字永生', desc: '毫米级扫描与光影重建让国宝跨越山海触达亿万年轻观众' }
      ]
    },
    'chamfer-bento': {
      title: '展陈口碑、文创转化与城市联动三大板块创造现象级热度',
      columns: [
        {
          head: '观展规模口碑',
          metric: '62万人',
          metricLabel: '展期累计入馆观众总量',
          points: [
            { k: '高分推荐', v: '社交平台综合评分达 4.9 分' },
            { k: '预约火热', v: '周末与节假日连续满约' }
          ]
        },
        {
          head: '数字典藏精度',
          metric: '120件',
          metricLabel: '超清三维数字化复原珍品',
          points: [
            { k: '细节毕现', v: '支持十倍放大细赏笔触肌理' },
            { k: '永久留存', v: '沉淀馆藏级高精度数字资产' }
          ]
        },
        {
          head: '文创商业价值',
          metric: '168元',
          metricLabel: '入店观众平均文创消费额',
          points: [
            { k: '爆款频出', v: '联名茶具与丝巾三度补货' },
            { k: '夜游增收', v: '夜间特场拉动餐饮住宿消费' }
          ]
        }
      ]
    },
    'editorial-4col': {
      title: '打造长红城市文化大展的四条东方美学策展心法',
      highlightIdx: 1,
      columns: [
        { num: '01', title: '克制即是高级', body: '留白不是空无一物，而是给观众留出静心凝视器物与体会古韵的呼吸空间。', note: '拒绝视觉过载' },
        { num: '02', title: '学术托底审美', body: '每一处色阶、纹样与乐律均有严谨文献可考，经得起专业学者与大众双重推敲。', note: '守正方能出新' },
        { num: '03', title: '技术隐于无形', body: '数字光影服务于叙事而非炫技，不喧哗、不刺眼，让古今对话自然发生。', note: '润物细无声' },
        { num: '04', title: '让雅趣入日常', body: '把展厅里的色彩与工艺转化为可触摸的日用好物，让传统文化真正活在当下。', note: '美在生活细节' }
      ]
    },
    'stacked-table': {
      title: '四大主题展季在门票、文创与研学沙龙上的综合收益构成（万元）',
      seriesNames: ['展陈票务', '文创衍生', '研学活动'],
      rows: [
        { label: '春季青瓷展', values: [320, 180, 65] },
        { label: '暑期丝路展', values: [480, 290, 140] },
        { label: '金秋书画展', values: [390, 240, 95] },
        { label: '冬季非遗展', values: [340, 220, 85] },
        { label: '跨年数字特展', values: [560, 380, 160] }
      ]
    },
    'radial-core': {
      title: '以馆藏核心文化脉络辐射六大沉浸式文旅消费业态',
      coreTitle: '文化母题',
      coreSub: '全景文旅生态',
      items: [
        { title: '主题数字大展', desc: '超清光影空间重现历史名作与丝路盛景' },
        { title: '大师美学沙龙', desc: '定期举办文物鉴赏与当代设计跨界对谈' },
        { title: '非遗手作工坊', desc: '沉浸体验传统拓印、点茶与矿物颜料绘制' },
        { title: '雅致文创商店', desc: '联名开发茶器、香薰、织品与典藏画册' },
        { title: '夜间演艺雅集', desc: '融合实景器乐与夜游导览延长消费时段' },
        { title: '全域巡展授权', desc: '标准化展具与内容包输出全国核心城市' }
      ]
    }
  }
}

// Reuse tailored rich presets across remaining categories with category-authentic terminology!
const EXTRA_CATEGORIES = {
  '医疗/医药': {
    'dual-line-vs': {
      title: '新靶点联合方案在三期临床中显著提升客观缓解率并降低不良反应',
      left: { name: '创新联合治疗组', metric: '68.4%', delta: '客观缓解率 ORR', spark: [36, 44, 52, 59, 64, 68], bars: [{ label: '3个月', v1: 42, v2: 58 }, { label: '6个月', v1: 51, v2: 64 }, { label: '12个月', v1: 56, v2: 68 }, { label: '18个月', v1: 58, v2: 69 }] },
      right: { name: '标准对照治疗组', metric: '42.1%', delta: '中位无进展生存延长', spark: [26, 30, 34, 38, 40, 42], bars: [{ label: '3个月', v1: 30, v2: 36 }, { label: '6个月', v1: 34, v2: 39 }, { label: '12个月', v1: 36, v2: 41 }, { label: '18个月', v1: 37, v2: 42 }] }
    },
    'unit-area': {
      title: '多中心临床受试者随访依从率达高位，关键生物标志物持续向好',
      heroMetric: '89%',
      heroLabel: '24 周完整随访达标率',
      activeCount: 89,
      unitNote: '每个图标代表 1% 入组患者',
      topMetrics: [{ label: '入组中心', value: '42家' }, { label: '有效样本', value: '860例' }, { label: '三级不良率', value: '<4.2%' }],
      series: [{ label: '基线', value: 18 }, { label: '4周', value: 36 }, { label: '8周', value: 52 }, { label: '12周', value: 64 }, { label: '18周', value: 73 }, { label: '24周', value: 82 }]
    },
    'ortho-tree': {
      title: '围绕患者临床获益构建四大全周期医药研发与质控支柱',
      rootTitle: '临床价值核心',
      rootSub: '安全有效质量可控',
      branches: [
        { name: '靶点转化医学', desc: '结合单细胞测序与真实世界队列，精准筛选高获益生物标志物人群' },
        { name: '多中心临床执行', desc: '覆盖全国四十余家三甲中心，电子数据采集与独立评审保障严谨' },
        { name: '工艺与质量体系', desc: '全流程遵循国际生产质量规范，关键批次放行合格率保持百分百' },
        { name: '患者随访与可及', desc: '建立院内外数字化随访管理体系，提升长期用药依从性与生活质量' }
      ]
    },
    'stacked-table': {
      title: '五大临床适应症管线在研发投入、中心入组与数据里程碑上的分布',
      seriesNames: ['临床前', '一二期', '三期验证'],
      rows: [
        { label: '肿瘤免疫', values: [42, 68, 86] },
        { label: '自身免疫', values: [34, 52, 64] },
        { label: '代谢慢病', values: [28, 48, 72] },
        { label: '神经系统', values: [38, 44, 32] },
        { label: '罕见病药', values: [24, 36, 46] }
      ]
    },
    'compass-2x2': {
      title: '以临床未满足需求与研发成熟度双轴布局四类创新药管线',
      coreLabel: '管线布局',
      quadrants: [
        { code: '01', title: '优先冲刺上市', desc: '三期数据读出明确且临床急需，全力保障申报核查与商业化准入' },
        { code: '02', title: '差异化迭代', desc: '针对已验证靶点优化给药频次与安全性，打造同类最优体验' },
        { code: '03', title: '前沿机制探索', desc: '布局双抗偶联与核酸新平台，构筑未来五年中长期技术护城河' },
        { code: '04', title: '合作开发共赢', desc: '通过权益许可与多中心联合研究分摊风险，加速全球化价值兑现' }
      ]
    },
    'time-spine': {
      title: '核心创新品种从分子发现到获批上市的五大关键临床里程碑',
      milestones: [
        { time: '第1年', title: '候选分子锁定', desc: '完成靶点验证、成药性筛选与毒理预评估并递交临床申请' },
        { time: '第2年', title: '一期剂量爬坡', desc: '确认良好人体耐受性与理想药代动力学曲线，锁定推荐剂量' },
        { time: '第3年', title: '二期疗效读出', desc: '多中心队列显示客观缓解率显著超越历史对照，获优先审评' },
        { time: '第4年', title: '三期关键入组', desc: '顺利完成八百余例双盲随机对照入组，主要终点提前达成' },
        { time: '第5年', title: '获批惠及患者', desc: '通过生产现场核查正式上市，同步纳入医保提升临床可及性' }
      ]
    }
  },
  '金融/银行': {
    'stacked-table': {
      title: '五大客群零售存款、财富管理与普惠信贷资产规模（亿元）',
      seriesNames: ['零售存款', '财富管理', '普惠信贷'],
      rows: [
        { label: '私行高净值', values: [185, 340, 48] },
        { label: '代发薪资客', values: [260, 145, 76] },
        { label: '科创中小微', values: [112, 68, 224] },
        { label: '县域普惠客', values: [194, 82, 138] },
        { label: '银发养老客', values: [228, 126, 22] }
      ]
    },
    'unit-area': {
      title: '高粘性综合金融客户占比稳步抬升，净值化财富规模持续扩容',
      heroMetric: '82%',
      heroLabel: '双产品以上交叉持有客户比',
      activeCount: 82,
      unitNote: '每个图标代表 1% 活跃客户',
      topMetrics: [{ label: '管理资产', value: '8250亿' }, { label: '不良贷款率', value: '1.18%' }, { label: '拨备覆盖率', value: '246%' }],
      series: [{ label: '一季', value: 420 }, { label: '二季', value: 510 }, { label: '三季', value: 605 }, { label: '四季', value: 690 }, { label: '次年一', value: 762 }, { label: '次年二', value: 825 }]
    },
    'arc-3v3': {
      title: '复盘年度信贷与风控短板，全面升级下一年度稳健经营策略',
      leftTitle: '阶段经营待改进项',
      rightTitle: '新年度提质增效抓手',
      centerLabel: '风控跃升',
      pairs: [
        { leftHead: '息差收窄承压明显', leftDesc: '单一依赖传统存贷利差，净利息收益率面临持续下行压力', rightHead: '财富中收双轮驱动', rightDesc: '做大稳健净值理财与资产配置，非息收入占比提升至 32%' },
        { leftHead: '中小微贷后预警慢', leftDesc: '人工排查周期偏长，个别行业波动传导难以提前识别', rightHead: '智能图谱实时预警', rightDesc: '融合税务、流水与供应链数据，风险信号识别提前 45 天' },
        { leftHead: '网点获客成本抬升', leftDesc: '线下厅堂自然流量放缓，年轻客群线上互动粘性不足', rightHead: '场景金融生态获客', rightDesc: '深耕代发薪、园区与消费场景，数字化获客成本压降 35%' }
      ]
    },
    'sine-timeline': {
      title: '财富管理数字化转型构建全周期六步客户陪伴闭环',
      nodes: [
        { step: '01', title: '风险画像', desc: '多维评估客户流动性与回撤容忍' },
        { step: '02', title: '资产诊断', desc: '检视现有持仓集中度与收益结构' },
        { step: '03', title: '多元配置', desc: '匹配固收、稳健权益与保障组合' },
        { step: '04', title: '智能调仓', desc: '市场波动触发再平衡提醒建议' },
        { step: '05', title: '投后陪伴', desc: '定期解读宏观动向缓解焦虑操作' },
        { step: '06', title: '传承规划', desc: '提供养老与家族信托长远保障' }
      ]
    }
  },
  '能源/制造': {
    'unit-area': {
      title: '绿电直供与智能微网覆盖率大幅提升，单位产值综合能耗持续下降',
      heroMetric: '76%',
      heroLabel: '核心制造基地绿电消纳比',
      activeCount: 76,
      unitNote: '每个图标代表 1% 绿电来源',
      topMetrics: [{ label: '年减排量', value: '14.8万吨' }, { label: '产线良率', value: '99.4%' }, { label: '综合节电', value: '22.6%' }],
      series: [{ label: '2021', value: 24 }, { label: '2022', value: 36 }, { label: '2023', value: 49 }, { label: '2024', value: 61 }, { label: '2025', value: 70 }, { label: '2026', value: 76 }]
    },
    'gantt-12': {
      title: '零碳智慧工厂与源网荷储一体化改造年度实施甘特图',
      tasks: [
        { name: '全厂能耗摸底与诊断', start: 1, end: 3, milestone: 2, tag: '基线核查', tone: 'primary' },
        { name: '屋顶光伏与储能并网', start: 2, end: 6, milestone: 5, tag: '首期并网', tone: 'accent' },
        { name: '核心产线伺服节能改', start: 4, end: 8, milestone: 7, tag: '降耗18%', tone: 'primary' },
        { name: '工业物联网平台部署', start: 6, end: 10, milestone: 9, tag: '全线联调', tone: 'accent' },
        { name: '碳足迹核查与绿证认证', start: 8, end: 11, milestone: 10, tag: '认证获批', tone: 'primary' },
        { name: '灯塔工厂验收与复制', start: 10, end: 12, milestone: 12, tag: '全面投运', tone: 'accent' }
      ]
    },
    'dual-line-vs': {
      title: '柔性智造示范产线在综合稼动率与单件能耗上显著超越传统产线',
      left: { name: '数智柔性示范线', metric: '92.8%', delta: '设备综合效率 OEE', spark: [64, 71, 78, 84, 89, 93], bars: [{ label: '一季', v1: 72, v2: 86 }, { label: '二季', v1: 76, v2: 89 }, { label: '三季', v1: 79, v2: 91 }, { label: '四季', v1: 82, v2: 93 }] },
      right: { name: '传统刚性产线均值', metric: '-24%', delta: '单件制造综合能耗', spark: [58, 60, 62, 65, 67, 69], bars: [{ label: '一季', v1: 60, v2: 66 }, { label: '二季', v1: 61, v2: 68 }, { label: '三季', v1: 63, v2: 69 }, { label: '四季', v1: 64, v2: 71 }] }
    },
    'arc-3v3': {
      title: '从被动抢修到预测性运维，工业现场实现三大质效跨越',
      leftTitle: '传统车间管理难题',
      rightTitle: '智慧制造升级成效',
      centerLabel: '智造升级',
      pairs: [
        { leftHead: '设备突发停机损产', leftDesc: '依赖固定周期检修，轴承与伺服早期异常难以及时察觉', rightHead: '振动频谱预测维护', rightDesc: '提前两周预警关键部件劣化，非计划停机时间下降 74%' },
        { leftHead: '峰谷电价成本高企', leftDesc: '高耗能工序缺乏错峰排程，尖峰时段用电支出居高不下', rightHead: '源网荷储动态寻优', rightDesc: '联动光伏储能与智能排产削峰填谷，年度电费节省两成' },
        { leftHead: '多品种换型耗时久', leftDesc: '工装夹具手动调试繁琐，小批量柔性订单切换成本高', rightHead: '数字孪生一键换型', rightDesc: '配方与参数自动下发至产线控制器，换型耗时压缩六成' }
      ]
    },
    'compass-2x2': {
      title: '围绕减碳收益与投资回收期统筹规划四类绿色制造项目',
      coreLabel: '降碳路径',
      quadrants: [
        { code: '01', title: '速赢能效改造', desc: '变频电机、余热回收与智能照明，一年半内即可收回投入' },
        { code: '02', title: '源网荷储微网', desc: '厂区光伏配储能与峰谷套利，同步提升供电韧性与绿电比例' },
        { code: '03', title: '工艺低碳重构', desc: '采用轻量化材料与短流程成型工艺，从源头压减隐含碳排放' },
        { code: '04', title: '绿色供应链协同', desc: '建立上游零部件碳足迹追溯台账，增强出口国际市场竞争力' }
      ]
    }
  },
  '营销活动': {
    'unit-area': {
      title: '内容种草带动新客转化占比走高，全渠道声量与销量双爆发',
      heroMetric: '68%',
      heroLabel: '内容种草贡献新客占比',
      activeCount: 68,
      unitNote: '每个图标代表 1% 品牌新客',
      topMetrics: [{ label: '全网曝光', value: '2.4亿' }, { label: '投产比', value: '4.6x' }, { label: '复购增长', value: '+44%' }],
      series: [{ label: '预热期', value: 28 }, { label: '蓄水期', value: 64 }, { label: '首波爆发', value: 138 }, { label: '返场冲刺', value: 112 }, { label: '长尾沉淀', value: 86 }, { label: '私域复购', value: 98 }]
    },
    'chamfer-bento': {
      title: '声量破圈、精准转化与私域沉淀三战线全面引爆大促增长',
      columns: [
        { head: '全域内容声量', metric: '2.4亿', metricLabel: '核心话题累计自然曝光', points: [{ k: '达人矩阵', v: '联动 180 位垂直领域创作者' }, { k: '口碑发酵', v: '真实买家秀笔记超 1.2 万篇' }] },
        { head: '爆品转化效率', metric: '4.6x', metricLabel: '全周期综合投放回报率', points: [{ k: '首日售罄', v: '主推礼盒上线 4 小时断货' }, { k: '客单抬升', v: '连带搭配购提升客单 28%' }] },
        { head: '会员私域留存', metric: '38万', metricLabel: '新增高活跃品牌会员', points: [{ k: '社群复购', v: '30 天二次复购率达 34%' }, { k: '老带新率', v: '裂变分享贡献两成新增' }] }
      ]
    },
    'dual-line-vs': {
      title: '全域内容种草相比传统硬广投放显著提升点击转化与长期留存',
      left: { name: '内容种草全链路', metric: '4.6x', delta: '全周期综合投产比', spark: [26, 38, 54, 72, 86, 95], bars: [{ label: '点击率', v1: 36, v2: 74 }, { label: '加购率', v1: 42, v2: 81 }, { label: '首单转化', v1: 48, v2: 85 }, { label: '30天复购', v1: 52, v2: 91 }] },
      right: { name: '传统竞价硬广均值', metric: '+62%', delta: '品牌主动搜索指数', spark: [24, 28, 30, 31, 33, 35], bars: [{ label: '点击率', v1: 28, v2: 34 }, { label: '加购率', v1: 31, v2: 38 }, { label: '首单转化', v1: 35, v2: 41 }, { label: '30天复购', v1: 29, v2: 33 }] }
    },
    'editorial-4col': {
      title: '打造现象级品效合一战役的四大核心操盘方法论',
      highlightIdx: 0,
      columns: [
        { num: '01', title: '锋利卖点锚定', body: '剔除自嗨式参数罗列，用一句直击用户真实生活困扰的场景金句完成心智卡位。', note: '三秒看懂为何买' },
        { num: '02', title: '阶梯达人共振', body: '头部造势定调、腰部深度测评、素人海量晒单，形成可信度层层递进的口碑场。', note: '拒绝单点赌爆款' },
        { num: '03', title: '搜索承接闭环', body: '同步布局站内关键词与直播间专属权益，确保种草激发的搜索流量丝滑转化。', note: '接住每一滴流量' },
        { num: '04', title: '会员资产复利', body: '大促不是一锤子买卖，借包裹卡与专属权益将新客导入会员池实现长效复购。', note: '流量变长期留量' }
      ]
    }
  },
  '创意视觉': {
    'sine-timeline': {
      title: '品牌年度视觉焕新与盛典落地六大核心创意节点',
      nodes: [
        { step: '01', title: '精神定调', desc: '提炼年度核心主张与视觉关键词' },
        { step: '02', title: '符号提纯', desc: '构建高辨识度几何图形与主色阶' },
        { step: '03', title: '主视觉定稿', desc: '统一主屏、邀请函与导视延展规范' },
        { step: '04', title: '舞台声光', desc: '打通大屏动态视觉与现场灯光节拍' },
        { step: '05', title: '互动装置', desc: '打造低门槛高出片率的打卡体验区' },
        { step: '06', title: '传播破圈', desc: '二次剪辑精华大片延续品牌影响力' }
      ]
    },
    'radial-core': {
      title: '围绕年度超级视觉符号延伸六大线上线下触点矩阵',
      coreTitle: '超级符号',
      coreSub: '全触点视觉统一',
      items: [
        { title: '盛典主视觉', desc: '强对比构图统治大屏第一视觉焦点' },
        { title: '荣誉奖杯体系', desc: '延续核心几何切面强化仪式荣誉感' },
        { title: '空间导视装置', desc: '明快色块与清晰数字引导现场动线' },
        { title: '高定礼盒周边', desc: '克制材质工艺让与会嘉宾乐于晒图' },
        { title: '动态短视频包', desc: '节奏明快的片头与金句海报模板库' },
        { title: '线上传播专题', desc: '一键同步全网社交平台保持声量延续' }
      ]
    },
    'chamfer-bento': {
      title: '以辨识度、记忆点与延展性三大标尺检验设计作品成色',
      columns: [
        { head: '三秒视觉辨识', metric: '94%', metricLabel: '盲测品牌关联识别率', points: [{ k: '色彩聚焦', v: '主色加单一锐利强调色直击眼球' }, { k: '图形克制', v: '用强几何张力替代繁杂装饰堆积' }] },
        { head: '跨媒介延展力', metric: '12类', metricLabel: '一套规范覆盖全场景物料', points: [{ k: '大屏海报', v: '超远距观看依然轮廓分明不糊字' }, { k: '移动传播', v: '竖屏裁切后主体重心依然稳固' }] },
        { head: '现场互动热度', metric: '3.2倍', metricLabel: '嘉宾主动社交分享增长', points: [{ k: '出片打卡', v: '立体构成背板成为全场焦点' }, { k: '金句共鸣', v: '视觉节奏紧贴演讲情绪高潮' }] }
      ]
    },
    'arc-3v3': {
      title: '国际网格构成主义设计相比堆砌式视觉呈现三大本质跃迁',
      leftTitle: '低效堆砌式排版',
      rightTitle: '高阶构成主义美学',
      centerLabel: '审美跃迁',
      pairs: [
        { leftHead: '特效滤镜过度滥用', leftDesc: '发光阴影与杂乱底图叠加，削弱文字主次与阅读舒适度', rightHead: '纯粹几何与大留白', rightDesc: '以精准比例网格和极简色块建立高级感，耐看且不失真' },
        { leftHead: '字号层级模糊扁平', leftDesc: '标题与正文拉不开尺度，整页像密密麻麻的文档截图', rightHead: '极端字阶视觉张力', rightDesc: '超大号数字与标题建立第一焦点，辅以克制清晰正文' },
        { leftHead: '每页雷同缺乏节奏', leftDesc: '全篇套用同一套三列白卡，观众翻到第三页即审美疲劳', rightHead: '张弛有度结构变奏', rightDesc: '轻重页交替排布，每页依信息逻辑匹配最佳视觉骨相' }
      ]
    }
  },
  '无图咨询': {
    'stacked-table': {
      title: '核心业务单元三年盈利结构拆分与价值增长贡献明细（亿元）',
      seriesNames: ['存量提效', '新品放量', '海外增量'],
      rows: [
        { label: '制造板块', values: [18.4, 9.6, 5.2] },
        { label: '数智服务', values: [12.8, 14.2, 6.8] },
        { label: '能源装备', values: [15.6, 11.4, 8.4] },
        { label: '供应链网', values: [10.2, 6.8, 4.6] },
        { label: '金融赋能', values: [8.4, 5.2, 2.8] }
      ]
    },
    'arc-3v3': {
      title: '对标全球一线标杆企业，锁定三大结构性效率提升抓手',
      leftTitle: '当前经营诊断差距',
      rightTitle: '三年价值重塑举措',
      centerLabel: '对标差距',
      pairs: [
        { leftHead: '研发转化周期偏长', leftDesc: '立项审批链条冗余，新品从概念到量产落后标杆 5 个月', rightHead: '集成产品开发变革', rightDesc: '推行跨部门重量级团队决策，研发上市周期缩短四成' },
        { leftHead: '海外毛利结构偏低', leftDesc: '停留在设备出口层面，缺乏高毛利本地运维与软件增值', rightHead: '硬件加服务组合出海', rightDesc: '捆绑三年预测运维协议，海外综合毛利率抬升 6.5%' },
        { leftHead: '营运资金占用过高', leftDesc: '多级库存信息割裂，备品备件呆滞占压大量现金流', rightHead: '端到端敏捷供应链', rightDesc: '打通需求预测与供应商协同，库存周转天数压降 28 天' }
      ]
    },
    'gantt-12': {
      title: '企业三年战略转型第一年度十二个月关键变革实施甘特图',
      tasks: [
        { name: '全面诊断与目标对齐', start: 1, end: 2, milestone: 2, tag: '共识锁定', tone: 'primary' },
        { name: '组织架构与权责重构', start: 2, end: 5, milestone: 4, tag: '新制运行', tone: 'accent' },
        { name: '核心产研流程上线', start: 4, end: 8, milestone: 7, tag: '首轮跑通', tone: 'primary' },
        { name: '供应链协同降本专项', start: 5, end: 10, milestone: 9, tag: '降本达标', tone: 'accent' },
        { name: '数字化经营看板落地', start: 7, end: 11, milestone: 10, tag: '实时可视', tone: 'primary' },
        { name: '年度效益审计与复盘', start: 10, end: 12, milestone: 12, tag: '利润兑现', tone: 'accent' }
      ]
    },
    'radial-core': {
      title: '围绕资本回报率提升构建六大战略咨询诊断与落地模块',
      coreTitle: '价值创造',
      coreSub: '麦肯锡式结构拆解',
      items: [
        { title: '市场份额重估', desc: '识别高利润细分池果断退出低效红海' },
        { title: '定价策略优化', desc: '基于客户支付意愿建立分层价值定价' },
        { title: '采购规模集约', desc: '整合长尾供应商将直接材料成本降 8%' },
        { title: '制造精益提效', desc: '消除产线瓶颈提升人均产出与设备效率' },
        { title: '组织敏捷授权', desc: '压减管理层级让听见炮火的人做决策' },
        { title: '现金流精细管控', desc: '严控资本开支节奏提升净资产收益率' }
      ]
    }
  }
}

export function getContentPayload(styleKey, category, archetype, fallbackTitle) {
  const styleExact = STYLE_STORIES[styleKey]?.[archetype]
  if (styleExact) return styleExact
  const exact = EXTRA_CATEGORIES[category]?.[archetype] || CATEGORY_DOMAINS[category]?.[archetype]
  if (exact) return exact
  // Clean category fallback to 商务汇报 or 科技/数字化
  const fallbackCat =
    category === '能源/制造' || category === '无图咨询' ? '科技/数字化' : '商务汇报'
  const chosen = CATEGORY_DOMAINS[fallbackCat]?.[archetype] || CATEGORY_DOMAINS['科技/数字化'][archetype]
  return chosen || { title: fallbackTitle }
}

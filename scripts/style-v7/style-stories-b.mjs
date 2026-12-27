/**
 * Bespoke, end-to-end story-consistent Chinese sample datasets for Styles 21–40.
 * Every slide4 & slide5 matches its style's exact coverTitle/tocItems, keeps titles <=23 chars,
 * uses unified comparison metrics/units on dual-line-vs, short unitNote (<=13 chars), and zero widows.
 */
export const STYLE_STORIES_B = {
  'gov-cloud-data': {
    'stacked-table': {
      title: '五大高频公共数据领域年度共享调用量与脱敏供给明细（亿次）',
      seriesNames: ['政务协同', '民生服务', '授权运营'],
      rows: [
        { label: '市场监管域', values: [18.6, 12.4, 9.2] },
        { label: '交通物流域', values: [14.2, 16.8, 11.4] },
        { label: '医疗健康域', values: [11.8, 19.4, 7.6] },
        { label: '普惠金融域', values: [9.6, 8.2, 15.8] },
        { label: '生态气象域', values: [8.4, 10.6, 6.4] }
      ]
    },
    'radial-core': {
      title: '围绕安全合规公共数据底座构建六大开放应用治理体系',
      coreTitle: '数据底座',
      coreSub: '安全合规流通',
      items: [
        { title: '目录一本账', desc: '全量梳理省市县三级公共数据资源清单' },
        { title: '分类分级管', desc: '明确无条件共享、受控共享与脱敏边界' },
        { title: '隐私计算舱', desc: '实现原始数据不出域、可用不可见核验' },
        { title: '授权运营制', desc: '规范金融医疗等高价值场景开发与分润' },
        { title: '免证一网办', desc: '高频电子证照自动调用减少群众重复交材' },
        { title: '全链可审计', desc: '实时留痕追踪每次调用筑牢安全合规底线' }
      ]
    }
  },

  'gov-emerald-rural': {
    'unit-area': {
      title: '生态示范村农户增收覆盖达 95%，绿色农业产值持续跃升',
      heroMetric: '95%',
      heroLabel: '示范区农户增收覆盖率',
      activeCount: 95,
      unitNote: '每个图标代表 1% 受益农户',
      topMetrics: [
        { label: '集体年收入', value: '+46%' },
        { label: '绿色认证品', value: '128个' },
        { label: '数字农田比', value: '84%' }
      ],
      series: [
        { label: '2021', value: 22 },
        { label: '2022', value: 36 },
        { label: '2023', value: 54 },
        { label: '2024', value: 78 },
        { label: '2025', value: 108 },
        { label: '2026', value: 142 }
      ]
    },
    'radial-core': {
      title: '以生态价值转化为核心统筹推进六大乡村振兴协同引擎',
      coreTitle: '和美乡村',
      coreSub: '生态共富协同',
      items: [
        { title: '智慧高标农田', desc: '水肥一体物联网监测提升亩均单产与品质' },
        { title: '地理标志品牌', desc: '统一品控溯源打造高溢价区域特色农产品' },
        { title: '冷链电商直达', desc: '产地预冷与直播助农缩短田间到餐桌链路' },
        { title: '农文旅深融合', desc: '盘活闲置农房发展生态民宿与四季研学游' },
        { title: '绿色生态补偿', desc: '探索林下经济与生态碳汇拓宽村集体收入' },
        { title: '数字基层善治', desc: '推行乡村积分制与网格服务提升治理效能' }
      ]
    }
  },

  'gov-red-gold': {
    'time-spine': {
      title: '党建引领重点民生工程与基层治理现代化的五年扎实答卷',
      milestones: [
        { time: '2022', title: '筑牢基层组织堡垒', desc: '建成百余个红色网格驿站，实现重点社区党群服务全覆盖' },
        { time: '2023', title: '攻坚十项民生实事', desc: '优先补齐老旧小区加梯、托育助餐与社区医疗服务短板' },
        { time: '2024', title: '深化党建引领共治', desc: '推行群众点单、支部派单、党员接单闭环机制解民忧' },
        { time: '2025', title: '赋能基层减负增效', desc: '精简重复台账与证明事项，干部下沉一线时长提升四成' },
        { time: '2026', title: '迈向高质量发展新篇', desc: '群众满意度连年攀升，形成可复制推广的基层善治样板' }
      ]
    },
    'chamfer-bento': {
      title: '政治引领、民生实事与基层治理三大战线交出过硬答卷',
      columns: [
        {
          head: '民生实事兑现',
          metric: '98.2%',
          metricLabel: '年度重点民生事项办结率',
          points: [
            { k: '老旧改造', v: '惠及 4.6 万户居民居住升级' },
            { k: '一老一小', v: '新建社区长者食堂与托育点 68 处' }
          ]
        },
        {
          head: '基层网格效能',
          metric: '24小时',
          metricLabel: '群众急难诉求平均响应圈',
          points: [
            { k: '接诉即办', v: '热线工单一次解决率达 93.4%' },
            { k: '报表减负', v: '基层常规报表压减 62%' }
          ]
        },
        {
          head: '群众口碑认可',
          metric: '96.5%',
          metricLabel: '第三方实名调研综合满意度',
          points: [
            { k: '志愿联动', v: '在职党员下沉服务超 12 万人次' },
            { k: '标杆示范', v: '十二个社区入选省级善治典型' }
          ]
        }
      ]
    }
  },

  'huawei-crimson-enterprise': {
    'gantt-12': {
      title: '全栈云网融合数字化底座年度架构演进甘特路线图',
      tasks: [
        { name: '骨干光网底座升级', start: 1, end: 4, milestone: 3, tag: '双活打通', tone: 'primary' },
        { name: '云原生容器统一池', start: 2, end: 6, milestone: 5, tag: '万核投产', tone: 'accent' },
        { name: '零信任安全网关层', start: 4, end: 8, milestone: 7, tag: '等保测评', tone: 'primary' },
        { name: '全域智能运维中枢', start: 6, end: 10, milestone: 9, tag: '秒级定位', tone: 'accent' },
        { name: '核心生产系统割接', start: 8, end: 11, milestone: 10, tag: '零中断过', tone: 'primary' },
        { name: '政企标杆全面推广', start: 10, end: 12, milestone: 12, tag: '规模交付', tone: 'accent' }
      ]
    },
    'arc-3v3': {
      title: '全栈云网融合底座相比传统烟囱架构的三项生产级跃升',
      leftTitle: '传统烟囱架构痛点',
      rightTitle: '全栈云网融合优势',
      centerLabel: '架构演进',
      pairs: [
        { leftHead: '云网割裂排障漫长', leftDesc: '网络与算力分属不同管理域，跨层故障定位需数小时', rightHead: '云网一体全域可视', rightDesc: '拓扑与流量实时联动感知，核心故障恢复耗时降 84%' },
        { leftHead: '多厂异构运维沉重', leftDesc: '各类硬件接口不统一，扩容变更依赖人工逐台配置', rightHead: '统一编排声明交付', rightDesc: '标准化算网抽象屏蔽底层差异，资源开通缩至分钟级' },
        { leftHead: '边界防御难防内透', leftDesc: '静态防火墙粒度过粗，东西向异常访问难以及时阻断', rightHead: '内生零信任微隔离', rightDesc: '逐请求动态身份校验与加密传输，保障核心生产零越权' }
      ]
    }
  },

  'industrial-deep-blue': {
    'dual-line-vs': {
      title: '推行标准化安全实训后产线隐患闭环率大幅超越基线',
      seriesNames: ['巡检发现', '按期闭环'],
      unit: '%',
      left: {
        name: '标准化示范车间',
        metric: '99.6%',
        delta: '安全隐患按期闭环率',
        spark: [88, 92, 95, 97, 99, 100],
        bars: [
          { label: '一季', v1: 92, v2: 98 },
          { label: '二季', v1: 95, v2: 99 },
          { label: '三季', v1: 97, v2: 100 },
          { label: '四季', v1: 98, v2: 100 }
        ]
      },
      right: {
        name: '整改前历史基线',
        metric: '81.4%',
        delta: '安全隐患按期闭环率',
        spark: [74, 76, 78, 79, 80, 81],
        bars: [
          { label: '一季', v1: 72, v2: 78 },
          { label: '二季', v1: 75, v2: 80 },
          { label: '三季', v1: 77, v2: 82 },
          { label: '四季', v1: 79, v2: 85 }
        ]
      }
    },
    'arc-3v3': {
      title: '车间安全生产管理从被动抢修迈向主动防御的三大转变',
      leftTitle: '传统现场作业隐患',
      rightTitle: '精工安全体系成效',
      centerLabel: '安全升级',
      pairs: [
        { leftHead: '启停依赖个人经验', leftDesc: '交接班口头传达参数，误操作易触发设备联锁停机', rightHead: '红线清单双人互检', rightDesc: '扫码核对三十项启停关键点，人为误操作率降至零' },
        { leftHead: '告警分级界定模糊', leftDesc: '微小异常与高危故障混排，现场处置次序易发生延误', rightHead: '三级响应秒级隔离', rightDesc: '红橙黄三色声光联动，高危工位三秒自动切断气电' },
        { leftHead: '事故复盘流于形式', leftDesc: '纸质记录归档后缺乏跟踪，同类隐患跨班组反复出现', rightHead: '实训考核闭环清零', rightDesc: '典型案例转为实操考题，隐患整改验收通过率 99.6%' }
      ]
    }
  },

  'industrial-schneider-green': {
    'unit-area': {
      title: '智慧工厂绿电直供与 AR 装配渗透达 76%，单位能耗持续下行',
      heroMetric: '76%',
      heroLabel: '核心产线绿电直供占比',
      activeCount: 76,
      unitNote: '每个图标代表 1% 绿电来源',
      topMetrics: [
        { label: '装配错漏率', value: '-88%' },
        { label: '单件能耗', value: '-22.6%' },
        { label: '产线良率', value: '99.4%' }
      ],
      series: [
        { label: '2021', value: 24 },
        { label: '2022', value: 36 },
        { label: '2023', value: 49 },
        { label: '2024', value: 61 },
        { label: '2025', value: 70 },
        { label: '2026', value: 76 }
      ]
    },
    'compass-2x2': {
      title: '围绕减碳回报与一线提效规划四类智慧工厂零碳项目',
      coreLabel: '降碳路径',
      quadrants: [
        { code: '01', title: '速赢能效改造', desc: '变频电机、余热回收与智能照明，一年半即可收回投入' },
        { code: '02', title: '源网荷储微网', desc: '厂区光伏配储能与峰谷套利，同步提升韧性与绿电占比' },
        { code: '03', title: 'AR 辅助精益装配', desc: '一线眼镜实时叠加扭矩与步序指引，新人上岗提速一倍' },
        { code: '04', title: '绿色供应链追溯', desc: '构建上游零部件碳足迹台账，显著增强产品出口竞争力' }
      ]
    }
  },

  'marketing-emerald-peach': {
    'unit-area': {
      title: '春季联名款吸引 68% 年轻新客进店，礼盒连带率创新高',
      heroMetric: '68%',
      heroLabel: '限定联名首购新客占比',
      activeCount: 68,
      unitNote: '每个图标代表 1% 进店新客',
      topMetrics: [
        { label: '门店客流', value: '+84%' },
        { label: '礼盒连带率', value: '56%' },
        { label: '打卡笔记', value: '4.2万篇' }
      ],
      series: [
        { label: '第1周', value: 34 },
        { label: '第2周', value: 68 },
        { label: '第3周', value: 112 },
        { label: '第4周', value: 146 },
        { label: '第5周', value: 128 },
        { label: '第6周', value: 138 }
      ]
    },
    'chamfer-bento': {
      title: '美学包装、快闪空间与社交裂变三支点引爆春季联名焕新',
      columns: [
        {
          head: '高颜值爆品力',
          metric: '4小时',
          metricLabel: '首批限量春季礼盒售罄耗时',
          points: [
            { k: '撞色识别', v: '墨绿桃粉高辨识度礼袋自带传播' },
            { k: '毛利跃升', v: '联名系列综合毛利率提高 7.4%' }
          ]
        },
        {
          head: '快闪空间体验',
          metric: '84%',
          metricLabel: '主题快闪店周边客流拉升',
          points: [
            { k: '驻留时长', v: '香氛试妆互动区延长停留 18 分钟' },
            { k: '出片打卡', v: '自然打卡分享转化率达 41%' }
          ]
        },
        {
          head: '年轻客群破圈',
          metric: '32万',
          metricLabel: '新增 95 后品牌注册会员',
          points: [
            { k: '二次回店', v: '领取正装回购券核销率达 38%' },
            { k: '全网声量', v: '春季限定话题自然曝光破 1.8 亿' }
          ]
        }
      ]
    }
  },

  'marketing-red-white': {
    'dual-line-vs': {
      title: 'KFS 内容种草矩阵相比传统硬广实现投产比与转化双突破',
      seriesNames: ['点击加购', '成交转化'],
      unit: '%',
      left: {
        name: 'KFS 内容种草组',
        metric: '4.6x',
        delta: '全周期综合投产比 ROI',
        spark: [2.4, 3.1, 3.6, 4.0, 4.3, 4.6],
        bars: [
          { label: '预热期', v1: 36, v2: 52 },
          { label: '蓄水期', v1: 48, v2: 68 },
          { label: '爆发期', v1: 62, v2: 86 },
          { label: '返场期', v1: 54, v2: 74 }
        ]
      },
      right: {
        name: '传统竞价硬广组',
        metric: '1.9x',
        delta: '全周期综合投产比 ROI',
        spark: [1.5, 1.6, 1.7, 1.8, 1.8, 1.9],
        bars: [
          { label: '预热期', v1: 18, v2: 24 },
          { label: '蓄水期', v1: 22, v2: 28 },
          { label: '爆发期', v1: 28, v2: 36 },
          { label: '返场期', v1: 21, v2: 26 }
        ]
      }
    },
    'editorial-4col': {
      title: '打造大促品效合一爆款战役的四项核心操盘方法论',
      highlightIdx: 0,
      columns: [
        { num: '01', title: '锋利卖点锚定', body: '摒弃自嗨式参数罗列，用一句直击生活困扰的场景痛点完成三秒心智卡位。', note: '三秒看懂为何下单' },
        { num: '02', title: '阶梯达人共振', body: '头部定调造势、腰部深度测评、素人海量晒单，层层夯实可信口碑转化场。', note: '拒绝单点豪赌爆款' },
        { num: '03', title: '搜索承接闭环', body: '同步卡位站内热搜词与品牌自播专属权益，确保种草激发的搜索流量丝滑成交。', note: '接住每一滴精准流' },
        { num: '04', title: '会员资产复利', body: '借包裹卡与复购专享券将大促新客沉淀至会员池，让短期声量转化为长期留量。', note: '流量沉淀长期复购' }
      ]
    }
  },

  'mckinsey-consulting-noimg': {
    'stacked-table': {
      title: '近三年累计海外区域盈利结构拆分与价值增长明细（亿元）',
      seriesNames: ['存量提效', '本地产销', '服务增值'],
      rows: [
        { label: '东南亚区', values: [18.4, 14.2, 6.4] },
        { label: '墨西哥区', values: [15.6, 16.8, 5.2] },
        { label: '中东非洲', values: [12.8, 9.4, 4.8] },
        { label: '西欧市场', values: [14.2, 7.6, 8.4] },
        { label: '南美市场', values: [8.4, 5.2, 2.8] }
      ]
    },
    'arc-3v3': {
      title: '对标全球一线出海标杆企业，锁定三大结构性降本增效抓手',
      leftTitle: '当前出海诊断差距',
      rightTitle: '三年价值重塑举措',
      centerLabel: '对标差距',
      pairs: [
        { leftHead: '单一出口关税承压', leftDesc: '高度依赖国内整机发运，贸易壁垒与海运波动侵蚀利润', rightHead: '东南亚墨西哥双支点', rightDesc: '核心总装本地化叠加区域自贸红利，关税成本降 38%' },
        { leftHead: '海外毛利结构偏低', leftDesc: '停留在一次性设备售卖，缺乏高毛利本地运维与软件增值', rightHead: '硬件加服务组合出海', rightDesc: '捆绑三年预测运维协议，海外综合毛利率抬升 6.5%' },
        { leftHead: '跨区备件库存积压', leftDesc: '多国仓网信息割裂，呆滞备品占压大量海外营运资金', rightHead: '端到端敏捷供应链', rightDesc: '打通区域需求预测与中心仓调拨，库存周转提速 28 天' }
      ]
    }
  },

  'medical-bright-blue': {
    'unit-area': {
      title: '多中心三期临床随访达标率达 89%，无进展生存持续占优',
      heroMetric: '89%',
      heroLabel: '24 周完整随访达标率',
      activeCount: 89,
      unitNote: '每个图标代表 1% 入组患者',
      topMetrics: [
        { label: '参研中心', value: '42家' },
        { label: '随机入组', value: '860例' },
        { label: '三级不良率', value: '<4.2%' }
      ],
      series: [
        { label: '基线', value: 18 },
        { label: '4周', value: 36 },
        { label: '8周', value: 52 },
        { label: '12周', value: 64 },
        { label: '18周', value: 73 },
        { label: '24周', value: 82 }
      ]
    },
    'ortho-tree': {
      title: '围绕精准靶向临床获益构建四大研发与质量控制支柱',
      rootTitle: '临床获益核心',
      rootSub: '安全有效质量可控',
      branches: [
        { name: '伴随诊断精准分层', desc: '结合基因测序与生物标志物队列，精准锁定高应答获益人群' },
        { name: '多中心双盲严控', desc: '覆盖全国四十二家三甲医院，独立影像评审保障终点客观' },
        { name: '安全性全程护航', desc: '建立分级不良反应干预规范，严重事件发生率低于对照组' },
        { name: '院内外随访闭环', desc: '数字化患者管理追踪长期生存数据，显著提升用药依从性' }
      ]
    }
  },

  'medical-purple-gold': {
    'stacked-table': {
      title: '五大双抗与 ADC 重点管线分阶段临床入组样本分布（例）',
      seriesNames: ['临床一期', '临床二期', '三期确证'],
      rows: [
        { label: '实体瘤双抗', values: [48, 126, 280] },
        { label: '二代偶联药', values: [42, 118, 240] },
        { label: '自免双靶点', values: [36, 94, 160] },
        { label: '中枢穿透药', values: [32, 78, 92] },
        { label: '罕见病管线', values: [24, 56, 68] }
      ]
    },
    'compass-2x2': {
      title: '以临床未满足需求与研发成熟度双轴布局四类创新药管线',
      coreLabel: '管线布局',
      quadrants: [
        { code: '01', title: '优先冲刺上市', desc: '三期读出明确且临床急需，全力保障核查与商业化准入' },
        { code: '02', title: '差异化二代迭代', desc: '针对已验证靶点优化毒素连接子，显著拓宽治疗窗口' },
        { code: '03', title: '前沿双抗新平台', desc: '布局自主定点偶联与双表位设计，筑牢中长期专利壁垒' },
        { code: '04', title: '全球化授权合作', desc: '借海外权益许可分摊多中心成本，加速全球临床兑现' }
      ]
    }
  },

  'medical-teal-care': {
    'unit-area': {
      title: '重点专科优质护理达标率升至 96%，患者满意度同步跃升',
      heroMetric: '96%',
      heroLabel: '围术期护理质控达标率',
      activeCount: 96,
      unitNote: '每个图标代表 1% 达标病区',
      topMetrics: [
        { label: '不良事件率', value: '-64%' },
        { label: '平均住院日', value: '-1.8天' },
        { label: '患者好评率', value: '98.4%' }
      ],
      series: [
        { label: '一季', value: 84 },
        { label: '二季', value: 88 },
        { label: '三季', value: 91 },
        { label: '四季', value: 93 },
        { label: '次年一', value: 95 },
        { label: '次年二', value: 96 }
      ]
    },
    'time-spine': {
      title: '基于循证路径的智慧病房围术期全流程五步照护闭环',
      milestones: [
        { time: '术前评估', title: '多维风险筛查', desc: '智能量表自动识别营养、跌倒与血栓高危个体并前置干预' },
        { time: '术日交接', title: '零差错核对闭环', desc: '移动护理终端扫码核验身份与管路标识，缩短交接耗时' },
        { time: '术后监护', title: '无感体征连续采', desc: '床旁物联网实时监测心率血氧，异常趋势提前发出预警' },
        { time: '快速康复', title: '精准镇痛早下床', desc: '推行多模式镇痛与早期阶梯活动，显著减少术后并发症' },
        { time: '出院延续', title: '居家随访常陪伴', desc: '线上推送康复微课与伤口复诊提醒，延伸院外护理温度' }
      ]
    }
  },

  'minimal-white': {
    'unit-area': {
      title: '精简核心体验流程后新用户首周留存率提升至 74%',
      heroMetric: '74%',
      heroLabel: '新用户首周核心留存率',
      activeCount: 74,
      unitNote: '每个图标代表 1% 留存用户',
      topMetrics: [
        { label: '首步完成率', value: '91.4%' },
        { label: '操作步数', value: '-52%' },
        { label: '净推荐值', value: '+64' }
      ],
      series: [
        { label: 'V1.0', value: 48 },
        { label: 'V1.5', value: 55 },
        { label: 'V2.0', value: 61 },
        { label: 'V2.5', value: 66 },
        { label: 'V3.0', value: 71 },
        { label: 'V3.5', value: 74 }
      ]
    },
    'editorial-4col': {
      title: '以高信噪比重构核心产品体验的四条本质设计原则',
      highlightIdx: 0,
      columns: [
        { num: '01', title: '删减而非堆砌', body: '每新增一个按钮都必须证明其不可替代性，坚决砍掉使用率低于百分之一的冗杂入口。', note: '克制方能聚焦主干' },
        { num: '02', title: '默认即是最优', body: '把九成用户的高频选择设为开箱即用默认值，不再强迫新手面对满屏陌生配置项。', note: '消除多余决策摩擦' },
        { num: '03', title: '即时清晰反馈', body: '每次操作在百毫秒内给出可预期状态回应，让用户始终掌控当前进度与撤销路径。', note: '确定感建立产品信任' },
        { num: '04', title: '数据验证审美', body: '一切改版以任务完成耗时、首周留存与工单降幅为硬标尺，拒绝主观审美自嗨。', note: '以真实结果验收设计' }
      ]
    }
  },

  'muji-natural-daily': {
    'editorial-4col': {
      title: '以减法哲学指导生活方式品类企划的四项核心原则',
      highlightIdx: 1,
      columns: [
        { num: '01', title: '严选本色素材', body: '回归原木、棉麻与再生纸浆本真肌理，剔除繁复染色与过度包装带来的资源损耗。', note: '尊重材料原本质地' },
        { num: '02', title: '聚焦常青核心', body: '果断淘汰三成长尾低周转单品，集中研发与供应链资源打磨复购最高的基础款。', note: '少而精胜过全而散' },
        { num: '03', title: '工序化繁为简', body: '审视从织造到储运每一道冗余环节，在不损耐用度的前提下实现结构性合理降本。', note: '省去无感溢价成本' },
        { num: '04', title: '恰如其分尺度', body: '器物尺寸遵循统一模数系统，让收纳盒、餐具与织品在不同居所都能自然融为一体。', note: '融入日常持久陪伴' }
      ]
    },
    'ortho-tree': {
      title: '商品结构优化与供应链本色降本的四大落地抓手',
      rootTitle: '恰如其分企划',
      rootSub: '精简品类提升复购',
      branches: [
        { name: '核心常青款深耕', desc: '占总 SKU 三成的经典基础款贡献 72% 营收，持续微调人体工学细节' },
        { name: '长尾冗余品瘦身', desc: '合并功能重叠单品精简三成规格，显著降低门店陈列与库存压力' },
        { name: '直采大宗原材', desc: '与上游源头织厂签署年度锁价长单，核心棉麻品采购成本降 14%' },
        { name: '模块化陈列规范', desc: '统一货架模数与中性价签视觉，提升坪效与顾客自助选购流畅度' }
      ]
    }
  },

  'stategrid-particle-noimg': {
    'gantt-12': {
      title: '新型电力系统智能调度建设与试运行年度甘特计划',
      tasks: [
        { name: '源网荷储数据接入', start: 1, end: 3, milestone: 2, tag: '全量贯通', tone: 'primary' },
        { name: '省地协同模型构建', start: 2, end: 6, milestone: 5, tag: '拓扑联调', tone: 'accent' },
        { name: '新能源预测校准', start: 4, end: 8, milestone: 7, tag: '精度96%', tone: 'primary' },
        { name: '宽频振荡监测部署', start: 6, end: 9, milestone: 8, tag: '毫秒预警', tone: 'accent' },
        { name: '调度策略联合验证', start: 8, end: 11, milestone: 10, tag: '仿真过关', tone: 'primary' },
        { name: '全网试运行与验收', start: 10, end: 12, milestone: 12, tag: '正式投运', tone: 'accent' }
      ]
    },
    'radial-core': {
      title: '六项核心矢量技术能力支撑新型电力系统秒级协同调度',
      coreTitle: '智能调度',
      coreSub: '源网荷储协同',
      items: [
        { title: '全网态势感知', desc: '广域相量量测覆盖主网节点实现毫秒级可视' },
        { title: '风光负荷预测', desc: '融合数值气象模型将短期功率预测精度提至 96%' },
        { title: '源储协同优化', desc: '联动抽蓄与新型储能平抑新能源出力陡变波动' },
        { title: '宽频振荡防御', desc: '实时辨识次同步振荡模式并自动触发阻尼控制' },
        { title: '断面极限提升', desc: '动态热稳评估释放输电走廊 18% 隐性输送能力' },
        { title: '在线安全校核', desc: '全网潮流预演秒级完成筑牢大电网安全底线' }
      ]
    }
  },

  'tech-apple-clean': {
    'dual-line-vs': {
      title: '全新原生渲染内核在跨端大文档加载速度上全面领先',
      seriesNames: ['冷启动', '渲染帧率'],
      unit: '分值',
      left: {
        name: '全新一代空间引擎',
        metric: '3.4x',
        delta: '大型文档加载提速',
        spark: [62, 74, 83, 90, 95, 99],
        bars: [
          { label: '万字文稿', v1: 92, v2: 99 },
          { label: '矢量画布', v1: 88, v2: 98 },
          { label: '多端同步', v1: 90, v2: 97 },
          { label: '离线导出', v1: 86, v2: 96 }
        ]
      },
      right: {
        name: '上一代通用内核',
        metric: '1.0x',
        delta: '大型文档加载基线',
        spark: [28, 30, 31, 32, 33, 34],
        bars: [
          { label: '万字文稿', v1: 32, v2: 38 },
          { label: '矢量画布', v1: 26, v2: 32 },
          { label: '多端同步', v1: 34, v2: 40 },
          { label: '离线导出', v1: 29, v2: 35 }
        ]
      }
    },
    'radial-core': {
      title: '围绕原生极简空间内核构建六大无缝跨端协同体验',
      coreTitle: '原生引擎',
      coreSub: '轻盈跨端协同',
      items: [
        { title: '丝滑百帧画布', desc: '金属底层加速实现无级缩放零掉帧操控' },
        { title: '无缝接力协同', desc: '桌面与平板即时接续光标状态零感切换' },
        { title: '本地隐私优先', desc: '端侧加密存储与离线编辑保障核心数据安全' },
        { title: '极速矢量排版', desc: '毫秒级响应复杂字体渲染与高精度导出' },
        { title: '极低能耗待机', desc: '按需唤醒计算管线让轻薄本续航延长四成' },
        { title: '克制无扰界面', desc: '隐去冗余浮窗把每一寸屏幕还给创作本身' }
      ]
    }
  },

  'tech-deep-blue-glow': {
    'dual-line-vs': {
      title: '新一代推理引擎千并发吞吐大幅跃升且响应稳定百毫秒内',
      seriesNames: ['首字速度', '并发吞吐'],
      unit: 'k tokens/s',
      left: {
        name: '新一代智能引擎',
        metric: '4.8x',
        delta: '千并发吞吐倍数',
        spark: [22, 34, 46, 61, 78, 94],
        bars: [
          { label: '128并发', v1: 36, v2: 54 },
          { label: '256并发', v1: 48, v2: 72 },
          { label: '512并发', v1: 60, v2: 88 },
          { label: '千并发', v1: 72, v2: 102 }
        ]
      },
      right: {
        name: '传统基线推理集群',
        metric: '1.0x',
        delta: '千并发吞吐基线',
        spark: [14, 16, 18, 19, 20, 21],
        bars: [
          { label: '128并发', v1: 18, v2: 24 },
          { label: '256并发', v1: 20, v2: 26 },
          { label: '512并发', v1: 21, v2: 27 },
          { label: '千并发', v1: 20, v2: 25 }
        ]
      }
    },
    'ortho-tree': {
      title: '四大核心底座能力构筑高可用企业级智能推理防线',
      rootTitle: '全栈智能底座',
      rootSub: '统一调度安全治理',
      branches: [
        { name: '异构算力虚拟化', desc: '支持多品牌加速卡混部与细粒度显存切片，利用率达 82%' },
        { name: '投机推理加速层', desc: '融合前缀缓存与动态批处理，高并发首字延迟低于 98ms' },
        { name: '多模态检索增强', desc: '精准解析复杂表格与工程图纸，企业问答溯源准度 97%' },
        { name: '全链路安全合规', desc: '覆盖敏感脱敏、权限隔离与审计留痕，保障私有化零外泄' }
      ]
    }
  },

  'tech-indigo-nebula': {
    'ortho-tree': {
      title: '算力峰谷智能调度与研发效能精算四大核心优化引擎',
      rootTitle: '算力效能中枢',
      rootSub: '成本透明弹性调度',
      branches: [
        { name: '潮汐弹性混部', desc: '夜间闲置推理节点自动切入训练队列，GPU 有效利用升 34%' },
        { name: '周度支出透视', desc: '按项目与模型粒度自动归因账单，第二周高峰前置复核' },
        { name: '分级路由降本', desc: '按任务难度自动匹配轻量与旗舰模型，单次调用降本 46%' },
        { name: '交付流水线提速', desc: '智能代码审查与并行单测缩短核心研发构建耗时一半' }
      ]
    },
    'sine-timeline': {
      title: '研发效能与云算力精算治理的六步月度闭环优化节奏',
      nodes: [
        { step: '01', title: '全域探针采集', desc: '实时汇总集群显存与作业队列' },
        { step: '02', title: '异常峰谷预警', desc: '识别闲置僵尸实例与突发飙升' },
        { step: '03', title: '成本归因拆账', desc: '按业务域出具周度效能健康分' },
        { step: '04', title: '策略自动缩容', desc: '低谷期自动回收冗余预留算力' },
        { step: '05', title: '模型路由调优', desc: '将高频简单任务平滑迁至轻量版' },
        { step: '06', title: '月度复核结项', desc: '兑现算力降本并反哺研发创新' }
      ]
    }
  },

  'tech-obsidian-gold': {
    'radial-core': {
      title: '全新 3nm 旗舰移动芯片围绕高能效核构建六大架构突破',
      coreTitle: '旗舰架构',
      coreSub: '3nm 能效巅峰',
      items: [
        { title: '全大核微架构', desc: '多核峰值算力跃升 32%，重负载响应瞬时就绪' },
        { title: '端侧推理引擎', desc: '百亿参数端侧大模型每秒输出突破 45 词元' },
        { title: '硬件光追图形', desc: '移动端高帧光线追踪画面功耗直降 35%' },
        { title: '冰川均热散热', desc: '大面积立体导热腔令高帧持续曲线稳如直线' },
        { title: '计算影像管线', desc: '暗光多帧实时融合定格电影级宽容度画质' },
        { title: '独立安全飞地', desc: '硬件级隔离生物识别与端侧隐私数据访问' }
      ]
    },
    'arc-3v3': {
      title: '新一代 3nm 旗舰平台相比上代产品实现三项代际级跨越',
      leftTitle: '上代 4nm 平台基线',
      rightTitle: '全新 3nm 旗舰表现',
      centerLabel: '代际飞跃',
      pairs: [
        { leftHead: '高负载降频明显', leftDesc: '重载游戏二十分钟后机身升温，帧率抖动幅度偏大', rightHead: '稳帧低功耗双赢', rightDesc: '同帧率整机功耗降低 35%，满帧持续稳定如一条直线' },
        { leftHead: '端侧模型受限显存', leftDesc: '大尺寸语音视觉理解需频繁回云，弱网延迟难以避免', rightHead: '全模态本地秒级', rightDesc: '统一共享内存总线提速一倍，离线端侧推理毫秒响应' },
        { leftHead: '夜景抓拍涂抹偏重', leftDesc: '暗光运动场景多帧合成算力吃紧，细节易产生拖影', rightHead: '实时光影无损算', rightDesc: '独立影像协处理器即时降噪，暗夜运动画面依然锐利' }
      ]
    }
  },

  'tech-siemens-precision': {
    'stacked-table': {
      title: '五大精密车间部署数字孪生后停机压减、良率与节能收益（万元）',
      seriesNames: ['停机挽损', '良率增收', '能源节约'],
      rows: [
        { label: '精密冲压线', values: [148, 96, 62] },
        { label: '数控加工线', values: [182, 124, 58] },
        { label: '洁净封装线', values: [134, 156, 74] },
        { label: '激光焊接线', values: [116, 88, 52] },
        { label: '终检包装线', values: [86, 72, 44] }
      ]
    },
    'gantt-12': {
      title: '全厂数字孪生与预测性维护平台十二个月精密部署甘特图',
      tasks: [
        { name: '产线传感网络改造', start: 1, end: 3, milestone: 3, tag: '毫秒采集', tone: 'primary' },
        { name: '工控协议边缘汇聚', start: 2, end: 5, milestone: 4, tag: 'OT打通', tone: 'accent' },
        { name: '全厂三维机理建模', start: 4, end: 8, milestone: 7, tag: '1:1映射', tone: 'primary' },
        { name: '轴承振动预测算法', start: 6, end: 9, milestone: 8, tag: '预警达标', tone: 'accent' },
        { name: '虚拟仿真一键换型', start: 8, end: 11, milestone: 10, tag: '换型降六成', tone: 'primary' },
        { name: '全厂闭环自控验收', start: 10, end: 12, milestone: 12, tag: '灯塔投运', tone: 'accent' }
      ]
    }
  }
};

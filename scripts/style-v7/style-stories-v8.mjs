/**
 * Bespoke, end-to-end story-consistent Chinese datasets for all 16 brand-new v8.0 styles (Styles 41–56).
 * Every slide4 & slide5 matches its style's exact coverTitle/tocItems, keeps titles <=23 chars,
 * uses crisp balanced phrasing (zero widows, zero ellipsis truncation).
 */
export const STYLE_STORIES_V8 = {
  'resume-wireframe-mono': {
    'progress-ranking': {
      title: '八年产品实战沉淀五项高分岗位核心胜任力',
      heroMetric: '94分',
      heroLabel: '综合胜任力评估',
      heroSub: '连续三年绩效 A+\n主导三款千万级产品',
      bars: [
        { label: 'B端架构与平台规划', value: 96, display: '96%' },
        { label: 'AI 工作流产品落地', value: 94, display: '94%' },
        { label: '商业增长与数据分析', value: 91, display: '91%' },
        { label: '跨团队敏捷交付管理', value: 89, display: '89%' },
        { label: '大客户方案与生态协同', value: 86, display: '86%' }
      ]
    },
    'cycle-5node': {
      title: '从一线需求洞察到商业增收的五步产品闭环方法论',
      coreTitle: '产品闭环',
      coreSub: '持续价值迭代',
      nodes: [
        { step: '01', title: '深度田野访谈', desc: '贴近一线业务锁定真实高频痛点' },
        { step: '02', title: '假设建模验证', desc: '最小原型两周内完成核心价值校验' },
        { step: '03', title: '精益敏捷交付', desc: '严控里程碑与质量门禁按期上线' },
        { step: '04', title: '数据漏斗调优', desc: '追踪留存与转化持续削减体验摩擦' },
        { step: '05', title: '商业规模复利', desc: '沉淀标准付费模块拉升客户净留存' }
      ]
    }
  },

  'bp-venture-obsidian': {
    'stepped-staircase': {
      title: '空间仿真引擎五年商业化营收呈阶梯式爆发增长',
      steps: [
        { num: '01', metric: '0.18亿', title: '种子验证期', desc: '首代内核交付十家\n头部制造种子客户' },
        { num: '02', metric: '0.65亿', title: '标准产品化', desc: '推出云端协同套件\n毛利率突破七成' },
        { num: '03', metric: '1.82亿', title: '行业规模化', desc: '汽车与具身智能\n双赛道批量复购' },
        { num: '04', metric: '4.10亿', title: '生态平台期', desc: '开放插件市场汇聚\n三百家工业开发者' },
        { num: '05', metric: '8.50亿', title: '全球化领跑', desc: '亚太与欧洲出海\n占比跃升至三成五' }
      ]
    },
    'conversion-funnel': {
      title: '标杆大客户高转化销售漏斗印证强劲产品市场匹配',
      unit: '家企业',
      stages: [
        { name: '精准触达线索', count: '640', rate: '线索 100%', note: '聚焦年产值十亿以上高端制造与车企' },
        { name: '有效方案演示', count: '320', rate: '推进率 50%', note: '技术决策人直联实机演示核心仿真提速' },
        { name: '深度概念验证', count: '144', rate: '进入率 45%', note: '接入客户真实产线图纸两周跑出量化结果' },
        { name: '商务招采评审', count: '86', rate: '入围率 60%', note: '综合算力降本六成赢得技术评分第一' },
        { name: '年度订阅签约', count: '52', rate: '赢单率 60%', note: '首年客单价达 168 万且次年续约率 96%' }
      ]
    }
  },

  'bp-warm-espresso': {
    'stepped-staircase': {
      title: '轻奢香氛单店盈利模型历经五阶打磨跑通高效复制',
      steps: [
        { num: '01', metric: '18天', title: '极速选址评估', desc: '锁定高线核心商圈首层黄金展示面' },
        { num: '02', metric: '42天', title: '模块空间落成', desc: '装配式香氛展柜大幅压缩单店装潢成本' },
        { num: '03', metric: '68%', title: '高毛利品结构', desc: '居家扩香与高定礼盒拉升综合毛利水平' },
        { num: '04', metric: '8.5月', title: '单店快速回本', desc: '标杆直营店月均坪效稳居同层前三名' },
        { num: '05', metric: '120店', title: '百城合伙复制', desc: '供应链与培训全托管保障品质高度一致' }
      ]
    },
    'donut-gauge-2x2': {
      title: '四大核心单店与品牌资产健康指标全面跑赢行业标杆',
      items: [
        { percent: 74, label: '综合毛利', title: '自研香精与直供包装', desc: '源头直采法国天然香料，综合毛利率稳定在七成以上' },
        { percent: 86, label: '会员复购', title: '环保替换装高粘性', desc: '核心居家香氛老客年度复购率高达 86%，稳固现金流' },
        { percent: 92, label: '单店盈利', title: '直营标杆高胜率', desc: '已开业直营门店九成以上在三个月内实现单月现金流转正' },
        { percent: 68, label: '礼赠占比', title: '强社交属性高溢价', desc: '精致礼盒定制与手写卡片服务带动高客单节庆礼赠需求' }
      ]
    }
  },

  'hr-talent-coral': {
    'conversion-funnel': {
      title: '核心研发与业务岗季度招聘全链路转化漏斗全景',
      unit: '人',
      stages: [
        { name: '简历初筛邀约', count: '480', rate: '初筛 100%', note: '精准内推与猎头定向寻访贡献七成优质源' },
        { name: '业务初试评估', count: '216', rate: '初试率 45%', note: '标准化能力题库确保各团队筛选口径一致' },
        { name: '专业复试深挖', count: '108', rate: '复试率 50%', note: '引入真实业务案例演练精准检验实战深度' },
        { name: '高管终试定级', count: '58', rate: '终试率 54%', note: '文化价值观匹配度与长期潜力双维度校准' },
        { name: '成功发薪入职', count: '38', rate: '录用率 66%', note: '入职前导师破冰辅导将毁约率压降至 4%' }
      ]
    },
    'progress-ranking': {
      title: '组织效能、骨干保留与梯队培养五项指标全面向好',
      heroMetric: '93.8%',
      heroLabel: '核心骨干保留率',
      heroSub: '较上年提升 5.4 个百分点\n整体人效增长 24%',
      bars: [
        { label: '核心高潜人才保留率', value: 94, display: '93.8%' },
        { label: '关键岗位内部晋升比', value: 78, display: '78.0%' },
        { label: '新员工 90 天融入达标', value: 91, display: '91.2%' },
        { label: '年度敬业度匿名评分', value: 87, display: '87.5%' },
        { label: '关键岗位按期到岗率', value: 89, display: '89.4%' }
      ]
    }
  },

  'esg-botanical-green': {
    'progress-ranking': {
      title: '五大年度环境减碳与绿色供应链目标达成率全面领先',
      heroMetric: '-42%',
      heroLabel: '单位营收碳强度降幅',
      heroSub: '提前两年达成阶段性净零里程碑',
      bars: [
        { label: '自有基地绿电使用占比', value: 86, display: '86%' },
        { label: '可回收环保包装替代率', value: 92, display: '92%' },
        { label: '核心供应商碳披露覆盖', value: 79, display: '79%' },
        { label: '工业中水循环回用比例', value: 84, display: '84%' },
        { label: '零废弃填埋工厂认证率', value: 75, display: '75%' }
      ]
    },
    'pyramid-4tier': {
      title: '四层立体 ESG 治理金字塔确保可持续发展落地生根',
      tiers: [
        { rank: '顶层决策', title: '董事会 ESG 委员会', metric: '战略统筹', desc: '直接审批年度碳中和目标\n并将减碳纳入高管长期考核' },
        { rank: '专业监督', title: '第三方鉴证与审计', metric: '独立核查', desc: '引入国际权威机构开展范围\n一二三排放核算与公开鉴证' },
        { rank: '业务执行', title: '绿色研发与供应链', metric: '源头降碳', desc: '产品全生命周期推行生态设计\n并建立供应商绿色准入机制' },
        { rank: '文化底座', title: '全员低碳公益共创', metric: '人人参与', desc: '开展绿色办公积分与志愿行动\n持续沉淀组织低碳公益文化' }
      ]
    }
  },

  'legal-bronze-charcoal': {
    'pyramid-4tier': {
      title: '四层穿透式企业合规内控金字塔牢牢守住监管红线',
      tiers: [
        { rank: '第一层', title: '刑事与监管绝对红线', metric: '零容忍', desc: '严守反商业贿赂、数据出境审批与反垄断法定底线禁区' },
        { rank: '第二层', title: '合同与知识产权防线', metric: '全审查', desc: '建立重大交易分级法务会签与核心专利全球预警排查机制' },
        { rank: '第三层', title: '业务流程嵌入式内控', metric: '自动化', desc: '将权限审批、留痕审计与隐私脱敏规则直接写进业务系统' },
        { rank: '第四层', title: '全员合规文化与演练', metric: '常态化', desc: '按岗位开展年度案例警示实训与突发监管问询应急演练' }
      ]
    },
    'donut-gauge-2x2': {
      title: '四大重点合规法域专项内审达标率显著跃升至行业前列',
      items: [
        { percent: 98, label: '数据合规', title: '个人信息与跨境审计', desc: '完成核心数据库分级分类与标准合同备案，整改闭环率达 98%' },
        { percent: 95, label: '合同履约', title: '全周期智能风控审查', desc: '重大商务合同法务前置介入，异常违约风险同比压降七成' },
        { percent: 91, label: '知产保护', title: '核心算法与商标布局', desc: '新增发明专利与软件著作权 146 项，海外预警覆盖率 91%' },
        { percent: 96, label: '反舞弊审计', title: '采购与渠道独立内审', desc: '推行数字化关联交易扫描，高风险供应环节实现全量穿透' }
      ]
    }
  },

  'edu-chalkboard-classic': {
    'cycle-5node': {
      title: '现代田野考古从文献踏查到科技保护的五步科学闭环',
      coreTitle: '田野考古',
      coreSub: '实证研究闭环',
      nodes: [
        { step: '01', title: '文献与遥感踏查', desc: '结合古籍与卫星遥感\n精准锁定遗址范围' },
        { step: '02', title: '探方地层发掘', desc: '严格按文化层位由晚及早\n逐层精细揭露' },
        { step: '03', title: '三维测绘记录', desc: '保留遗迹坐标、剖面\n与完整出土语境' },
        { step: '04', title: '科技测年分析', desc: '运用碳十四与同位素\n还原古人年代食谱' },
        { step: '05', title: '修复展陈活化', desc: '科学保护珍贵器物\n向公众讲述鲜活历史' }
      ]
    },
    'stepped-staircase': {
      title: '五阶丝路文物实证链条清晰勾勒千年文明互鉴脉络',
      steps: [
        { num: '01', metric: '汉代', title: '凿空西域初通', desc: '悬泉置简牍见证驿站制度与早期使节往来' },
        { num: '02', metric: '魏晋', title: '犍陀罗风东渐', desc: '造像衣纹与乐器融合中亚与中原审美基因' },
        { num: '03', metric: '盛唐', title: '胡风胡乐鼎盛', desc: '唐三彩与织锦纹样呈现开放包容大气象' },
        { num: '04', metric: '宋元', title: '海上瓷路兴起', desc: '沉船青瓷与泉州碑刻实证远洋商贸繁荣' },
        { num: '05', metric: '当代', title: '数字科技守护', desc: '多光谱扫描令千年遗珍跨越时空永续传承' }
      ]
    }
  },

  'creative-memphis-pop': {
    'cycle-5node': {
      title: 'Z 世代潮玩联名从悬念预热到二创裂变的五步传播闭环',
      coreTitle: '破圈飞轮',
      coreSub: '年轻社群共创',
      nodes: [
        { step: '01', title: '悬念彩蛋造势', desc: '释放剪影符号激发核心粉丝自发猜想讨论' },
        { step: '02', title: '联名礼盒发售', desc: '高辨识度盲盒机制拉满首发开箱稀缺感' },
        { step: '03', title: '快闪打卡体验', desc: '城市地标波普装置吸引青年潮人排队晒图' },
        { step: '04', title: '达人二创挑战', desc: '开放贴纸与表情包模板引爆全网 UGC 热潮' },
        { step: '05', title: '社群长效沉淀', desc: '专属数字勋章留存高粘性核心品牌拥护者' }
      ]
    },
    'donut-gauge-2x2': {
      title: '四大年轻化联名破圈核心战绩指标全线刷新历史新高',
      items: [
        { percent: 84, label: '年轻新客', title: '95后与00后人群占比', desc: '高颜值几何联名成功击穿泛二次元与潮流生活方式圈层' },
        { percent: 76, label: '自然曝光', title: '非付费自发传播占比', desc: '高出片率包装与话题挑战带动 76% 声量来自用户主动分享' },
        { percent: 94, label: '首发售罄', title: '限定礼盒首周售罄率', desc: '限量联名系列上线首日即售出九成，多城快闪加单补货' },
        { percent: 68, label: '社群留存', title: '活动后 60 天活跃比', desc: '通过会员共创投票与新品内测维持社群高频互动粘性' }
      ]
    }
  },

  'creative-brutalist-yellow': {
    'stepped-staircase': {
      title: '增长团队全年五次关键战役实现月活规模狂飙跃迁',
      steps: [
        { num: '01', metric: '120万', title: '首季体验重构', desc: '砍掉冗杂注册步骤首日激活率暴涨四成' },
        { num: '02', metric: '215万', title: '裂变玩法引爆', desc: '上线组队打卡机制零预算拉新破八十万' },
        { num: '03', metric: '340万', title: '暑期大促破圈', desc: '跨界联名叠加短视频投放登顶品类榜首' },
        { num: '04', metric: '485万', title: 'AI 爆款上线', desc: '推出一键智能创作引爆全网自然口碑刷屏' },
        { num: '05', metric: '650万', title: '年度完美收官', desc: '付费转化与次月留存同步创下历史峰值' }
      ]
    },
    'progress-ranking': {
      title: '五大王牌年度攻坚项目目标达成率全员突破红线',
      heroMetric: '128%',
      heroLabel: '全年总业绩达成率',
      heroSub: '连续四个季度超额完成增长对赌目标',
      bars: [
        { label: 'AI 创作核心功能渗透', value: 96, display: '96%' },
        { label: '自然口碑拉新贡献比', value: 84, display: '84%' },
        { label: '年度付费会员续费率', value: 89, display: '89%' },
        { label: '核心版本按期上线率', value: 95, display: '95%' },
        { label: '用户净推荐值高分比', value: 91, display: '91%' }
      ]
    }
  },

  'creative-acid-cyber': {
    'donut-gauge-2x2': {
      title: '四大电竞生态与社区运营健康指标全面领跑行业',
      items: [
        { percent: 88, label: '赛事完播', title: '总决赛全程观看留存', desc: '多视角实时战术数据叠加令直播平均停留时长延至 62 分钟' },
        { percent: 79, label: '核心活跃', title: '周度开黑玩家活跃比', desc: '战队任务系统与段位赛季激励推动社区日均互动创新高' },
        { percent: 93, label: '联名好评', title: '定制外设玩家满意度', desc: '联名机械键盘与超轻鼠标首发三分钟售罄，口碑好评 93%' },
        { percent: 72, label: '移动双端', title: '跨端战绩助手渗透率', desc: '打通桌面端与移动社区一键查战绩、组队友与领限定福利' }
      ]
    },
    'conversion-funnel': {
      title: '全域观赛流量向高价值会员转化的五级电竞漏斗复盘',
      unit: '万人',
      stages: [
        { name: '全域赛事观赛', count: '1200', rate: '触达 100%', note: '多平台同步直播覆盖千万级硬核游戏人群' },
        { name: '互动竞猜参与', count: '540', rate: '互动率 45%', note: '弹幕掉宝与胜负预测激活高频实时参与感' },
        { name: '下载登录社区', count: '248', rate: '导流率 46%', note: '赛事限定挂件与战绩工具驱动观众一键入驻' },
        { name: '战队活跃留存', count: '142', rate: '留存率 57%', note: '同城水友赛与语音开黑显著延长玩家生命周期' },
        { name: '季卡周边付费', count: '68', rate: '付费率 48%', note: '高颜值战队皮肤与限定外设贡献核心商业化' }
      ]
    }
  },

  'editorial-tangerine-mag': {
    'conversion-funnel': {
      title: '品牌视觉识别全面重塑后心智认知到转化五步漏斗',
      unit: '千人',
      stages: [
        { name: '旗舰视觉触达', count: '960', rate: '曝光 100%', note: '高辨识度极简锐橙符号在三秒内捕获视线' },
        { name: '品牌主动搜索', count: '432', rate: '心智率 45%', note: '改版后社媒与搜索端品牌词热度同比翻倍' },
        { name: '官网画册深读', count: '238', rate: '停留率 55%', note: '大留白高质感作品展廊显著拉长页面浏览' },
        { name: '线下体验预约', count: '124', rate: '意向率 52%', note: '空间展厅与线上传播保持 100% 美学统一' },
        { name: '高客单成交', count: '78', rate: '成交率 63%', note: '设计溢价令客单价提升 34% 且退货率减半' }
      ]
    },
    'pyramid-4tier': {
      title: '四层品牌美学资产金字塔构建难以复制的长期护城河',
      tiers: [
        { rank: '精神内核', title: '品牌哲学与审美主张', metric: '核心原点', desc: '以清晰克制的价值宣言统一设计团队与外部受众的审美共识' },
        { rank: '超级符号', title: '标志配色与几何图形', metric: '三秒识别', desc: '锁死黑白灰底与单点锐橙比例，脱离文字依然具备高辨识度' },
        { rank: '系统规范', title: '字体网格与版式矩阵', metric: '全媒复用', desc: '建立覆盖演示、网页、印刷与包装的标准化组件设计手册' },
        { rank: '终端触点', title: '空间物料与数字体验', metric: '处处一致', desc: '从一张名片到旗舰展厅严守工艺细节，持续放大品牌高级感' }
      ]
    }
  },

  'retro-newspaper-navy': {
    'pyramid-4tier': {
      title: '四层古籍整理、校注与数字化出版工程架构体系',
      tiers: [
        { rank: '珍本善本', title: '馆藏孤本高精度影印', metric: '原真抢救', desc: '采用无损多光谱扫描留存书院历代珍稀刻本与名家批校原貌' },
        { rank: '学术校注', title: '专家点校与版本汇编', metric: '严谨考据', desc: '集结海内外学者完成核心典籍标点、校勘记与详尽文献索引' },
        { rank: '数字检索', title: '全文知识图谱数据库', metric: '开放共享', desc: '打通人名、地名与纪年关联检索，大幅提升青年学者查考效率' },
        { rank: '大众读本', title: '雅致注译与导读丛书', metric: '走入日常', desc: '以通俗优美导读配复古装帧，让经典典籍重回当代市民书案' }
      ]
    },
    'stepped-staircase': {
      title: '近五年城市公共人文讲坛与青年读者规模五阶跃升',
      steps: [
        { num: '01', metric: '3.2万', title: '2022 恢复重启', desc: '重启周末书院讲坛建立首批核心书友社群' },
        { num: '02', metric: '6.8万', title: '2023 专题深化', desc: '推出江南文献与建筑史系列精品专题课程' },
        { num: '03', metric: '12.4万', title: '2024 线上联动', desc: '同步开设高清直播与回放触达全国高校学子' },
        { num: '04', metric: '21.6万', title: '2025 空间拓展', desc: '联动六座城市书房打造常态化人文共读角' },
        { num: '05', metric: '34.0万', title: '2026 破圈成势', desc: '年度出版年鉴特刊成为城市最具口碑文化名片' }
      ]
    }
  },

  'culture-solar-autumn': {
    'cycle-5node': {
      title: '秋分时节从颗粒归仓到酿酒祭月的五步传统农事循环',
      coreTitle: '秋分时令',
      coreSub: '昼夜均分之道',
      nodes: [
        { step: '01', title: '抢晴秋收归仓', desc: '稻谷与秋玉米成熟收割，晒秋场院一片金黄' },
        { step: '02', title: '整地耕种冬麦', desc: '白露早寒露迟，秋分正是抢墒播种黄金窗' },
        { step: '03', title: '采桂酿制秋露', desc: '金桂飘香采摘入酒入茶，封存一季温润清香' },
        { step: '04', title: '备蟹品茶赏月', desc: '顺应秋燥多食梨藕菊茶，雅聚品茗赏中秋月' },
        { step: '05', title: '立蛋祈愿丰年', desc: '保留秋分竖蛋民俗体验，传递顺天惜物之心' }
      ]
    },
    'pyramid-4tier': {
      title: '四层东方节令风物体验与当代生活美学价值金字塔',
      tiers: [
        { rank: '文化哲思', title: '阴阳平衡与顺时而居', metric: '东方智慧', desc: '以秋分平分秋色的自然律动启发当代都市人找回身心节律' },
        { rank: '物候科普', title: '雷始收声与蛰虫坯户', metric: '三候观察', desc: '用诗意图文记录自然迁徙与气候转凉，丰富亲子自然教育' },
        { rank: '风物食养', title: '应季茶饮与节令食材', metric: '润燥养阴', desc: '开发桂花乌龙、秋梨膏与五谷礼盒，把节气智慧融入三餐' },
        { rank: '空间雅集', title: '秋分茶会与市集共创', metric: '沉浸体验', desc: '串联手作陶艺、草木染与节气音乐会放大城市文旅吸引力' }
      ]
    }
  },

  'auto-ev-cyan': {
    'donut-gauge-2x2': {
      title: '四大端到端智驾与 800V 三电实测达成率全线领先',
      items: [
        { percent: 96, label: '城市NOA', title: '复杂路口无接管通过率', desc: '端到端大模型应对无保护左转与施工绕行更接近老司机直觉' },
        { percent: 91, label: '续航达成', title: '高速 120km/h 实测比', desc: '碳化硅电驱配 0.205 超低风阻系数，冬季高速续航同样扎实' },
        { percent: 99, label: '热失控防护', title: '电池针刺挤压安全率', desc: '五层航空级隔热防护与底部装甲确保极端工况零明火扩散' },
        { percent: 87, label: '语音响应', title: '全舱离线免唤醒覆盖', desc: '端侧车载模型毫秒级执行连续多意图控车，弱网地库同样流畅' }
      ]
    },
    'progress-ranking': {
      title: '新一代 800V 纯电平台五项核心能效与补能指标拔得头筹',
      heroMetric: '12分钟',
      heroLabel: '10%–80% 超充补能耗时',
      heroSub: '充电一刻钟续航增加 520 公里',
      bars: [
        { label: '碳化硅电驱系统综合效率', value: 94, display: '94.2%' },
        { label: '整车高强钢与铝合金占比', value: 91, display: '91.0%' },
        { label: '制动能量回收最大转化率', value: 86, display: '86.5%' },
        { label: '全国高速服务区超充覆盖', value: 88, display: '88.0%' },
        { label: '百城无图智驾城区开通率', value: 95, display: '95.0%' }
      ]
    }
  },

  'arch-sandstone-portfolio': {
    'stepped-staircase': {
      title: '从场地概念推演到毫米级竣工落地的五阶段建筑精工管控',
      steps: [
        { num: '01', metric: '30天', title: '场地气候模拟', desc: '测算全年太阳高度角与主导风向定型退台' },
        { num: '02', metric: '60天', title: '空间模型推演', desc: '制作 1:50 实体光影模型校验中庭采光均匀度' },
        { num: '03', metric: '90天', title: 'BIM 全专业协同', desc: '结构机电幕墙全维度零碰撞深化节点详图' },
        { num: '04', metric: '1:1样', title: '砂岩立面封样', desc: '现场浇筑实体视觉样板段锁定接缝与肌理' },
        { num: '05', metric: '±2mm', title: '毫米级精工竣工', desc: '全过程驻场监造实现图纸到实景高度还原' }
      ]
    },
    'editorial-4col': {
      title: '贯通城市美术馆建筑与室内营造的四项空间设计原则',
      highlightIdx: 0,
      columns: [
        { num: '01', title: '自然光即材质', body: '借由锯齿形北向天窗引入柔和漫射天光，让日光随四季时辰在砂岩墙面自由游走。', note: '以光影定义空间情绪' },
        { num: '02', title: '在地本真建造', body: '严选本地开采哑光砂岩与清水混凝土，不施多余饰面涂料，令建筑随岁月自然包浆。', note: '诚实呈现结构与材料' },
        { num: '03', title: '退台归还城市', body: '底层架空与阶梯广场向市民无界开放，把美术馆从封闭殿堂转化为城市公共客厅。', note: '激发街区日常公共性' },
        { num: '04', title: '被动零碳呼吸', body: '利用高热惰性墙体与中庭烟囱效应自然通风，使全年空调采暖能耗降低四成以上。', note: '美学与可持续共生' }
      ]
    }
  },

  'lifestyle-cafe-latte': {
    'conversion-funnel': {
      title: '社区精品咖啡门店从路过尝鲜到高粘性会员五级转化漏斗',
      unit: '人次/月',
      stages: [
        { name: '街区门头自然客流', count: '18500', rate: '客流 100%', note: '暖木开放吧台与现磨香气自然吸引白领驻足' },
        { name: '首次进店点单尝鲜', count: '6840', rate: '进店率 37%', note: '招牌澳白与季节限定特调降低尝鲜决策门槛' },
        { name: '扫码注册社群会员', count: '3960', rate: '入会率 58%', note: '首单赠手冲风味体验券驱动高意愿留资入会' },
        { name: '30天内二次复购', count: '2450', rate: '复购率 62%', note: '稳定庄园豆出品与晨间小程序预点提速体验' },
        { name: '高频周卡忠实客', count: '1180', rate: '忠实率 48%', note: '月均消费 5.4 次并带动挂耳礼盒与烘焙连带' }
      ]
    },
    'cycle-5node': {
      title: '精品咖啡品牌以一杯好咖啡串联五步社区复购体验闭环',
      coreTitle: '醇香复购',
      coreSub: '社区第三空间',
      nodes: [
        { step: '01', title: '庄园生豆直采', desc: '锁定高海拔产区微批次从源头把控风味纯净' },
        { step: '02', title: '小批新鲜烘焙', desc: '自有烘焙厂每周现烘精准保留花果焦糖尾韵' },
        { step: '03', title: '吧台温度互动', desc: '咖啡师递杯交流拉近邻里信任与松弛归属感' },
        { step: '04', title: '烘焙餐食搭配', desc: '现烤可颂与轻食组合有效拉升早午市客单价' },
        { step: '05', title: '季节风味上新', desc: '每月限量手冲豆单与杯测沙龙激发持续回访' }
      ]
    }
  }
}

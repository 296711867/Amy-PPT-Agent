/**
 * Bespoke, end-to-end story-consistent Chinese sample datasets for Styles 01–20.
 * Every slide4 & slide5 matches its style's exact coverTitle/tocItems, keeps titles <=23 chars,
 * uses unified comparison metrics/units on dual-line-vs, short unitNote (<=13 chars), and zero widows.
 */
export const STYLE_STORIES_A = {
  'academic-blue-white': {
    'ortho-tree': {
      title: '多尺度跨模态工业缺陷检测架构四大核心模块',
      rootTitle: '缺陷检测架构',
      rootSub: '多模态对齐闭环',
      branches: [
        { name: '红外可见光对齐', desc: '自适应跨尺度注意力融合双源特征，缓解复杂反光干扰' },
        { name: '细粒度缺陷放大', desc: '引入高分辨率局部特征金字塔，精准捕获亚毫米级划痕' },
        { name: '抗噪鲁棒损失', desc: '构建动态置信度加权目标函数，稳定抑制样本标注偏差' },
        { name: '边缘实时推理', desc: '结合结构化剪枝与量化加速，产线端单帧耗时低于 12ms' }
      ]
    },
    'arc-3v3': {
      title: '本文多模态检测方法与主流基线的三项核心突破对照',
      leftTitle: '既有视觉基线局限',
      rightTitle: '本文方法核心突破',
      centerLabel: '学术对照',
      pairs: [
        { leftHead: '单一光学模态受限', leftDesc: '强反光与低照度环境下漏检率偏高，稳定性不足', rightHead: '多模态容错对齐', rightDesc: '单传感器缺失时仍可特征补全，鲁棒性提升 18%' },
        { leftHead: '微小瑕疵召回偏低', leftDesc: '常规下采样丢失细微纹理，难以识别微米级裂纹', rightHead: '细粒度特征聚焦', rightDesc: '局部高维语义引导定位，长尾难例召回率达 95%' },
        { leftHead: '新产线迁移成本高', leftDesc: '切换工件需重采上万样本，模型微调周期漫长', rightHead: '少样本域自适应', rightDesc: '仅需百例标注即可完成新域适配，精度保持 92%' }
      ]
    }
  },

  'academic-sage-paper': {
    'stacked-table': {
      title: '长三角五大城市群韧性治理三维综合得分拆解',
      seriesNames: ['设施韧性', '服务韧性', '生态韧性'],
      rows: [
        { label: '上海都市圈', values: [34, 31, 24] },
        { label: '苏锡常片区', values: [31, 28, 25] },
        { label: '杭州湾片区', values: [30, 29, 27] },
        { label: '南京都市圈', values: [28, 26, 23] },
        { label: '合肥都市圈', values: [26, 23, 22] }
      ]
    },
    'time-spine': {
      title: '城市韧性研究从单体评估迈向空间协同的五个阶段',
      milestones: [
        { time: '2019', title: '单一工程防灾评估', desc: '聚焦市政管网与交通设施承压能力，缺乏跨域视角' },
        { time: '2021', title: '社会经济韧性纳入', desc: '引入就业恢复力与供应链弹性指标，完善综合测度' },
        { time: '2023', title: '面板空间计量建模', desc: '基于 26 市长期面板数据量化相邻城市正向溢出效应' },
        { time: '2024', title: '生态与治理双耦合', desc: '验证绿色基础设施与财政协同对突发冲击的缓冲作用' },
        { time: '2026', title: '跨域协同治理落地', desc: '形成都市圈防灾联动与资源互济的可推广政策框架' }
      ]
    }
  },

  'aesop-editorial-craft': {
    'editorial-4col': {
      title: '重塑当代都市悦己消费心智的四项长期审美洞察',
      highlightIdx: 0,
      columns: [
        { num: '01', title: '成分与工艺透明', body: '高线消费者不再盲从宏大叙事，转而审视配方来源、材质肌理与真实使用体感。', note: '以真诚替代营销话术' },
        { num: '02', title: '日常仪式感回归', body: '消费焦点从社交炫耀回到独处时光，气味、触感与光线成为情绪疗愈的核心载体。', note: '服务真实生活切片' },
        { num: '03', title: '空间即品牌媒介', body: '线下门店不再是货架堆砌，而是借由建筑材质与留白节奏传递克制的品牌人格。', note: '打造可驻留人文场域' },
        { num: '04', title: '克制方得长红', body: '拒绝高频促销消耗品牌势能，依靠稳定复购与口口相传沉淀跨越周期的品牌资产。', note: '长期主义穿越波动' }
      ]
    },
    'sine-timeline': {
      title: '都市高线用户从品牌初遇到情感共鸣的六步体验旅程',
      nodes: [
        { step: '01', title: '空间偶遇', desc: '被克制的街角橱窗光影吸引' },
        { step: '02', title: '静心试用', desc: '无压迫感试香与材质触碰' },
        { step: '03', title: '深度对话', desc: '顾问分享原料故事与用法' },
        { step: '04', title: '带入日常', desc: '器物融入居家晨昏仪式' },
        { step: '05', title: '自然复购', desc: '空瓶替换装强化长期信赖' },
        { step: '06', title: '口碑分享', desc: '成为赠送挚友的体面礼选' }
      ]
    }
  },

  'business-blue-glass': {
    'dual-line-vs': {
      title: '企业旗舰版净留存与季度订阅增速显著跑赢行业均值',
      seriesNames: ['上年季度', '本年季度'],
      unit: '百万元',
      left: {
        name: '云端协同旗舰版',
        metric: '128%',
        delta: '金额净留存率 NDR',
        spark: [108, 112, 116, 121, 125, 128],
        bars: [
          { label: '一季', v1: 42, v2: 64 },
          { label: '二季', v1: 48, v2: 74 },
          { label: '三季', v1: 55, v2: 86 },
          { label: '四季', v1: 63, v2: 98 }
        ]
      },
      right: {
        name: '同类 SaaS 均值',
        metric: '104%',
        delta: '金额净留存率 NDR',
        spark: [99, 100, 101, 102, 103, 104],
        bars: [
          { label: '一季', v1: 32, v2: 36 },
          { label: '二季', v1: 35, v2: 40 },
          { label: '三季', v1: 38, v2: 43 },
          { label: '四季', v1: 41, v2: 47 }
        ]
      }
    },
    'gantt-12': {
      title: '云端协同平台年度产品矩阵整合与发布甘特图',
      tasks: [
        { name: '统一账号权限底座', start: 1, end: 3, milestone: 3, tag: '全量切换', tone: 'primary' },
        { name: '多维表格协同升级', start: 2, end: 6, milestone: 5, tag: '公测上线', tone: 'accent' },
        { name: '知识库智能检索', start: 4, end: 8, milestone: 7, tag: '精度达标', tone: 'primary' },
        { name: '企业开放接口生态', start: 6, end: 9, milestone: 8, tag: '百款接入', tone: 'accent' },
        { name: '大客户私有化套件', start: 8, end: 11, milestone: 10, tag: '标杆验收', tone: 'primary' },
        { name: '年度旗舰版发布', start: 10, end: 12, milestone: 12, tag: '正式商用', tone: 'accent' }
      ]
    }
  },

  'business-blue-gradient': {
    'dual-line-vs': {
      title: '标杆大区业绩增速领跑大盘，渠道数字化效能凸显',
      seriesNames: ['上年业绩', '本年业绩'],
      unit: '百万元',
      left: {
        name: '华东标杆大区',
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
        name: '全国大区均值',
        metric: '+16.4%',
        delta: '全年营收同比增速',
        spark: [20, 24, 27, 30, 34, 39],
        bars: [
          { label: '一季', v1: 31, v2: 36 },
          { label: '二季', v1: 34, v2: 40 },
          { label: '三季', v1: 37, v2: 44 },
          { label: '四季', v1: 41, v2: 49 }
        ]
      }
    },
    'time-spine': {
      title: '重点城市渠道拓展从单点试点到全国复制的五大节点',
      milestones: [
        { time: '2025 Q1', title: '华东样板区成型', desc: '沉淀标准拓城作战包，单城盈亏平衡周期缩至四个月' },
        { time: '2025 Q2', title: '渠道数字中台上线', desc: '打通商机报备与返利实时核算，伙伴活跃度提升四成' },
        { time: '2025 Q3', title: '华南华北双线突破', desc: '新签约核心地市代理 36 家，重点城市覆盖率升至八成' },
        { time: '2025 Q4', title: '大区铁三角协同', desc: '总部方案专家下沉驻点，千万级标杆订单中标率翻倍' },
        { time: '2026 Q1', title: '西南增量市场启动', desc: '复制成熟打法进驻成渝经济圈，开启新一轮增长曲线' }
      ]
    }
  },

  'business-burgundy-gold': {
    'time-spine': {
      title: '高端品牌价值重塑与高净值客群深耕的五年演进',
      milestones: [
        { time: '2022', title: '确立高端定位', desc: '果断剥离低毛利走量线，聚焦核心高净值人群需求' },
        { time: '2023', title: '旗舰体验焕新', desc: '在一线城市核心商圈落地六座定制化私享美学空间' },
        { time: '2024', title: '会员体系升级', desc: '建立黑卡私享顾问机制，年度核心会员留存突破九成' },
        { time: '2025', title: '产品溢价兑现', desc: '典藏系列客单价提升 34%，毛利率创下集团历史新高' },
        { time: '2026', title: '跨周期护城河', desc: '品牌心智与直营利润双稳固，步入高质量复利阶段' }
      ]
    },
    'editorial-4col': {
      title: '支撑集团品牌溢价穿透宏观周期的四项核心战略支柱',
      highlightIdx: 1,
      columns: [
        { num: '01', title: '稀缺产品力', body: '严守原料溯源与限量工艺标准，以无可替代的品质体验筑牢品牌定价权基石。', note: '品质即最高定价权' },
        { num: '02', title: '私享服务链', body: '围绕高净值客群打造专属一对一顾问与定制售后，把单次交易转为长期信赖。', note: '复购高于盲目拉新' },
        { num: '03', title: '直营渠道控盘', body: '严控价盘与终端形象一致性，坚决杜绝透支品牌资产的常态化打折促销行为。', note: '守护渠道价格尊严' },
        { num: '04', title: '文化内容沉淀', body: '通过跨界艺术展与年度藏家沙龙持续输出审美主张，强化高辨识度品牌符号。', note: '时间沉淀品牌护城河' }
      ]
    }
  },

  'business-navy-gold': {
    'dual-line-vs': {
      title: '数字化经营试点单元人均产出与利润增速双领先',
      seriesNames: ['上年人均', '本年人均'],
      unit: '万元',
      left: {
        name: '数智化试点单元',
        metric: '+29.8%',
        delta: '人均创利同比增速',
        spark: [52, 59, 66, 74, 83, 91],
        bars: [
          { label: '一季', v1: 62, v2: 80 },
          { label: '二季', v1: 68, v2: 89 },
          { label: '三季', v1: 74, v2: 96 },
          { label: '四季', v1: 81, v2: 106 }
        ]
      },
      right: {
        name: '传统经营单元',
        metric: '+9.4%',
        delta: '人均创利同比增速',
        spark: [44, 46, 48, 50, 52, 54],
        bars: [
          { label: '一季', v1: 54, v2: 59 },
          { label: '二季', v1: 56, v2: 61 },
          { label: '三季', v1: 58, v2: 64 },
          { label: '四季', v1: 61, v2: 67 }
        ]
      }
    },
    'compass-2x2': {
      title: '基于现金流贡献与战略成长性的四象限经营组合',
      coreLabel: '经营组合',
      quadrants: [
        { code: '01', title: '高增核心主业', desc: '兼具高增速与高回报，优先倾斜资本开支扩大领先优势' },
        { code: '02', title: '稳健现金基盘', desc: '持续贡献充沛利润流，重点推行流程自动化降本增效' },
        { code: '03', title: '创新孵化赛道', desc: '锚定数智化增量需求，以轻资产试点敏捷验证回报率' },
        { code: '04', title: '低效收缩业务', desc: '严控低毛利非标投入，有序向标准高价值产品线迁移' }
      ]
    }
  },

  'business-orange-white': {
    'dual-line-vs': {
      title: '精细化分层运营推动会员复购转化率实现成倍跃升',
      seriesNames: ['首单转化', '二次复购'],
      unit: '%',
      left: {
        name: '私域分层触达组',
        metric: '42.6%',
        delta: '90 天综合复购率',
        spark: [24, 29, 33, 37, 40, 43],
        bars: [
          { label: '新客群', v1: 28, v2: 39 },
          { label: '成长客', v1: 36, v2: 48 },
          { label: '高活客', v1: 44, v2: 62 },
          { label: '沉睡客', v1: 18, v2: 31 }
        ]
      },
      right: {
        name: '通用群发对照组',
        metric: '19.2%',
        delta: '90 天综合复购率',
        spark: [16, 17, 18, 18, 19, 19],
        bars: [
          { label: '新客群', v1: 15, v2: 18 },
          { label: '成长客', v1: 19, v2: 22 },
          { label: '高活客', v1: 24, v2: 28 },
          { label: '沉睡客', v1: 7, v2: 9 }
        ]
      }
    },
    'chamfer-bento': {
      title: '获客提效、分层复购与社群裂变三大运营指标齐突破',
      columns: [
        {
          head: '获客成本压降',
          metric: '-31%',
          metricLabel: '单客平均首单获客成本',
          points: [
            { k: '内容承接', v: '精准落地页提升进店转化率' },
            { k: '老带新券', v: '好友拼团贡献三成低成本新客' }
          ]
        },
        {
          head: '会员分层复购',
          metric: '42.6%',
          metricLabel: '90 天高价值会员复购率',
          points: [
            { k: '周期提醒', v: '按耗材周期自动推送专属礼遇' },
            { k: '连带提升', v: '场景组合套装拉升客单价 26%' }
          ]
        },
        {
          head: '私域资产沉淀',
          metric: '128万',
          metricLabel: '高活跃企微社群会员规模',
          points: [
            { k: '日活互动', v: '每周主题直播留存率达 64%' },
            { k: '口碑传播', v: '真实晒单反哺公域自然流量' }
          ]
        }
      ]
    }
  },

  'corporate-clean': {
    'stacked-table': {
      title: '五大研发交付中心年度按期上线、提速与零缺陷批次统计',
      seriesNames: ['按期交付', '提前上线', '一次验收'],
      rows: [
        { label: '华东交付部', values: [48, 22, 44] },
        { label: '华南交付部', values: [42, 18, 39] },
        { label: '华北交付部', values: [36, 15, 33] },
        { label: '平台研发部', values: [32, 16, 30] },
        { label: '质量保障部', values: [28, 12, 27] }
      ]
    },
    'ortho-tree': {
      title: '标准化项目全周期治理体系四大协同保障支柱',
      rootTitle: '高质量交付',
      rootSub: '进度与质量双闭环',
      branches: [
        { name: '需求基线冻结', desc: '立项评审前完成范围签字确认，变更严格走影响评估流程' },
        { name: '里程碑周度预警', desc: '红黄绿灯机制提前两周暴露阻塞风险，跨组资源即时补位' },
        { name: '自动化测试门禁', desc: '核心链路接入回归测试与代码扫描，上线缺陷率压降七成' },
        { name: '复盘资产沉淀', desc: '结项同步归档标准实施模板，持续缩短同类项目交付周期' }
      ]
    }
  },

  'creative-gala-gold': {
    'sine-timeline': {
      title: '2026 年度盛典从创意定调到现场引爆的六大筹备节点',
      nodes: [
        { step: '01', title: '主题定调', desc: '确立逐光同行视觉主命题' },
        { step: '02', title: '荣耀提名', desc: '全员推选年度突破标杆团队' },
        { step: '03', title: '舞美设计', desc: '定制黑金光束宽幅主屏方案' },
        { step: '04', title: '声光联排', desc: '精准校准倒计时与颁奖节拍' },
        { step: '05', title: '高光盛典', desc: '千人共鉴年度荣耀加冕时刻' },
        { step: '06', title: '破圈传播', desc: '精华大片引爆全员社交分享' }
      ]
    },
    'radial-core': {
      title: '围绕逐光同行年度主视觉延伸六大盛典仪式体验触点',
      coreTitle: '逐光同行',
      coreSub: '年度盛典主视觉',
      items: [
        { title: '巨幕开场大秀', desc: '黑金粒子流光倒计时点燃全场仪式氛围' },
        { title: '荣誉奖杯体系', desc: '切面鎏金几何造型凸显年度最高荣誉感' },
        { title: '高定签到红毯', desc: '光影打卡墙定格每一位创造者高光瞬间' },
        { title: '定制伴手礼盒', desc: '克制黑金材质工艺让全员乐于珍藏晒图' },
        { title: '跨城连线直播', desc: '海内外分支机构实时同屏共享欢庆时刻' },
        { title: '年度记忆画册', desc: '浓缩全年里程碑故事沉淀组织文化资产' }
      ]
    }
  },

  'creative-handdrawn-note': {
    'sine-timeline': {
      title: '用户共创工作坊从一线洞察到原型验证的六步闭环',
      nodes: [
        { step: '01', title: '现场倾听', desc: '深入真实工位观察操作卡点' },
        { step: '02', title: '痛点聚类', desc: '便利贴梳理十二大高频诉求' },
        { step: '03', title: '发散脑暴', desc: '跨职能小组手绘三十份草图' },
        { step: '04', title: '纸面原型', desc: '半天搭出可交互核心主流程' },
        { step: '05', title: '用户实测', desc: '邀请真实用户当场走查挑刺' },
        { step: '06', title: '排期落地', desc: '高票方案直接进入下月迭代' }
      ]
    },
    'chamfer-bento': {
      title: '春季共创工作坊在痛点挖掘、方案产出与落地上的成果',
      columns: [
        {
          head: '一线真实声音',
          metric: '48位',
          metricLabel: '深度访谈典型高频用户',
          points: [
            { k: '场景全覆盖', v: '涵盖新手入门到重度专业角色' },
            { k: '原声切片', v: '沉淀 120 条关键体验痛点记录' }
          ]
        },
        {
          head: '原型快速共创',
          metric: '12项',
          metricLabel: '高票通过可落地交互解法',
          points: [
            { k: '三轮迭代', v: '现场修改草图即时收集反馈' },
            { k: '效率翻倍', v: '一键复用模板呼声位列第一' }
          ]
        },
        {
          head: '验证与排期',
          metric: '92%',
          metricLabel: '实测任务一次完成率',
          points: [
            { k: '耗时减半', v: '高频排版操作步骤由七步缩至三步' },
            { k: '快速上线', v: '首批核心特性已纳入本季发布' }
          ]
        }
      ]
    }
  },

  'creative-swiss-red': {
    'sine-timeline': {
      title: '城市美术馆品牌识别与空间导视系统的六阶段落地路线',
      nodes: [
        { step: '01', title: '空间动线勘测', desc: '定位展厅交叉口与寻路盲区' },
        { step: '02', title: '网格母版确立', desc: '制定纯黑白红三色比例规范' },
        { step: '03', title: '字阶编码体系', desc: '拉大馆区数字与说明字号层级' },
        { step: '04', title: '材质打样实测', desc: '校验哑光金属与丝印反光控制' },
        { step: '05', title: '试运行盲测', desc: '实测观众平均寻路耗时降 58%' },
        { step: '06', title: '全馆延展交付', desc: '打通票根画册与数字导览一致' }
      ]
    },
    'arc-3v3': {
      title: '瑞士国际主义空间导视方案相比旧版系统的三大本质跃迁',
      leftTitle: '旧版导视体验痛点',
      rightTitle: '新版网格系统革新',
      centerLabel: '美学跃迁',
      pairs: [
        { leftHead: '视觉装饰喧宾夺主', leftDesc: '冗余花纹与低对比色块削弱指示箭头清晰识别度', rightHead: '纯粹几何留白秩序', rightDesc: '仅保留黑白基调与瑞士锐红焦点，远距三秒识别' },
        { leftHead: '字阶扁平层级模糊', leftDesc: '展厅号与细碎说明字号相近，观众驻足辨认耗时', rightHead: '极端字阶视觉张力', rightDesc: '超大无衬线编号建立第一锚点，主次路径一目了然' },
        { leftHead: '线上线下风格割裂', leftDesc: '展签、导览册与小程序各自为战，缺乏统一记忆点', rightHead: '全媒介模块化规范', rightDesc: '一套网格系统贯通建筑立面、印刷物料与移动端' }
      ]
    }
  },

  'culture-celadon-mist': {
    'sine-timeline': {
      title: '江南宋韵山水人文慢游的六大沉浸式雅集体验节点',
      nodes: [
        { step: '01', title: '舟入青绿', desc: '晨雾画舫开启江南山水序幕' },
        { step: '02', title: '青瓷鉴赏', desc: '近观天青釉色体悟极简器型' },
        { step: '03', title: '宋式点茶', desc: '临水茶寮亲手体验茶百戏韵味' },
        { step: '04', title: '园林闻香', desc: '移步换景聆听古琴雅乐清音' },
        { step: '05', title: '非遗手作', desc: '体验团扇拓印与古法宣纸制作' },
        { step: '06', title: '枕水夜宿', desc: '隐逸宿集延续慢生活美学记忆' }
      ]
    },
    'compass-2x2': {
      title: '围绕四季风物与在地文化构建江南文旅四象限产品矩阵',
      coreLabel: '四季雅集',
      quadrants: [
        { code: '01', title: '春茶寻青雅集', desc: '串联茶山采青、龙窑开窑与青绿山水徒步慢游线路' },
        { code: '02', title: '夏夜园林纳凉', desc: '打造评弹夜游、莲池茶席与水乡光影演艺避暑体验' },
        { code: '03', title: '秋日非遗研学', desc: '面向亲子与青年客群开放竹编、印染与书画装裱工坊' },
        { code: '04', title: '冬韵围炉宿集', desc: '融合温泉汤池、古法酿酒与人文书房打造高复游微度假' }
      ]
    }
  },

  'culture-dunhuang-mineral': {
    'radial-core': {
      title: '以敦煌矿物重彩母题为核心延展六大数字文博展陈业态',
      coreTitle: '丝路华彩',
      coreSub: '数字文博特展',
      items: [
        { title: '石色美学溯源', desc: '系统呈现石青、朱砂与泥金天然矿石谱系' },
        { title: '洞窟超清复原', desc: '毫米级三维扫描还原千年壁画笔触肌理' },
        { title: '乐舞光影穹顶', desc: '沉浸空间动态演绎丝路飞天与古乐器韵律' },
        { title: '匠心非遗工坊', desc: '观众亲手体验矿物颜料研磨与壁画临摹' },
        { title: '重彩文创矩阵', desc: '提取藻井纹样开发丝巾、茶器与典藏画册' },
        { title: '全国巡展授权', desc: '标准化数字内容包赋能多城文化地标落地' }
      ]
    },
    'time-spine': {
      title: '敦煌矿物美学从古法造色走向数字永生的五重演进脉络',
      milestones: [
        { time: '第一境', title: '丝路矿石汇流', desc: '青金石与朱砂沿商道汇聚河西，奠定重彩物质根基' },
        { time: '第二境', title: '盛唐壁画巅峰', desc: '叠晕退晕工艺臻于化境，构筑宏阔绚丽的佛国气象' },
        { time: '第三境', title: '近代临摹守护', desc: '几代学者扎根大漠抢救临摹，留存珍贵纹样色卡档案' },
        { time: '第四境', title: '高清数字建档', desc: '引入多光谱摄影与三维重建，让脆弱国宝得以永续留存' },
        { time: '第五境', title: '当代特展焕新', desc: '融合光影叙事与日常文创，令千年重彩走入青年生活' }
      ]
    }
  },

  'edu-fresh-mint': {
    'compass-2x2': {
      title: '以问题清晰度与影响范围为双轴选择四类结构化拆解工具',
      coreLabel: '拆解框架',
      quadrants: [
        { code: '01', title: '议题树精准拆解', desc: '目标明确但成因复杂时，按 MECE 原则逐层穷尽主因' },
        { code: '02', title: '假设驱动快验证', desc: '时间紧迫且有业务经验时，先提核心假设再搜数据证伪' },
        { code: '03', title: '流程瓶颈定位法', desc: '围绕端到端交付链路梳理耗时节点，精准锁定核心卡点' },
        { code: '04', title: '决策矩阵权衡法', desc: '多方案并行博弈时，量化收益与代价排出清晰优先次序' }
      ]
    },
    'time-spine': {
      title: '高效问题拆解实战工作坊的五步闭环课堂演练节奏',
      milestones: [
        { time: '第1步', title: '界定真问题', desc: '区分表象症状与核心目标，用一句话对齐衡量标准' },
        { time: '第2步', title: 'MECE 拆骨架', desc: '小组实操绘制互斥穷尽逻辑树，剔除重叠与遗漏分支' },
        { time: '第3步', title: '锁定关键杠杆', desc: '运用二八法则识别贡献八成影响的两项高价值驱动因子' },
        { time: '第4步', title: '数据假设检验', desc: '设计最小验证清单快速校验判断，避免拍脑袋做决策' },
        { time: '第5步', title: '结论先行汇报', desc: '套用金字塔结构三分钟讲清观点、证据与落地行动表' }
      ]
    }
  },

  'edu-warm-clay': {
    'ortho-tree': {
      title: '太阳系奇妙引力法则科学启蒙课四大探究模块',
      rootTitle: '奇妙引力法则',
      rootSub: '动手实验启蒙课',
      branches: [
        { name: '认识八大行星', desc: '按距太阳远近区分岩石与气态行星，建立直观宇宙尺度感' },
        { name: '弹力布重力模拟', desc: '用保龄球与弹珠在弹力布上滚出椭圆轨道，秒懂引力弯曲' },
        { name: '潮汐与月球牵引', desc: '结合生活涨潮退潮动画，理解地球与月球间的相互吸引力' },
        { name: '航天发射小挑战', desc: '小组测算摆脱地球引力所需速度，激发主动探索科学好奇心' }
      ]
    },
    'chamfer-bento': {
      title: '互动实验课堂在概念理解、参与热情与迁移应用上的成效',
      columns: [
        {
          head: '概念理解跃升',
          metric: '94%',
          metricLabel: '课后核心原理测试正确率',
          points: [
            { k: '对比传统课', v: '较纯讲授课堂正确率提高 36%' },
            { k: '直观留存', v: '两周后知识回忆率保持 88%' }
          ]
        },
        {
          head: '动手实验参与',
          metric: '100%',
          metricLabel: '学生全员完成轨道模拟',
          points: [
            { k: '小组协作', v: '四人一组分工观测与记录轨迹' },
            { k: '提问翻倍', v: '单节课平均主动提问达 22 次' }
          ]
        },
        {
          head: '课后探究延伸',
          metric: '4.9分',
          metricLabel: '学生与教研观摩综合评分',
          points: [
            { k: '家庭实验', v: '八成学生课后完成星空观测表' },
            { k: '教案复用', v: '已在十二所试点校推广应用' }
          ]
        }
      ]
    }
  },

  'energy-nordic-clean': {
    'unit-area': {
      title: '清洁能源装机占比跃升至 78%，区域供电碳强持续下行',
      heroMetric: '78%',
      heroLabel: '清洁电力装机容量占比',
      activeCount: 78,
      unitNote: '每个图标代表 1% 清洁装机',
      topMetrics: [
        { label: '绿电消纳率', value: '98.4%' },
        { label: '年减排量', value: '420万吨' },
        { label: '储能配比', value: '24%' }
      ],
      series: [
        { label: '2021', value: 42 },
        { label: '2022', value: 50 },
        { label: '2023', value: 58 },
        { label: '2024', value: 66 },
        { label: '2025', value: 73 },
        { label: '2026', value: 78 }
      ]
    },
    'gantt-12': {
      title: '风光储一体化零碳基地年度建设与并网甘特计划',
      tasks: [
        { name: '风资源与光伏选址', start: 1, end: 3, milestone: 2, tag: '核准批复', tone: 'primary' },
        { name: '海上风机基础施工', start: 2, end: 6, milestone: 5, tag: '吊装过半', tone: 'accent' },
        { name: '集中光伏阵列安装', start: 4, end: 8, milestone: 7, tag: '组件就位', tone: 'primary' },
        { name: '百兆瓦级储能电站', start: 6, end: 10, milestone: 9, tag: '带电调试', tone: 'accent' },
        { name: '源网荷储联调并网', start: 8, end: 11, milestone: 10, tag: '全容并网', tone: 'primary' },
        { name: '绿证交易与碳核查', start: 10, end: 12, milestone: 12, tag: '正式运营', tone: 'accent' }
      ]
    }
  },

  'finance-mint-guide': {
    'stacked-table': {
      title: '五大跨境贸易走廊在结算、汇兑与风控上的年交易额（亿元）',
      seriesNames: ['直连结算', '多币汇兑', '风控护航'],
      rows: [
        { label: '东南亚走廊', values: [240, 145, 86] },
        { label: '欧洲主走廊', values: [210, 168, 92] },
        { label: '北美主走廊', values: [195, 152, 88] },
        { label: '中东新走廊', values: [118, 76, 48] },
        { label: '拉美新走廊', values: [92, 64, 38] }
      ]
    },
    'sine-timeline': {
      title: '跨境交易从订单发起到秒级安全清算的六步风控闭环',
      nodes: [
        { step: '01', title: '商户核验', desc: '自动校验主体资质与合规名单' },
        { step: '02', title: '实时锁汇', desc: '毫秒级锁定多币种最优中间价' },
        { step: '03', title: '智能反欺诈', desc: '百维特征模型识别异常洗钱流' },
        { step: '04', title: '直连路由', desc: '智能择优直连本地清算网络' },
        { step: '05', title: '秒级到账', desc: '资金全天候清算到账耗时降九成' },
        { step: '06', title: '自动对账', desc: '生成合规凭据一键入账财务系统' }
      ]
    }
  },

  'finance-navy-champagne': {
    'unit-area': {
      title: '多资产稳健配置客户占比达 82%，资管净值规模稳健攀升',
      heroMetric: '82%',
      heroLabel: '双策略以上配置客户比',
      activeCount: 82,
      unitNote: '每个图标代表 1% 活跃客户',
      topMetrics: [
        { label: '管理规模', value: '8250亿' },
        { label: '最大回撤', value: '-2.4%' },
        { label: '夏普比率', value: '2.18' }
      ],
      series: [
        { label: '一季', value: 420 },
        { label: '二季', value: 510 },
        { label: '三季', value: 605 },
        { label: '四季', value: 690 },
        { label: '次年一', value: 762 },
        { label: '次年二', value: 825 }
      ]
    },
    'arc-3v3': {
      title: '多元化绝对收益策略相比传统单一配置的三项风控优势',
      leftTitle: '单一资产配置局限',
      rightTitle: '多元绝对收益优势',
      centerLabel: '策略对标',
      pairs: [
        { leftHead: '周期波动回撤较大', leftDesc: '单一押注股市或债市，宏观拐点易引发净值剧烈震荡', rightHead: '低相关资产平滑', rightDesc: '股债商品与中性策略均衡配比，最大回撤收窄过半' },
        { leftHead: '静态持仓响应滞后', leftDesc: '季度手工调仓错失窗口，难以应对利率快速重定价', rightHead: '纪律化动态再平衡', rightDesc: '量价与宏观因子触发阈值调仓，稳健锁定超额收益' },
        { leftHead: '尾部风险缺乏对冲', leftDesc: '极端流动性冲击下相关性趋同，组合防御力骤降', rightHead: '三道独立风控防线', rightDesc: '事前预算、事中压力测试与事后归因护航资金安全' }
      ]
    }
  },

  'gov-blue-gold': {
    'stacked-table': {
      title: '五大重点基建板块年度中央引导、国企配套与社会投资（亿元）',
      seriesNames: ['财政引导', '国企配套', '社会参与'],
      rows: [
        { label: '高速铁路网', values: [64, 98, 52] },
        { label: '智慧港口群', values: [42, 74, 46] },
        { label: '清洁电网线', values: [48, 82, 54] },
        { label: '水利枢纽群', values: [58, 46, 22] },
        { label: '算力基建园', values: [36, 52, 68] }
      ]
    },
    'chamfer-bento': {
      title: '十五五开局重点工程在投资完成、进度履约与绿色施工上的实绩',
      columns: [
        {
          head: '有效投资拉动',
          metric: '864亿',
          metricLabel: '全年累计完成有效投资额',
          points: [
            { k: '超额完成', v: '达年度计划进度的 108.4%' },
            { k: '社会协同', v: '撬动社会配套资本超二百亿' }
          ]
        },
        {
          head: '标杆工程履约',
          metric: '98.5%',
          metricLabel: '关键节点按期一次验收率',
          points: [
            { k: '重大贯通', v: '十二条骨干交通走廊建成通车' },
            { k: '质量创优', v: '获评国家级优质工程奖 6 项' }
          ]
        },
        {
          head: '绿色数智建造',
          metric: '-26%',
          metricLabel: '单位产值施工碳排放降幅',
          points: [
            { k: '智慧工地', v: '重点标段全覆盖数字孪生监管' },
            { k: '装配建造', v: '预制装配式构件比例升至七成' }
          ]
        }
      ]
    }
  }
};

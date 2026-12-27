import { describe, expect, it } from 'vitest'
import {
  DEFAULT_ANTI_HABIT_RULES,
  DEFAULT_LAYOUT_RULES,
  compileUnifiedRules,
  countActiveAntiHabitBans,
  normalizeUnifiedRules,
  sanitizeStyleSkillPrompt
} from '../../../src/shared/layout-rules'
import { validatePageQuality } from '../../../src/main/presentation/html/page-quality-validator'

const SLIDE_16_9 = { id: 'wide-16-9' as const, label: '宽屏 16:9', width: 1600, height: 900 }

describe('Unified Rules v4 — SSOT & Anti-Habit Hard Gates', () => {
  it('migrates legacy v3 layout rules to schemaVersion 4 with all 7 bad-habit bans enabled by default', () => {
    const migrated = normalizeUnifiedRules({
      schemaVersion: 3,
      enabled: true,
      preset: 'professional',
      subtitleMode: 'content-off',
      summaryLineMode: 'contextual',
      auxiliarySize: 12
    })
    expect(migrated.schemaVersion).toBe(4)
    expect(migrated.antiHabits.forbidFooterMicroText).toBe(true)
    expect(migrated.antiHabits.forbidTitleSubtext).toBe(true)
    expect(migrated.antiHabits.forbidTitleKicker).toBe(true)
    expect(migrated.antiHabits.forbidModuleSubtext).toBe(true)
    expect(migrated.antiHabits.forbidBottomTakeawayBar).toBe(true)
    expect(migrated.antiHabits.forbidWebUiClutter).toBe(true)
    expect(migrated.antiHabits.strictFontFloor).toBe(true)
    expect(migrated.antiHabits.allowCoverSubtitle).toBe(false)
    expect(migrated.auxiliarySize).toBeGreaterThanOrEqual(18)
    expect(countActiveAntiHabitBans(migrated.antiHabits)).toBe(7)
  })

  it('compiles a stable single-source-of-truth prompt with explicit bad-habit rules and fingerprint', () => {
    const compiled = compileUnifiedRules(DEFAULT_LAYOUT_RULES, SLIDE_16_9)
    expect(compiled.fingerprint).toBeTruthy()
    expect(compiled.prompt).toContain('绝对禁止的 PPT 陋习')
    expect(compiled.prompt).toContain('严禁各种底部小字')
    expect(compiled.prompt).toContain('严禁标题下加小字')
    expect(compiled.prompt).toContain('严禁 12px 辅助小字后门')
    const compiledAgain = compileUnifiedRules(DEFAULT_LAYOUT_RULES, SLIDE_16_9)
    expect(compiledAgain.fingerprint).toBe(compiled.fingerprint)
  })

  it('sanitizes stale SQLite style snapshots by stripping PPT_STYLE_CONTRACT_V3 blocks and footer/subtitle lines', () => {
    const dirtySnapshot = [
      '采用极简暖珊瑚配色，主色 #d9685a，背景 #fff8f2。',
      '- 副标题用楷体，浅灰色 14px',
      '- 底部右下角保留页码与数据来源脚注 12px',
      '<!-- PPT_STYLE_CONTRACT_V3_START -->',
      '旧合同：允许使用 data-ppt-text-role="auxiliary" 放 12px 脚注',
      '<!-- PPT_STYLE_CONTRACT_V3_END -->'
    ].join('\n')

    const clean = sanitizeStyleSkillPrompt(dirtySnapshot, DEFAULT_LAYOUT_RULES)
    expect(clean).toContain('#d9685a')
    expect(clean).not.toContain('PPT_STYLE_CONTRACT_V3')
    expect(clean).not.toContain('data-ppt-text-role="auxiliary"')
    expect(clean).not.toContain('页码与数据来源脚注')
  })

  it('blocks footer micro-text, corner page numbers, and source footnotes', () => {
    const html = `
      <div class="w-full h-full flex flex-col justify-between p-12 bg-white">
        <h1 class="text-[44px] font-bold">三大增长引擎驱动营收同比提升 42%</h1>
        <div class="grid grid-cols-3 gap-6">
          <div class="p-6"><h2 class="text-[28px] font-semibold">直客增长</h2><p class="text-[20px]">企服复购率提升至 86%。</p></div>
          <div class="p-6"><h2 class="text-[28px] font-semibold">渠道下沉</h2><p class="text-[20px]">新增区域核心伙伴 120 家。</p></div>
          <div class="p-6"><h2 class="text-[28px] font-semibold">出海突破</h2><p class="text-[20px]">亚太区首年 ARR 破千万。</p></div>
        </div>
        <footer class="text-[12px] text-gray-400">数据来源：内部财报 2026 | Page 3 / 10</footer>
      </div>
    `
    const violations = validatePageQuality(html, SLIDE_16_9, {
      layoutRules: DEFAULT_LAYOUT_RULES
    })
    expect(violations.map((v) => v.code)).toContain('anti-habit-footer-microtext')
  })

  it('blocks decorative subtext below main content slide title', () => {
    const html = `
      <div class="w-full h-full flex flex-col gap-6 p-12 bg-white">
        <header>
          <h1 class="text-[44px] font-bold">三大增长引擎驱动营收同比提升 42%</h1>
          <p class="text-[18px] text-gray-500">Three Growth Engines Driving 42% YoY Revenue Growth</p>
        </header>
        <div class="grid grid-cols-2 gap-8 flex-1">
          <div class="p-6"><h2 class="text-[28px] font-semibold">核心产品</h2><p class="text-[20px]">标准化交付周期缩短 35%。</p></div>
          <div class="p-6"><h2 class="text-[28px] font-semibold">生态伙伴</h2><p class="text-[20px]">联合解决方案覆盖 14 个行业。</p></div>
        </div>
      </div>
    `
    const violations = validatePageQuality(html, SLIDE_16_9, {
      layoutRules: DEFAULT_LAYOUT_RULES
    })
    expect(violations.map((v) => v.code)).toContain('anti-habit-title-subtext')
  })

  it('blocks eyebrow/kicker tags above H1 such as PART 01', () => {
    const html = `
      <div class="w-full h-full flex flex-col gap-6 p-12 bg-white">
        <header>
          <div class="text-[18px] uppercase tracking-widest text-rose-500">PART 01 · STRATEGIC OVERVIEW</div>
          <h1 class="text-[44px] font-bold">统一架构降低全链路维护成本 50%</h1>
        </header>
        <div class="grid grid-cols-2 gap-8 flex-1">
          <div class="p-6"><h2 class="text-[28px] font-semibold">单一规则源</h2><p class="text-[20px]">全流程共享同一校验器。</p></div>
          <div class="p-6"><h2 class="text-[28px] font-semibold">双源隔离</h2><p class="text-[20px]">预览沙箱与主站严格隔离。</p></div>
        </div>
      </div>
    `
    const violations = validatePageQuality(html, SLIDE_16_9, {
      layoutRules: DEFAULT_LAYOUT_RULES
    })
    expect(violations.map((v) => v.code)).toContain('anti-habit-title-kicker')
  })

  it('blocks 12px auxiliary loophole when strictFontFloor is enabled', () => {
    const html = `
      <div class="w-full h-full flex flex-col gap-6 p-12 bg-white">
        <h1 class="text-[44px] font-bold">关键指标保持高可读投影字号</h1>
        <div class="grid grid-cols-2 gap-8 flex-1">
          <div class="p-6">
            <h2 class="text-[28px] font-semibold">客户留存</h2>
            <p class="text-[20px]">季度净留存率保持在 118% 以上。</p>
            <span data-ppt-text-role="auxiliary" class="text-[12px]">统计口径：年度订阅客户</span>
          </div>
          <div class="p-6">
            <h2 class="text-[28px] font-semibold">交付效率</h2>
            <p class="text-[20px]">平均项目首稿耗时缩短至 3 分钟。</p>
          </div>
        </div>
      </div>
    `
    const violations = validatePageQuality(html, SLIDE_16_9, {
      layoutRules: DEFAULT_LAYOUT_RULES
    })
    expect(violations.some((v) => v.code === 'font-below-floor')).toBe(true)
  })

  it('blocks micro-subtitles under module headings and bottom takeaway bars', () => {
    const html = `
      <div class="w-full h-full flex flex-col gap-6 p-12 bg-white">
        <h1 class="text-[44px] font-bold">模块化设计提升交付一致性</h1>
        <div class="grid grid-cols-2 gap-8 flex-1">
          <div class="p-6">
            <h2 class="text-[28px] font-semibold">智能协同</h2>
            <p class="text-[14px] uppercase tracking-wider text-gray-400">SMART WORKFLOW</p>
            <p class="mt-2 text-[20px]">跨团队共享同一份设计规范。</p>
          </div>
          <div class="p-6">
            <h2 class="text-[28px] font-semibold">自动校验</h2>
            <p class="mt-2 text-[20px]">落盘前自动完成排版质量审查。</p>
          </div>
        </div>
        <div data-role="takeaway" class="p-4 bg-gray-100 text-[20px]">核心结论：全面提效</div>
      </div>
    `
    const violations = validatePageQuality(html, SLIDE_16_9, {
      layoutRules: DEFAULT_LAYOUT_RULES
    })
    const codes = violations.map((v) => v.code)
    expect(codes).toContain('anti-habit-module-subtext')
    expect(codes).toContain('anti-habit-bottom-takeaway')
  })

  it('allows a clean, high-readability content slide with zero false positives', () => {
    const html = `
      <div class="w-full h-full flex flex-col gap-8 p-14 bg-[#fff8f2]">
        <h1 class="text-[48px] font-bold text-[#4b3027]">统一规则引擎让每一页保持设计师级整洁</h1>
        <div class="grid grid-cols-3 gap-6 flex-1">
          <div class="rounded-2xl bg-white p-7">
            <h2 class="text-[28px] font-semibold text-[#4b3027]">单一真相源</h2>
            <p class="mt-3 text-[20px] leading-relaxed text-[#7a5d52]">所有生成、编辑、美化与风格切换流程共享同一份规则配置。</p>
          </div>
          <div class="rounded-2xl bg-white p-7">
            <h2 class="text-[28px] font-semibold text-[#4b3027]">静态硬门禁</h2>
            <p class="mt-3 text-[20px] leading-relaxed text-[#7a5d52]">落盘前自动拦截底部小字、眉标标签与标题下装饰副标。</p>
          </div>
          <div class="rounded-2xl bg-white p-7">
            <h2 class="text-[28px] font-semibold text-[#4b3027]">渲染字号核验</h2>
            <p class="mt-3 text-[20px] leading-relaxed text-[#7a5d52]">确保缩放后所有正文与标签依然满足投影可读下限。</p>
          </div>
        </div>
      </div>
    `
    const violations = validatePageQuality(html, SLIDE_16_9, {
      layoutRules: DEFAULT_LAYOUT_RULES
    })
    expect(violations).toEqual([])
  })

  it('allows cover slide subtitle only when allowCoverSubtitle is explicitly enabled', () => {
    const coverHtml = `
      <div class="w-full h-full flex flex-col items-center justify-center gap-6 p-16 bg-[#fff8f2]">
        <h1 class="text-[64px] font-bold text-[#4b3027]">Amy-PPT 2.0 全面进化发布</h1>
        <p class="text-[26px] text-[#7a5d52]">纯 Web 极简架构 · 84 套精排风格 · 统一防陋习规则</p>
      </div>
    `
    const withCoverSub = normalizeUnifiedRules({
      ...DEFAULT_LAYOUT_RULES,
      antiHabits: { ...DEFAULT_ANTI_HABIT_RULES, allowCoverSubtitle: true }
    })
    const violations = validatePageQuality(coverHtml, SLIDE_16_9, {
      layoutRules: withCoverSub,
      layoutIntent: 'cover'
    })
    expect(violations.filter((v) => v.code === 'anti-habit-title-subtext')).toEqual([])
  })
})

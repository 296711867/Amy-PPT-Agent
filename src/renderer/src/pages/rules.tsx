import { useLang } from '@renderer/i18n'
import { UnifiedRulesEditor } from '@renderer/components/settings/UnifiedRulesEditor'

export function RulesPage(): React.JSX.Element {
  const { lang } = useLang()

  return (
    <div className="mx-auto w-full max-w-6xl px-5 py-7 sm:px-8">
      <div className="mb-6 space-y-2">
        <h1 className="organic-serif text-[28px] font-bold leading-tight tracking-[-0.02em] text-foreground sm:text-[32px]">
          {lang === 'en' ? 'Unified PPT Rules & Anti-Habit Guard' : '统一创作规则 · PPT 陋习清零'}
        </h1>
        <p className="max-w-3xl text-[13.5px] leading-relaxed text-muted-foreground">
          {lang === 'en'
            ? 'Set your PPT standards once here. Every generation, outline plan, visual edit, AI beautify, style switch, and all curated design styles automatically follow this exact rule set.'
            : '在这里统一设置您的 PPT 审美与排版硬规则，拒绝底部小字、拒绝标题下乱加副标题小字、拒绝眉标标签。保存后全平台所有生成、编辑、美化、风格切换与全部精选设计风格自动共用同一套规则。'}
        </p>
      </div>

      <UnifiedRulesEditor />
    </div>
  )
}

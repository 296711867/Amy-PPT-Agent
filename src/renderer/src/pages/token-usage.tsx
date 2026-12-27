import { TokenUsageDashboard } from '../components/token-usage/TokenUsageDashboard'
import { useLang } from '../i18n'

export function TokenUsagePage(): React.JSX.Element {
  const { t } = useLang()

  return (
    <div className="mx-auto w-full max-w-6xl px-5 py-7 sm:px-8">
      <div className="mb-6">
        <h1 className="organic-serif text-[28px] font-bold leading-none tracking-[-0.02em] text-foreground sm:text-[32px]">
          {t('settings.usagePageTitle')}
        </h1>
        <p className="mt-2 text-xs text-muted-foreground">
          {t('settings.usagePageDescription')}
        </p>
      </div>

      <TokenUsageDashboard />
    </div>
  )
}

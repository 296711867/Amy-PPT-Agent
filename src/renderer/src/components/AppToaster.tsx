import { Toaster } from 'sonner'
import 'sonner/dist/styles.css'
import { useSettingsStore } from '@renderer/store/settingsStore'
import { DEFAULT_UI_THEME_ID, UI_THEME_CHROME } from '@shared/ui-theme'

export function AppToaster(): React.JSX.Element {
  const themeId = useSettingsStore((state) => state.settings?.theme) ?? DEFAULT_UI_THEME_ID

  return (
    <Toaster
      theme={UI_THEME_CHROME[themeId].colorScheme}
      position="bottom-right"
      offset={{ bottom: 18, right: 18 }}
      richColors
      closeButton
      duration={4000}
      toastOptions={{
        className: 'app-no-drag',
        classNames: {
          actionButton:
            '!rounded-full !border !border-border/80 !bg-[var(--ui-surface-elevated)] !px-3 !text-xs !font-medium !text-foreground hover:!bg-[var(--ui-hover)]'
        }
      }}
    />
  )
}

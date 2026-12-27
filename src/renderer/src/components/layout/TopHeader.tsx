import { useEffect } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import {
  Check,
  ChevronDown,
  Cpu,
  Globe,
  Menu,
  Palette,
  Settings2,
  SlidersHorizontal,
  Sparkles
} from 'lucide-react'
import { UI_THEME_OPTIONS } from '@renderer/theme/ui-theme'
import type { UiThemeId } from '@shared/ui-theme'
import { useLang } from '@renderer/i18n'
import { useSettingsStore, useToastStore } from '@renderer/store'
import { cn } from '@renderer/lib/utils'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from '../ui/DropdownMenu'

interface TopHeaderProps {
  onOpenMobileMenu?: () => void
}

const ROUTE_TITLES: Array<{ match: (pathname: string) => boolean; zh: string; en: string }> = [
  { match: (p) => p === '/', zh: '快速创作', en: 'Create' },
  { match: (p) => p.startsWith('/create/session'), zh: '高级创建', en: 'Advanced Create' },
  { match: (p) => p.startsWith('/sessions'), zh: '我的项目', en: 'My Projects' },
  { match: (p) => /^\/styles\/[^/]+/.test(p), zh: '编辑风格', en: 'Edit Style' },
  { match: (p) => p.startsWith('/styles'), zh: '设计风格', en: 'Design Styles' },
  { match: (p) => /^\/templates\/[^/]+/.test(p), zh: '编辑模板', en: 'Edit Template' },
  { match: (p) => p.startsWith('/templates'), zh: '企业模板', en: 'Templates' },
  { match: (p) => p.startsWith('/rules'), zh: '统一创作规则', en: 'Unified Rules' },
  { match: (p) => p.startsWith('/thinking'), zh: 'AI 策划对话', en: 'AI Thinking' },
  { match: (p) => p.startsWith('/fonts'), zh: '字体管理', en: 'Fonts' },
  { match: (p) => p.startsWith('/edit-html'), zh: '网页编辑', en: 'HTML Editor' },
  { match: (p) => p.startsWith('/token-usage'), zh: '模型用量', en: 'Token Usage' },
  { match: (p) => p.startsWith('/settings'), zh: '系统设置', en: 'Settings' }
]

export function TopHeader({ onOpenMobileMenu }: TopHeaderProps): React.JSX.Element {
  const location = useLocation()
  const navigate = useNavigate()
  const { lang, setLang, t } = useLang()
  const { settings, modelConfigs, fetchSettings, setActiveModelConfig, setUiTheme } =
    useSettingsStore()
  const { success, error } = useToastStore()

  useEffect(() => {
    if (!settings) {
      void fetchSettings()
    }
  }, [fetchSettings, settings])

  const activeModel = modelConfigs.find((item) => item.active)
  const currentTheme = settings?.theme || 'coral'

  const matchedTitle =
    ROUTE_TITLES.find((entry) => entry.match(location.pathname)) ?? ROUTE_TITLES[0]

  const handleSelectModel = async (id: string): Promise<void> => {
    await setActiveModelConfig(id)
    const err = useSettingsStore.getState().verificationMessage
    if (err) {
      error(lang === 'en' ? 'Failed to switch model' : '切换模型失败', { description: err })
    } else {
      success(lang === 'en' ? 'Model switched' : '已切换当前模型')
    }
  }

  const handleThemeSwitch = async (themeId: UiThemeId): Promise<void> => {
    await setUiTheme(themeId)
  }

  return (
    <header className="flex h-[54px] shrink-0 items-center justify-between gap-3 border-b border-border/55 bg-background/85 px-4 backdrop-blur-md sm:px-6">
      {/* Left: Mobile menu + clean route title */}
      <div className="flex min-w-0 items-center gap-2.5">
        {onOpenMobileMenu && (
          <button
            type="button"
            onClick={onOpenMobileMenu}
            className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-border/80 bg-[var(--ui-surface-elevated)] text-foreground hover:bg-[var(--ui-hover)] md:hidden"
            aria-label="Toggle Menu"
          >
            <Menu className="h-4 w-4" />
          </button>
        )}
        <span className="truncate text-[14px] font-semibold tracking-[-0.01em] text-foreground">
          {lang === 'en' ? matchedTitle.en : matchedTitle.zh}
        </span>
      </div>

      {/* Right: Minimalist 2-control rail (Active Model Switcher + Preferences) */}
      <div className="flex items-center gap-2">
        {/* Active model quick switcher */}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              className={cn(
                'inline-flex h-8 max-w-[220px] items-center gap-1.5 rounded-full border px-3 text-xs font-medium shadow-[0_1px_2px_rgb(var(--ui-shadow-color)/0.04)] transition-colors',
                activeModel
                  ? 'border-border/80 bg-[var(--ui-surface-elevated)] text-foreground hover:border-[var(--ui-border-strong)] hover:bg-[var(--ui-hover)]'
                  : 'border-primary/35 bg-accent/65 text-primary hover:bg-accent'
              )}
            >
              <Cpu className="h-3.5 w-3.5 shrink-0 text-primary" />
              <span className="truncate">
                {activeModel
                  ? activeModel.name
                  : lang === 'en'
                    ? 'Connect AI Model'
                    : '连接 AI 模型'}
              </span>
              <ChevronDown className="h-3 w-3 shrink-0 opacity-70" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-64">
            <div className="px-2 py-1.5 text-xs font-medium text-muted-foreground">
              {lang === 'en' ? 'Active AI Model' : '当前 AI 生成模型'}
            </div>
            <DropdownMenuSeparator />
            {modelConfigs.length === 0 ? (
              <DropdownMenuItem onClick={() => navigate('/settings?tab=model')}>
                <Sparkles className="mr-2 h-3.5 w-3.5 text-primary" />
                {lang === 'en' ? 'Add your first AI model' : '前往添加模型与 API Key'}
              </DropdownMenuItem>
            ) : (
              modelConfigs.map((cfg) => (
                <DropdownMenuItem
                  key={cfg.id}
                  onClick={() => {
                    if (!cfg.active) void handleSelectModel(cfg.id)
                  }}
                  className="flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <p className="truncate text-xs font-medium">{cfg.name}</p>
                    <p className="truncate text-[11px] text-muted-foreground">{cfg.model}</p>
                  </div>
                  {cfg.active && <Check className="h-3.5 w-3.5 shrink-0 text-primary" />}
                </DropdownMenuItem>
              ))
            )}
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={() => navigate('/settings?tab=model')}>
              <Settings2 className="mr-2 h-3.5 w-3.5 text-muted-foreground" />
              {lang === 'en' ? 'Manage Models...' : '管理模型配置...'}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>

        {/* Preferences popover (Theme + Language neatly tucked together) */}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-border/80 bg-[var(--ui-surface-elevated)] text-muted-foreground transition-colors hover:border-[var(--ui-border-strong)] hover:text-foreground"
              title={lang === 'en' ? 'Appearance & Language' : '外观主题与语言'}
              aria-label={lang === 'en' ? 'Appearance & Language' : '外观主题与语言'}
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-52">
            <div className="flex items-center gap-1.5 px-2 py-1.5 text-xs font-medium text-muted-foreground">
              <Palette className="h-3.5 w-3.5" />
              {t('settings.themeStyle')}
            </div>
            {UI_THEME_OPTIONS.map((option) => (
              <DropdownMenuItem
                key={option.id}
                onClick={() => void handleThemeSwitch(option.id)}
                className="flex items-center justify-between gap-2"
              >
                <span className="inline-flex items-center gap-2 text-xs">
                  <span className="inline-flex overflow-hidden rounded-full border border-border">
                    {option.swatches.map((color) => (
                      <span key={color} className="h-3 w-2" style={{ backgroundColor: color }} />
                    ))}
                  </span>
                  {t(option.labelKey)}
                </span>
                {currentTheme === option.id && <Check className="h-3.5 w-3.5 text-primary" />}
              </DropdownMenuItem>
            ))}
            <DropdownMenuSeparator />
            <DropdownMenuItem
              onClick={() => setLang(lang === 'en' ? 'zh' : 'en')}
              className="flex items-center justify-between gap-2 text-xs"
            >
              <span className="inline-flex items-center gap-2">
                <Globe className="h-3.5 w-3.5 text-muted-foreground" />
                {lang === 'en' ? 'Language' : '界面语言'}
              </span>
              <span className="rounded-md bg-[var(--ui-surface-muted)] px-1.5 py-0.5 text-[11px] font-medium text-foreground">
                {lang === 'en' ? 'EN → 中文' : '中文 → EN'}
              </span>
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </header>
  )
}

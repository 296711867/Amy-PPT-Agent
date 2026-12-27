import { useEffect, useState } from 'react'
import { cn } from '@renderer/lib/utils'
import {
  FolderOpen,
  Settings,
  Plus,
  SwatchBook,
  Type,
  LayoutTemplate,
  ChartNoAxesCombined,
  FileCode2,
  ShieldCheck,
  MessageCircle,
  PanelLeftClose,
  PanelLeftOpen,
  ChevronRight,
  Wrench
} from 'lucide-react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import logoUrl from '@renderer/assets/images/logo.png'
import { useLang } from '@renderer/i18n'
import { ipc } from '@renderer/lib/ipc'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger
} from '../ui/DropdownMenu'

interface SidebarProps {
  collapsed?: boolean
  onToggleCollapse?: () => void
  onNavigate?: () => void
}

export function Sidebar({
  collapsed = false,
  onToggleCollapse,
  onNavigate
}: SidebarProps): React.JSX.Element {
  const location = useLocation()
  const navigate = useNavigate()
  const { lang, t } = useLang()
  const [appVersion, setAppVersion] = useState('')

  useEffect(() => {
    let disposed = false
    void ipc
      .getAppVersion()
      .then((result) => {
        if (!disposed) {
          setAppVersion(String(result?.version || '2.0.0'))
        }
      })
      .catch(() => {
        if (!disposed) setAppVersion('2.0.0')
      })
    return () => {
      disposed = true
    }
  }, [])

  const isCreateActive =
    location.pathname === '/' || location.pathname.startsWith('/create/session')

  const primaryItems = [
    { path: '/sessions', icon: FolderOpen, label: t('nav.sessions') },
    { path: '/styles', icon: SwatchBook, label: t('nav.styles') },
    { path: '/templates', icon: LayoutTemplate, label: t('nav.templates') }
  ]

  const moreToolItems = [
    {
      path: '/thinking',
      icon: MessageCircle,
      label: lang === 'en' ? 'AI Outline Brainstorm' : 'AI 策划对话'
    },
    { path: '/fonts', icon: Type, label: t('nav.fonts') },
    { path: '/edit-html', icon: FileCode2, label: t('nav.editHtml') },
    { path: '/token-usage', icon: ChartNoAxesCombined, label: t('nav.tokenUsage') }
  ]

  const isMoreToolActive = moreToolItems.some((item) => location.pathname.startsWith(item.path))

  return (
    <aside className="flex h-full w-full flex-col bg-transparent select-none">
      {/* Brand + Collapse Toggle */}
      <div
        className={cn(
          'flex h-[54px] shrink-0 items-center border-b border-border/55 px-3',
          collapsed ? 'justify-center' : 'justify-between'
        )}
      >
        <Link
          to="/"
          onClick={onNavigate}
          className={cn('flex min-w-0 items-center gap-2.5', collapsed && 'justify-center')}
        >
          <img
            src={logoUrl}
            alt="Amy-PPT"
            className="h-7 w-7 shrink-0 rounded-lg object-contain"
            draggable={false}
          />
          {!collapsed && (
            <span className="organic-serif truncate text-[16.5px] font-bold leading-none tracking-[-0.015em] text-foreground">
              Amy-PPT
            </span>
          )}
        </Link>

        {onToggleCollapse && !collapsed && (
          <button
            type="button"
            onClick={onToggleCollapse}
            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-[var(--ui-hover)] hover:text-foreground"
            title={lang === 'en' ? 'Collapse sidebar' : '收起侧边栏'}
            aria-label={lang === 'en' ? 'Collapse sidebar' : '收起侧边栏'}
          >
            <PanelLeftClose className="h-4 w-4" />
          </button>
        )}
      </div>

      {/* Expand button when collapsed */}
      {onToggleCollapse && collapsed && (
        <div className="flex justify-center pt-2.5">
          <button
            type="button"
            onClick={onToggleCollapse}
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-[var(--ui-hover)] hover:text-foreground"
            title={lang === 'en' ? 'Expand sidebar' : '展开侧边栏'}
            aria-label={lang === 'en' ? 'Expand sidebar' : '展开侧边栏'}
          >
            <PanelLeftOpen className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Primary CTA: New Presentation (deduplicates Home + Create) */}
      <div className={cn('px-3 pt-4', collapsed && 'px-2')}>
        <Link
          to="/"
          onClick={onNavigate}
          title={t('nav.newPresentation')}
          className={cn(
            'flex items-center justify-center gap-2 rounded-xl font-semibold transition-all duration-150',
            collapsed ? 'mx-auto h-10 w-10 p-0' : 'h-10 px-4 text-[13.5px]',
            isCreateActive
              ? 'bg-primary text-primary-foreground shadow-[0_6px_16px_-4px_rgb(var(--ui-shadow-color)/0.28)]'
              : 'bg-primary/92 text-primary-foreground shadow-[0_4px_12px_-3px_rgb(var(--ui-shadow-color)/0.22)] hover:bg-primary'
          )}
        >
          <Plus className="h-4 w-4 shrink-0" />
          {!collapsed && <span className="truncate">{t('nav.newPresentation')}</span>}
        </Link>
      </div>

      {/* Minimalist 3 Core Navigation Destinations */}
      <nav className="flex-1 space-y-1 overflow-y-auto px-2.5 py-4">
        {primaryItems.map((item) => {
          const isActive = location.pathname.startsWith(item.path)
          return (
            <Link
              key={item.path}
              to={item.path}
              onClick={onNavigate}
              title={collapsed ? item.label : undefined}
              className={cn(
                'flex items-center rounded-xl transition-colors duration-150',
                collapsed ? 'mx-auto h-10 w-10 justify-center' : 'h-10 gap-2.5 px-3 text-[13.5px]',
                isActive
                  ? 'bg-accent/80 font-semibold text-primary'
                  : 'text-muted-foreground hover:bg-[var(--ui-hover)]/80 hover:text-foreground'
              )}
            >
              <item.icon className={cn('h-4 w-4 shrink-0', isActive && 'text-primary')} />
              {!collapsed && <span className="min-w-0 flex-1 truncate">{item.label}</span>}
            </Link>
          )
        })}
      </nav>

      {/* Bottom Utility Rail: Unified Rules + More Tools Popover + Settings */}
      <div className="space-y-1 border-t border-border/55 px-2.5 py-3">
        <Link
          to="/rules"
          onClick={onNavigate}
          title={collapsed ? (lang === 'en' ? 'Unified Rules' : '创作规则') : undefined}
          className={cn(
            'flex items-center rounded-xl transition-colors duration-150',
            collapsed ? 'mx-auto h-9 w-9 justify-center' : 'h-9 gap-2.5 px-3 text-[13px]',
            location.pathname.startsWith('/rules')
              ? 'bg-accent/80 font-semibold text-primary'
              : 'text-muted-foreground hover:bg-[var(--ui-hover)]/80 hover:text-foreground'
          )}
        >
          <ShieldCheck
            className={cn(
              'h-4 w-4 shrink-0',
              location.pathname.startsWith('/rules') && 'text-primary'
            )}
          />
          {!collapsed && (
            <span className="min-w-0 flex-1 truncate">
              {lang === 'en' ? 'Unified Rules' : '创作规则'}
            </span>
          )}
        </Link>

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              title={collapsed ? (lang === 'en' ? 'More Tools' : '更多工具') : undefined}
              className={cn(
                'flex w-full items-center rounded-xl transition-colors duration-150',
                collapsed ? 'mx-auto h-9 w-9 justify-center' : 'h-9 gap-2.5 px-3 text-[13px]',
                isMoreToolActive
                  ? 'bg-accent/80 font-semibold text-primary'
                  : 'text-muted-foreground hover:bg-[var(--ui-hover)]/80 hover:text-foreground'
              )}
            >
              <Wrench className={cn('h-4 w-4 shrink-0', isMoreToolActive && 'text-primary')} />
              {!collapsed && (
                <>
                  <span className="min-w-0 flex-1 truncate text-left">
                    {lang === 'en' ? 'More Tools' : '更多工具'}
                  </span>
                  <ChevronRight className="h-3.5 w-3.5 shrink-0 opacity-60" />
                </>
              )}
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent side="right" align="end" className="w-48">
            {moreToolItems.map((item) => {
              const active = location.pathname.startsWith(item.path)
              return (
                <DropdownMenuItem
                  key={item.path}
                  onClick={() => {
                    navigate(item.path)
                    onNavigate?.()
                  }}
                  className={cn('gap-2 text-xs', active && 'font-semibold text-primary')}
                >
                  <item.icon className="h-3.5 w-3.5 shrink-0" />
                  <span>{item.label}</span>
                </DropdownMenuItem>
              )
            })}
          </DropdownMenuContent>
        </DropdownMenu>

        <Link
          to="/settings"
          onClick={onNavigate}
          title={collapsed ? t('nav.settings') : undefined}
          className={cn(
            'flex items-center rounded-xl transition-colors duration-150',
            collapsed ? 'mx-auto h-9 w-9 justify-center' : 'h-9 gap-2.5 px-3 text-[13px]',
            location.pathname.startsWith('/settings')
              ? 'bg-accent/80 font-semibold text-primary'
              : 'text-muted-foreground hover:bg-[var(--ui-hover)]/80 hover:text-foreground'
          )}
        >
          <Settings
            className={cn(
              'h-4 w-4 shrink-0',
              location.pathname.startsWith('/settings') && 'text-primary'
            )}
          />
          {!collapsed && <span className="min-w-0 flex-1 truncate">{t('nav.settings')}</span>}
          {!collapsed && appVersion && (
            <span className="font-mono text-[10px] text-muted-foreground/60">v{appVersion}</span>
          )}
        </Link>
      </div>
    </aside>
  )
}

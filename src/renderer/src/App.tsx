import { Suspense, lazy, useEffect, useState } from 'react'
import { Routes, Route, Navigate, useLocation, matchPath } from 'react-router-dom'
import { Sidebar } from './components/layout/Sidebar'
import { TopHeader } from './components/layout/TopHeader'
import { HomePage } from './pages/home'
import { AppToaster } from './components/AppToaster'
import { ScrollArea } from './components/ui/ScrollArea'
import { useGenerationNotifications } from './hooks/useGenerationNotifications'
import { useUiTheme } from './hooks/useUiTheme'
import { cn } from './lib/utils'

// Route-level code splitting: HomePage loads eagerly for instant FCP; heavy workbench,
// HTML editor, Slate/Markdown/KaTeX/Chart pages split into lazy chunks loaded on demand.
const loadSessionCreatePage = () =>
  import('./pages/session-create').then((m) => ({ default: m.SessionCreatePage }))
const loadThinkingDetailPage = () =>
  import('./pages/thinking-detail').then((m) => ({ default: m.ThinkingDetailPage }))
const loadSessionsPage = () =>
  import('./pages/sessions').then((m) => ({ default: m.SessionsPage }))
const loadSessionDetailPage = () =>
  import('./pages/session-detail').then((m) => ({ default: m.SessionDetailPage }))
const loadSessionGeneratingPage = () =>
  import('./pages/session-generating').then((m) => ({ default: m.SessionGeneratingPage }))
const loadTemplateSessionsGeneratingPage = () =>
  import('./pages/template-sessions-generating').then((m) => ({
    default: m.TemplateSessionsGeneratingPage
  }))
const loadSettingsPage = () =>
  import('./pages/settings').then((m) => ({ default: m.SettingsPage }))
const loadStylesPage = () => import('./pages/styles').then((m) => ({ default: m.StylesPage }))
const loadFontsPage = () => import('./pages/fonts').then((m) => ({ default: m.FontsPage }))
const loadStyleEditorPage = () =>
  import('./pages/style-editor').then((m) => ({ default: m.StyleEditorPage }))
const loadTemplatesPage = () =>
  import('./pages/templates').then((m) => ({ default: m.TemplatesPage }))
const loadTokenUsagePage = () =>
  import('./pages/token-usage').then((m) => ({ default: m.TokenUsagePage }))
const loadEditHtmlPage = () =>
  import('./pages/edit-html').then((m) => ({ default: m.EditHtmlPage }))
const loadEditHtmlListPage = () =>
  import('./pages/edit-html-list').then((m) => ({ default: m.EditHtmlListPage }))
const loadRulesPage = () => import('./pages/rules').then((m) => ({ default: m.RulesPage }))

const SessionCreatePage = lazy(loadSessionCreatePage)
const ThinkingDetailPage = lazy(loadThinkingDetailPage)
const SessionsPage = lazy(loadSessionsPage)
const SessionDetailPage = lazy(loadSessionDetailPage)
const SessionGeneratingPage = lazy(loadSessionGeneratingPage)
const TemplateSessionsGeneratingPage = lazy(loadTemplateSessionsGeneratingPage)
const SettingsPage = lazy(loadSettingsPage)
const StylesPage = lazy(loadStylesPage)
const FontsPage = lazy(loadFontsPage)
const StyleEditorPage = lazy(loadStyleEditorPage)
const TemplatesPage = lazy(loadTemplatesPage)
const TokenUsagePage = lazy(loadTokenUsagePage)
const EditHtmlPage = lazy(loadEditHtmlPage)
const EditHtmlListPage = lazy(loadEditHtmlListPage)
const RulesPage = lazy(loadRulesPage)

const SIDEBAR_COLLAPSED_KEY = 'amy-ppt:sidebar-collapsed'

function readInitialSidebarCollapsed(): boolean {
  try {
    return window.localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === '1'
  } catch {
    return false
  }
}

function RouteFallback({ fullHeight = false }: { fullHeight?: boolean }): React.JSX.Element {
  return (
    <div
      className={cn(
        'flex w-full items-center justify-center bg-background/60',
        fullHeight ? 'h-full min-h-0' : 'min-h-[320px]'
      )}
      aria-busy="true"
    >
      <div className="h-5 w-5 animate-spin rounded-full border-2 border-primary/25 border-t-primary" />
    </div>
  )
}

function App(): React.JSX.Element {
  const location = useLocation()
  useUiTheme()
  useGenerationNotifications()
  const isSessionDetailRoute = Boolean(matchPath('/sessions/:id/*', location.pathname))
  const isHtmlEditorRoute = Boolean(matchPath('/edit-html/:id/*', location.pathname))
  const isThinkingRoute = Boolean(matchPath('/thinking', location.pathname))
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(readInitialSidebarCollapsed)
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false)

  useEffect(() => {
    try {
      window.localStorage.setItem(SIDEBAR_COLLAPSED_KEY, sidebarCollapsed ? '1' : '0')
    } catch {
      // ignore storage errors
    }
  }, [sidebarCollapsed])

  useEffect(() => {
    setMobileMenuOpen(false)
  }, [location.pathname])

  // Prefetch the most frequently visited secondary routes once the main thread is idle
  useEffect(() => {
    if (import.meta.env.MODE === 'test' || typeof window === 'undefined') return
    const prefetch = (): void => {
      void loadRulesPage().catch(() => {})
      void loadSessionsPage().catch(() => {})
      void loadStylesPage().catch(() => {})
    }
    const win = window as Window & {
      requestIdleCallback?: (cb: IdleRequestCallback, opts?: IdleRequestOptions) => number
      cancelIdleCallback?: (id: number) => void
    }
    if (typeof win.requestIdleCallback === 'function') {
      const id = win.requestIdleCallback(prefetch, { timeout: 2500 })
      return () => win.cancelIdleCallback?.(id)
    }
    const timer = globalThis.setTimeout(prefetch, 1800)
    return () => globalThis.clearTimeout(timer)
  }, [])

  if (isSessionDetailRoute || isHtmlEditorRoute) {
    return (
      <>
        <div className="flex h-full min-h-0 flex-col overflow-hidden bg-background text-foreground">
          <Suspense fallback={<RouteFallback fullHeight />}>
            <Routes>
              <Route
                path="/sessions/:id/template-generating"
                element={<TemplateSessionsGeneratingPage />}
              />
              <Route path="/sessions/:id/generating" element={<SessionGeneratingPage />} />
              <Route path="/sessions/:id" element={<SessionDetailPage />} />
              <Route path="/edit-html/:id" element={<EditHtmlPage />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </Suspense>
        </div>
        <AppToaster />
      </>
    )
  }

  return (
    <>
      <div className="flex h-full min-h-0 overflow-hidden bg-background text-foreground">
        {/* Desktop Collapsible Left Sidebar */}
        <aside
          className={cn(
            'hidden min-h-0 shrink-0 flex-col border-r border-border/80 bg-card/85 transition-[width] duration-200 md:flex',
            sidebarCollapsed ? 'w-[64px]' : 'w-[224px]'
          )}
        >
          <Sidebar
            collapsed={sidebarCollapsed}
            onToggleCollapse={() => setSidebarCollapsed((prev) => !prev)}
          />
        </aside>

        {/* Mobile Drawer Sidebar */}
        {mobileMenuOpen && (
          <div className="fixed inset-0 z-50 flex md:hidden">
            <div
              className="fixed inset-0 bg-[var(--ui-overlay)] backdrop-blur-[2px]"
              onClick={() => setMobileMenuOpen(false)}
            />
            <div className="relative z-10 flex h-full w-[248px] flex-col border-r border-border bg-[var(--ui-surface-solid)] shadow-2xl">
              <Sidebar onNavigate={() => setMobileMenuOpen(false)} />
            </div>
          </div>
        )}

        {/* Main Right Shell */}
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          <TopHeader onOpenMobileMenu={() => setMobileMenuOpen(true)} />

          {isThinkingRoute ? (
            <div className="min-h-0 flex-1 overflow-hidden">
              <Suspense fallback={<RouteFallback fullHeight />}>
                <Routes>
                  <Route path="/thinking" element={<ThinkingDetailPage />} />
                  <Route path="*" element={<Navigate to="/" replace />} />
                </Routes>
              </Suspense>
            </div>
          ) : (
            <ScrollArea className="min-h-0 flex-1">
              <Suspense fallback={<RouteFallback />}>
                <Routes>
                  <Route path="/" element={<HomePage />} />
                  <Route path="/create/session" element={<SessionCreatePage />} />
                  <Route path="/rules" element={<RulesPage />} />
                  <Route path="/sessions" element={<SessionsPage />} />
                  <Route path="/templates" element={<TemplatesPage />} />
                  <Route path="/styles" element={<StylesPage />} />
                  <Route path="/fonts" element={<FontsPage />} />
                  <Route path="/token-usage" element={<TokenUsagePage />} />
                  <Route path="/styles/new" element={<StyleEditorPage />} />
                  <Route path="/styles/:styleId" element={<StyleEditorPage />} />
                  <Route path="/edit-html" element={<EditHtmlListPage />} />
                  <Route path="/settings" element={<SettingsPage />} />
                  <Route path="*" element={<Navigate to="/" replace />} />
                </Routes>
              </Suspense>
            </ScrollArea>
          )}
        </div>
      </div>
      <AppToaster />
    </>
  )
}

export default App

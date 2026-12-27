import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Button } from '../components/ui/Button'
import { Card, CardContent, CardTitle } from '../components/ui/Card'
import { Input } from '../components/ui/Input'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '../components/ui/Dialog'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '../components/ui/Tooltip'
import {
  ArrowUpRight,
  Coins,
  FileArchive,
  FileText,
  FileUp,
  FolderOpen,
  LayoutTemplate,
  MessagesSquare,
  Pencil,
  Plus,
  Search,
  Sparkles,
  Trash2,
  X,
  type LucideIcon
} from 'lucide-react'
import { type Session, useSessionStore, useTemplateStore } from '../store'
import { useToastStore } from '../store'
import { ipc, type GenerateRunStateSnapshot, type HtmlThumbnailTask } from '../lib/ipc'
import { getEditorGate, parseSessionMetadata } from '../lib/sessionMetadata'
import { formatSessionTokenCount } from '../lib/session-token-format'
import { useT } from '../i18n'
import { SaveTemplateDialog } from '../components/templates/SaveTemplateDialog'
import { useThumbnailUpdates } from '../hooks/useThumbnailUpdates'
import { useLiveScaledPreview } from '../hooks/useLiveScaledPreview'
import { useResolvedPreviewUrl } from '../components/presentation-webview/webview-utils'
import dayjs from 'dayjs'
import duration from 'dayjs/plugin/duration'
import { localAssetUrl } from '@shared/local-asset'
import { resolveSessionSlideSize } from '@shared/slide-size'

dayjs.extend(duration)

type ActiveGenerateRun = GenerateRunStateSnapshot & {
  status: 'queued' | 'running'
}

const sessionThumbnailUrl = (filePath: string): string =>
  import.meta.env.MODE === 'test' ? 'about:blank' : localAssetUrl(filePath)

function SessionCoverPreview({
  session,
  thumbnailPath,
  slideSize
}: {
  session: Session
  thumbnailPath: string
  slideSize: { width: number; height: number }
}): React.JSX.Element {
  const [imageError, setImageError] = useState(false)

  const hasLiveHtml =
    Boolean(session.firstPageHtmlPath) &&
    (!thumbnailPath || imageError) &&
    import.meta.env.MODE !== 'test'

  useEffect(() => {
    setImageError(false)
  }, [session.id, thumbnailPath])

  const { containerRef, isVisible, scale, scaledWidth, scaledHeight, offsetX, offsetY } =
    useLiveScaledPreview({
      enabled: hasLiveHtml,
      intrinsicWidth: slideSize.width,
      intrinsicHeight: slideSize.height,
      rootMargin: '180px',
      fit: 'contain'
    })

  const { url: liveUrl } = useResolvedPreviewUrl({
    pageHtmlPath: session.firstPageHtmlPath || undefined,
    sessionId: session.id,
    pageId: session.firstPageId || undefined,
    thumbnail: true,
    bridge: false,
    enabled: hasLiveHtml && isVisible
  })

  const isLandscape = slideSize.width >= slideSize.height
  const aspectLabel =
    slideSize.width === 1600 && slideSize.height === 900
      ? '16:9'
      : slideSize.width === 900 && slideSize.height === 1600
        ? '9:16'
        : `${slideSize.width}×${slideSize.height}`

  if (thumbnailPath && !imageError) {
    return (
      <img
        src={sessionThumbnailUrl(thumbnailPath)}
        loading="lazy"
        alt=""
        aria-hidden="true"
        onError={() => setImageError(true)}
        className={
          isLandscape
            ? 'h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.025]'
            : 'max-h-full max-w-full rounded-sm object-contain shadow-sm transition-transform duration-300 group-hover:scale-[1.025]'
        }
        style={{ aspectRatio: `${slideSize.width}/${slideSize.height}` }}
      />
    )
  }

  if (hasLiveHtml) {
    return (
      <div
        ref={containerRef}
        className="relative h-full w-full overflow-hidden bg-[var(--ui-surface-muted)]/60"
      >
        {liveUrl ? (
          <div
            className="pointer-events-none absolute overflow-hidden bg-white shadow-sm transition-transform duration-300 group-hover:scale-[1.02]"
            style={{
              left: offsetX,
              top: offsetY,
              width: scaledWidth || '100%',
              height: scaledHeight || '100%'
            }}
          >
            <iframe
              src={liveUrl}
              title={session.title}
              sandbox="allow-scripts allow-same-origin"
              tabIndex={-1}
              className="pointer-events-none absolute left-0 top-0 origin-top-left border-0 bg-white"
              style={{
                width: slideSize.width,
                height: slideSize.height,
                transform: `scale(${scale})`
              }}
            />
          </div>
        ) : (
          <MinimalSessionCover title={session.title} aspectLabel={aspectLabel} />
        )}
      </div>
    )
  }

  return <MinimalSessionCover title={session.title} aspectLabel={aspectLabel} />
}

function MinimalSessionCover({
  title,
  aspectLabel
}: {
  title: string
  aspectLabel: string
}): React.JSX.Element {
  return (
    <div
      data-session-minimal-cover
      className="amy-dot-canvas relative flex h-full w-full flex-col justify-between overflow-hidden p-5 text-left"
    >
      <div className="flex items-center justify-end gap-2">
        <span className="rounded-full border border-border/75 bg-[var(--ui-surface-elevated)]/85 px-2 py-0.5 font-mono text-[10px] font-medium text-muted-foreground">
          {aspectLabel}
        </span>
      </div>
      <div className="my-auto py-1">
        <span className="mb-2 block h-1 w-7 rounded-full bg-primary/45" />
        <p className="organic-serif line-clamp-2 text-[15px] font-semibold leading-snug tracking-[-0.01em] text-foreground/85">
          {title}
        </p>
      </div>
      <div className="flex items-center gap-1.5 opacity-55">
        <span className="h-1 w-12 rounded-full bg-foreground/20" />
        <span className="h-1 w-6 rounded-full bg-foreground/12" />
      </div>
    </div>
  )
}

const getSourceTag = (
  session: Session,
  labels: {
    pptx: string
    sessionFile: string
    saveAsNew: string
    document: string
    ai: string
    thinking: string
    template: string
  }
): { label: string; Icon: LucideIcon; className: string; iconClassName: string } => {
  const metadata = parseSessionMetadata(session.metadata)
  const source = typeof metadata.source === 'string' ? metadata.source : ''
  if (source === 'session-save-as-new') {
    return {
      label: labels.saveAsNew,
      Icon: FileArchive,
      className: 'border-border bg-[var(--ui-feature-surface-1)] text-foreground',
      iconClassName: 'text-[var(--ui-feature-accent-1)]'
    }
  }
  if (
    source === 'template' ||
    source === 'template-direct-edit' ||
    session.model === 'template-direct-edit'
  ) {
    return {
      label: labels.template,
      Icon: LayoutTemplate,
      className: 'border-border bg-[var(--ui-feature-surface-2)] text-foreground',
      iconClassName: 'text-[var(--ui-feature-accent-2)]'
    }
  }
  if (source === 'session-file-import' || session.model === 'session-file-import') {
    return {
      label: labels.sessionFile,
      Icon: FileArchive,
      className: 'border-border bg-[var(--ui-feature-surface-4)] text-foreground',
      iconClassName: 'text-[var(--ui-feature-accent-4)]'
    }
  }
  if (
    source === 'pptx-import' ||
    session.provider === 'import' ||
    session.model === 'pptx-import'
  ) {
    return {
      label: labels.pptx,
      Icon: FileUp,
      className: 'border-border bg-[var(--ui-feature-surface-3)] text-foreground',
      iconClassName: 'text-[var(--ui-feature-accent-3)]'
    }
  }
  if (source === 'thinking') {
    return {
      label: labels.thinking,
      Icon: MessagesSquare,
      className: 'border-border bg-[var(--ui-feature-surface-1)] text-foreground',
      iconClassName: 'text-[var(--ui-feature-accent-1)]'
    }
  }
  if (session.referenceDocumentPath || session.reference_document_path) {
    return {
      label: labels.document,
      Icon: FileText,
      className: 'border-border bg-[var(--ui-feature-surface-2)] text-foreground',
      iconClassName: 'text-[var(--ui-feature-accent-2)]'
    }
  }
  return {
    label: labels.ai,
    Icon: Sparkles,
    className: 'border-border bg-[var(--ui-feature-surface-4)] text-foreground',
    iconClassName: 'text-[var(--ui-feature-accent-4)]'
  }
}

export function SessionsPage(): React.JSX.Element {
  const navigate = useNavigate()
  const { sessions, fetchSessions, deleteSession, updateSessionTitle, importSessionFile } =
    useSessionStore()
  const { createTemplateFromSession } = useTemplateStore()
  const { success, error } = useToastStore()
  const t = useT()
  const [renameSession, setRenameSession] = useState<Session | null>(null)
  const [renameTitle, setRenameTitle] = useState('')
  const [renaming, setRenaming] = useState(false)
  const [deleteSessionTarget, setDeleteSessionTarget] = useState<Session | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [importingSession, setImportingSession] = useState(false)
  const [saveTemplateTarget, setSaveTemplateTarget] = useState<Session | null>(null)
  const [savingTemplate, setSavingTemplate] = useState(false)
  const [activeRuns, setActiveRuns] = useState<Record<string, ActiveGenerateRun>>({})
  const [thumbnailPaths, setThumbnailPaths] = useState<Record<string, string>>({})
  const [searchQuery, setSearchQuery] = useState('')
  const [searchOpen, setSearchOpen] = useState(false)
  const searchInputRef = useRef<HTMLInputElement | null>(null)

  useEffect(() => {
    void fetchSessions()
  }, [fetchSessions])

  useEffect(() => {
    if (!searchOpen) return
    searchInputRef.current?.focus()
  }, [searchOpen])

  useEffect(() => {
    let mounted = true
    void Promise.all([
      ipc.listActiveGenerateRuns(),
      ipc.listActivePageEditRuns(),
      ipc.listActivePageBeautifyRuns(),
      ipc.listActiveDeckEditRuns()
    ])
      .then(([generationRuns, pageEditRuns, pageBeautifyRuns, deckEditRuns]) => {
        if (!mounted) return
        setActiveRuns(
          Object.fromEntries(
            [...generationRuns, ...pageEditRuns, ...pageBeautifyRuns, ...deckEditRuns]
              .filter(
                (run): run is ActiveGenerateRun =>
                  run.status === 'queued' || run.status === 'running'
              )
              .map((run) => [run.sessionId, run])
          )
        )
      })
      .catch(() => {})

    const unsubscribe = ipc.onGenerateChunk((chunk) => {
      const sessionId = chunk.payload.sessionId
      if (!sessionId) return
      if (
        chunk.type === 'run_completed' ||
        chunk.type === 'run_paused' ||
        chunk.type === 'run_error'
      ) {
        void fetchSessions()
      }
      setActiveRuns((prev) => {
        if (
          chunk.type === 'run_completed' ||
          chunk.type === 'run_paused' ||
          chunk.type === 'run_error'
        ) {
          const previous = prev[sessionId]
          if (!previous || previous.runId !== chunk.payload.runId) return prev
          const next = { ...prev }
          delete next[sessionId]
          return next
        }
        const previous = prev[sessionId]
        if (previous?.runId && previous.runId !== chunk.payload.runId) return prev
        const stage = 'stage' in chunk.payload ? chunk.payload.stage : ''
        const completedPageCount =
          'completedPageCount' in chunk.payload &&
          typeof chunk.payload.completedPageCount === 'number'
            ? chunk.payload.completedPageCount
            : previous?.completedPageCount || 0
        const failedPageCount =
          'failedPageCount' in chunk.payload && typeof chunk.payload.failedPageCount === 'number'
            ? chunk.payload.failedPageCount
            : previous?.failedPageCount || 0
        return {
          ...prev,
          [sessionId]: {
            sessionId,
            runId: chunk.payload.runId,
            status: stage === 'queued' ? 'queued' : 'running',
            hasActiveRun: true,
            progress:
              'progress' in chunk.payload && typeof chunk.payload.progress === 'number'
                ? Math.max(0, Math.min(90, Math.floor(chunk.payload.progress)))
                : previous?.progress || 0,
            totalPages:
              'totalPages' in chunk.payload && typeof chunk.payload.totalPages === 'number'
                ? Math.max(1, Math.floor(chunk.payload.totalPages))
                : previous?.totalPages || 1,
            events: previous?.events || [],
            error: null,
            startedAt: previous?.startedAt || Date.now(),
            updatedAt: Date.now(),
            kind:
              chunk.payload.activityKind === 'page-edit'
                ? 'page-edit'
                : chunk.payload.activityKind === 'deck-edit'
                  ? 'deck-edit'
                  : chunk.payload.activityKind === 'page-beautify'
                    ? 'page-beautify'
                    : chunk.payload.activityKind === 'addPage'
                      ? 'add-page'
                      : chunk.payload.activityKind === 'single-page-retry'
                        ? 'single-page-retry'
                        : previous?.kind,
            completedPageCount,
            failedPageCount
          }
        }
      })
    })

    return () => {
      mounted = false
      unsubscribe?.()
    }
  }, [fetchSessions])

  const sortedSessions = sessions
  const filteredSessions = useMemo(() => {
    const query = searchQuery.trim().toLocaleLowerCase()
    if (!query) return sortedSessions
    return sortedSessions.filter((session) => session.title.toLocaleLowerCase().includes(query))
  }, [searchQuery, sortedSessions])
  const applyThumbnail = useCallback((task: HtmlThumbnailTask): void => {
    if (task.variant !== 'first-page' || !task.thumbnailPath) return
    setThumbnailPaths((current) => ({ ...current, [task.resourceId]: task.thumbnailPath! }))
  }, [])

  useThumbnailUpdates('session', applyThumbnail)
  const canEnterEditor = (session: {
    id: string
    status: string
    metadata: string | null
    page_count: number | null
  }): boolean => getEditorGate(session).canEdit

  const getSessionRoute = (session: {
    id: string
    status: string
    metadata: string | null
    page_count: number | null
  }): string => {
    const activeRun = activeRuns[session.id]
    const metadata = parseSessionMetadata(session.metadata)
    if (activeRun) {
      if (
        (activeRun.kind === 'edit' ||
          activeRun.kind === 'page-edit' ||
          activeRun.kind === 'deck-edit' ||
          activeRun.kind === 'add-page' ||
          activeRun.kind === 'single-page-retry') &&
        canEnterEditor(session)
      ) {
        return `/sessions/${session.id}`
      }
      return activeRun.kind === 'template' || metadata.source === 'template'
        ? `/sessions/${session.id}/template-generating`
        : `/sessions/${session.id}/generating`
    }
    if (canEnterEditor(session)) return `/sessions/${session.id}`
    return metadata.source === 'template'
      ? `/sessions/${session.id}/template-generating`
      : `/sessions/${session.id}/generating`
  }

  const openRenameDialog = (session: Session): void => {
    setRenameSession(session)
    setRenameTitle(session.title)
  }

  const closeRenameDialog = (): void => {
    if (renaming) return
    setRenameSession(null)
    setRenameTitle('')
  }

  const handleRenameSubmit = async (): Promise<void> => {
    if (!renameSession) return
    const title = renameTitle.trim()
    if (!title) {
      error(t('sessions.titleEmpty'))
      return
    }
    if (title.length > 120) {
      error(t('sessions.titleTooLong'), { description: t('sessions.titleTooLongDescription') })
      return
    }
    setRenaming(true)
    try {
      await updateSessionTitle({ sessionId: renameSession.id, title })
      success(t('sessions.titleUpdated'))
      setRenameSession(null)
      setRenameTitle('')
    } catch (err) {
      error(t('sessions.renameFailed'), {
        description: err instanceof Error ? err.message : t('common.retryLater')
      })
    } finally {
      setRenaming(false)
    }
  }

  const closeDeleteDialog = (): void => {
    if (deleting) return
    setDeleteSessionTarget(null)
  }

  const handleDeleteSession = async (): Promise<void> => {
    if (!deleteSessionTarget) return
    setDeleting(true)
    try {
      await deleteSession(deleteSessionTarget.id)
      success(t('sessions.deleted'))
      setDeleteSessionTarget(null)
    } catch (err) {
      error(t('sessions.deleteFailed'), {
        description: err instanceof Error ? err.message : t('common.retryLater')
      })
    } finally {
      setDeleting(false)
    }
  }

  const handleImportSessionFile = async (): Promise<void> => {
    setImportingSession(true)
    try {
      const result = await importSessionFile()
      if (result.cancelled) return
      success(t('sessions.importDone'), {
        description: t('sessions.importedDescription', {
          title: result.title || t('sessions.importedFallbackTitle'),
          pageCount: result.pageCount || 0
        })
      })
    } catch (err) {
      error(t('sessions.importFailed'), {
        description: err instanceof Error ? err.message : t('common.retryLater')
      })
    } finally {
      setImportingSession(false)
    }
  }

  const handleSaveTemplate = async (payload: {
    name: string
    description: string
    tags: string[]
  }): Promise<void> => {
    if (!saveTemplateTarget || savingTemplate) return
    setSavingTemplate(true)
    try {
      await createTemplateFromSession({
        sessionId: saveTemplateTarget.id,
        ...payload
      })
      success(t('sessionDetail.templateSaved'), {
        action: {
          label: t('sessionDetail.viewTemplates'),
          onClick: () => navigate('/templates')
        }
      })
      setSaveTemplateTarget(null)
    } catch (err) {
      error(t('sessionDetail.templateSaveFailed'), {
        description: err instanceof Error ? err.message : t('common.retryLater')
      })
    } finally {
      setSavingTemplate(false)
    }
  }

  return (
    <div className="mx-auto w-full max-w-6xl px-5 py-7 sm:px-8">
      <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-center gap-2.5">
          <h1 className="organic-serif text-[28px] font-bold leading-none tracking-[-0.02em] text-foreground sm:text-[32px]">
            {t('sessions.title')}
          </h1>
          {sessions.length > 0 && (
            <span className="rounded-full border border-border/75 bg-[var(--ui-surface-muted)] px-2.5 py-0.5 text-xs font-semibold text-muted-foreground">
              {sessions.length}
            </span>
          )}
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2 sm:justify-end">
          {sessions.length > 0 ? (
            searchOpen || searchQuery ? (
              <div className="relative w-full sm:w-64">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                <Input
                  ref={searchInputRef}
                  type="search"
                  value={searchQuery}
                  placeholder={t('sessions.searchPlaceholder')}
                  className="h-9 rounded-full pl-9 pr-9 text-xs"
                  onChange={(event) => setSearchQuery(event.target.value)}
                  onBlur={() => {
                    if (!searchQuery.trim()) setSearchOpen(false)
                  }}
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  aria-label={t('sessions.clearSearch')}
                  className="absolute right-1 top-1/2 h-7 w-7 -translate-y-1/2 rounded-full p-0 text-muted-foreground hover:text-foreground"
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => {
                    setSearchQuery('')
                    setSearchOpen(false)
                  }}
                >
                  <X className="h-3.5 w-3.5" />
                </Button>
              </div>
            ) : (
              <TooltipProvider delayDuration={180}>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-9 w-9 rounded-full p-0"
                      aria-label={t('sessions.searchButton')}
                      onClick={() => setSearchOpen(true)}
                    >
                      <Search className="h-4 w-4" />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent side="bottom" align="end">
                    {t('sessions.searchButton')}
                  </TooltipContent>
                </Tooltip>
              </TooltipProvider>
            )
          ) : null}
          <TooltipProvider delayDuration={180}>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  size="sm"
                  variant="outline"
                  className="h-9 rounded-full px-4 text-xs"
                  onClick={() => void handleImportSessionFile()}
                  disabled={importingSession}
                >
                  <FileArchive className="mr-1.5 h-3.5 w-3.5" />
                  {importingSession ? t('sessions.importing') : t('sessions.importSessionFile')}
                </Button>
              </TooltipTrigger>
              <TooltipContent side="bottom" align="end" className="whitespace-pre-line">
                {t('sessions.importSessionFileTooltip')}
              </TooltipContent>
            </Tooltip>
          </TooltipProvider>
          <Button
            size="sm"
            className="h-9 rounded-full px-4 text-xs font-semibold"
            onClick={() => navigate('/')}
          >
            <Plus className="mr-1.5 h-3.5 w-3.5" />
            {t('sessions.newSession')}
          </Button>
        </div>
      </div>

      {sessions.length === 0 ? (
        <section className="flex min-h-[calc(100vh-220px)] items-center justify-center px-4 py-12">
          <div className="flex w-full max-w-[460px] flex-col items-center text-center">
            <div className="mb-6 flex h-16 w-16 items-center justify-center rounded-2xl border border-border/80 bg-accent/70 text-primary">
              <FolderOpen className="h-7 w-7" />
            </div>
            <h3 className="text-xl font-semibold text-foreground">{t('sessions.emptyTitle')}</h3>
            <p className="mt-2 text-sm leading-6 text-muted-foreground">
              {t('sessions.emptyDescription')}
            </p>
            <Button className="mt-6 h-10 rounded-full px-6" onClick={() => navigate('/')}>
              <Plus className="mr-1.5 h-4 w-4" />
              {t('sessions.newSession')}
            </Button>
          </div>
        </section>
      ) : filteredSessions.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-12 text-center">
            <Search className="mb-4 h-10 w-10 text-muted-foreground" />
            <h3 className="mb-2 text-lg font-medium">{t('sessions.noSearchResultsTitle')}</h3>
            <p className="text-muted-foreground">{t('sessions.noSearchResultsDescription')}</p>
          </CardContent>
        </Card>
      ) : (
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {filteredSessions.map((session) => {
            const editorGate = getEditorGate(session)
            const activeRun = activeRuns[session.id]
            const displayGeneratedCount = activeRun
              ? Math.max(editorGate.generatedCount, activeRun.completedPageCount || 0)
              : editorGate.generatedCount
            const displayFailedCount = activeRun
              ? activeRun.failedPageCount || 0
              : editorGate.failedCount
            const displayTotalCount = activeRun
              ? Math.max(
                  editorGate.totalCount,
                  activeRun.totalPages,
                  displayGeneratedCount + displayFailedCount
                )
              : editorGate.totalCount
            const hasCompletedPages = editorGate.generatedCount > 0
            const isFullyComplete =
              canEnterEditor(session) &&
              editorGate.generatedCount >= editorGate.totalCount &&
              editorGate.failedCount === 0
            const isPartialComplete = !isFullyComplete && canEnterEditor(session)
            const isContinuable = !isFullyComplete && !isPartialComplete && hasCompletedPages
            const statusText = activeRun
              ? activeRun.status === 'queued'
                ? t('sessions.statusQueued')
                : activeRun.progress > 0
                  ? t('sessions.statusGeneratingProgress', { progress: activeRun.progress })
                  : t('sessions.statusGenerating')
              : isFullyComplete
                ? t('sessions.statusComplete')
                : isPartialComplete
                  ? t('sessions.statusPartialComplete')
                  : isContinuable
                    ? t('sessions.statusContinuable')
                    : t('sessions.statusRegenerate')
            const actionText = activeRun
              ? t('sessions.actionViewProgress')
              : isFullyComplete || isPartialComplete
                ? t('sessions.actionEnter')
                : isContinuable
                  ? t('sessions.actionContinue')
                  : t('sessions.actionRegenerate')
            const sourceTag = getSourceTag(session, {
              pptx: t('sessions.sourcePptx'),
              sessionFile: t('sessions.sourceSessionFile'),
              saveAsNew: t('sessions.sourceSaveAsNew'),
              document: t('sessions.sourceDocument'),
              ai: t('sessions.sourceAi'),
              thinking: t('sessions.sourceThinking'),
              template: t('sessions.sourceTemplate')
            })
            const SourceIcon = sourceTag.Icon
            const thumbnailPath = thumbnailPaths[session.id] || session.thumbnailPath || ''
            const slideSize = resolveSessionSlideSize(session)
            const statusDotClass = activeRun
              ? 'bg-info'
              : isFullyComplete
                ? 'bg-success'
                : isPartialComplete || isContinuable
                  ? 'bg-primary'
                  : 'bg-destructive'
            const durationText = session.generation_duration_sec
              ? (() => {
                  const d = dayjs.duration(session.generation_duration_sec!, 'second')
                  const m = Math.floor(d.asMinutes())
                  const s = d.seconds()
                  return m > 0 ? `${m}m ${s}s` : `${s}s`
                })()
              : null
            return (
              <Card
                key={session.id}
                data-session-card-id={session.id}
                className="group flex h-full cursor-pointer flex-col overflow-hidden rounded-2xl border border-border/75 bg-[var(--ui-surface-elevated)] shadow-[0_1px_2px_rgb(var(--ui-shadow-color)/0.04),0_6px_18px_-6px_rgb(var(--ui-shadow-color)/0.07)] transition-all duration-200 hover:-translate-y-1 hover:border-[var(--ui-border-strong)] hover:shadow-[0_16px_34px_-10px_rgb(var(--ui-shadow-color)/0.14)]"
                title={isPartialComplete ? t('sessions.statusPartialCompleteTip') : undefined}
                onClick={() => navigate(getSessionRoute(session))}
              >
                {/* Crisp 16:9 Presentation Cover Stage */}
                <div
                  className="relative flex aspect-video w-full shrink-0 items-center justify-center overflow-hidden border-b border-border/45 bg-[var(--ui-surface-muted)]/55"
                  data-session-thumbnail-frame
                >
                  <SessionCoverPreview
                    session={session}
                    thumbnailPath={thumbnailPath}
                    slideSize={slideSize}
                  />

                  {/* Subtle floating status pill */}
                  <span className="absolute left-2.5 top-2.5 inline-flex items-center gap-1.5 rounded-full border border-black/[0.06] bg-[var(--ui-surface-elevated)]/90 px-2.5 py-0.5 text-[10.5px] font-semibold text-foreground shadow-sm backdrop-blur-md">
                    <span className={`h-1.5 w-1.5 rounded-full ${statusDotClass}`} />
                    {statusText}
                  </span>

                  {/* Subtle hover affordance */}
                  <div className="pointer-events-none absolute inset-0 flex items-end justify-end bg-gradient-to-t from-black/45 via-transparent to-transparent p-3 opacity-0 transition-opacity duration-200 group-hover:opacity-100">
                    <span className="inline-flex items-center gap-1 rounded-full bg-white/95 px-3 py-1 text-[11px] font-semibold text-neutral-900 shadow-sm backdrop-blur-md">
                      {actionText}
                      <ArrowUpRight className="h-3 w-3" />
                    </span>
                  </div>
                </div>

                {/* Crisp Editorial Body */}
                <div className="flex min-w-0 flex-1 flex-col p-4 pb-3">
                  <CardTitle className="line-clamp-2 min-h-[2.6rem] text-[14.5px] font-semibold leading-snug text-foreground">
                    {session.title}
                  </CardTitle>

                  <div className="mt-2.5 flex flex-wrap items-center gap-x-2.5 gap-y-1.5 text-[11.5px] text-muted-foreground">
                    <span className="inline-flex items-center gap-1 rounded-full border border-border/65 bg-[var(--ui-surface-muted)]/75 px-2 py-0.5 text-[11px] font-medium text-foreground/85">
                      <SourceIcon className={`h-3 w-3 ${sourceTag.iconClassName}`} />
                      {sourceTag.label}
                    </span>
                    <span className="tabular-nums">
                      {t('sessions.pagesCount', {
                        generated: displayGeneratedCount,
                        total: displayTotalCount
                      })}
                    </span>
                    {durationText ? (
                      <>
                        <span className="text-border">·</span>
                        <span className="tabular-nums">{durationText}</span>
                      </>
                    ) : null}
                    <span className="text-border">·</span>
                    <span className="inline-flex items-center gap-1 tabular-nums">
                      <Coins className="h-3 w-3 opacity-70" aria-hidden="true" />
                      {t('sessions.tokensCount', {
                        count: formatSessionTokenCount(session.totalTokens)
                      })}
                    </span>
                    {!isFullyComplete && displayFailedCount > 0 && (
                      <span className="rounded-full bg-[var(--ui-danger-soft)] px-2 py-0.5 text-[10.5px] font-medium text-destructive">
                        {t('sessions.failedCount', { count: displayFailedCount })}
                      </span>
                    )}
                  </div>
                </div>

                {/* Balanced Footer Bar */}
                <div className="flex shrink-0 items-center justify-between gap-2 border-t border-border/50 bg-[var(--ui-surface-solid)]/60 px-4 py-2">
                  <span className="text-[11px] tabular-nums text-muted-foreground/85">
                    {dayjs.unix(session.updated_at).format('YYYY/MM/DD HH:mm')}
                  </span>
                  <div className="flex items-center gap-0.5">
                    <TooltipProvider delayDuration={180}>
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <Button
                            variant="ghost"
                            size="sm"
                            className="h-7 w-7 rounded-full p-0 text-muted-foreground hover:text-foreground"
                            aria-label={t('sessions.editTitleTooltip')}
                            onClick={(e) => {
                              e.stopPropagation()
                              openRenameDialog(session)
                            }}
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </Button>
                        </TooltipTrigger>
                        <TooltipContent side="bottom" align="end">
                          {t('sessions.editTitleTooltip')}
                        </TooltipContent>
                      </Tooltip>
                    </TooltipProvider>
                    <TooltipProvider delayDuration={180}>
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <span
                            className="inline-flex"
                            onClick={(event) => event.stopPropagation()}
                          >
                            <Button
                              variant="ghost"
                              size="sm"
                              className="h-7 w-7 rounded-full p-0 text-muted-foreground hover:text-foreground"
                              aria-label={t('sessions.saveTemplateTooltip')}
                              disabled={editorGate.generatedCount <= 0}
                              onClick={(event) => {
                                event.stopPropagation()
                                setSaveTemplateTarget(session)
                              }}
                            >
                              <LayoutTemplate className="h-3.5 w-3.5" />
                            </Button>
                          </span>
                        </TooltipTrigger>
                        <TooltipContent side="bottom" align="end">
                          {editorGate.generatedCount <= 0
                            ? t('sessions.saveTemplateTooltipDisabled')
                            : t('sessions.saveTemplateTooltip')}
                        </TooltipContent>
                      </Tooltip>
                    </TooltipProvider>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-7 w-7 rounded-full p-0 text-muted-foreground hover:bg-[var(--ui-danger-soft)] hover:text-destructive"
                      aria-label={t('common.delete')}
                      onClick={(e) => {
                        e.stopPropagation()
                        setDeleteSessionTarget(session)
                      }}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>
              </Card>
            )
          })}
        </div>
      )}
      {renameSession ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--ui-overlay)] p-4 backdrop-blur-sm"
          onClick={closeRenameDialog}
        >
          <div
            className="w-full max-w-md rounded-lg border border-border bg-[var(--ui-surface-solid)] p-5 shadow-[0_24px_60px_rgb(var(--ui-shadow-color)/0.28)]"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="mb-4 flex items-start justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-foreground">
                  {t('sessions.editTitle')}
                </h2>
                <p className="mt-1 text-xs text-muted-foreground">
                  {t('sessions.renameDescription')}
                </p>
              </div>
              <Button variant="ghost" size="sm" onClick={closeRenameDialog} disabled={renaming}>
                <X className="h-4 w-4" />
              </Button>
            </div>
            <form
              className="space-y-4"
              onSubmit={(event) => {
                event.preventDefault()
                void handleRenameSubmit()
              }}
            >
              <Input
                autoFocus
                value={renameTitle}
                maxLength={120}
                placeholder={t('sessions.renamePlaceholder')}
                onChange={(event) => setRenameTitle(event.target.value)}
              />
              <div className="flex justify-end gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={closeRenameDialog}
                  disabled={renaming}
                >
                  {t('common.cancel')}
                </Button>
                <Button type="submit" size="sm" disabled={renaming}>
                  {renaming ? t('common.saving') : t('common.save')}
                </Button>
              </div>
            </form>
          </div>
        </div>
      ) : null}
      <Dialog
        open={Boolean(deleteSessionTarget)}
        onOpenChange={(open) => !open && closeDeleteDialog()}
      >
        <DialogContent showClose={false}>
          <DialogHeader>
            <DialogTitle>{t('sessions.deleteConfirmTitle')}</DialogTitle>
            <DialogDescription>
              {t('sessions.deleteConfirmDescription', { title: deleteSessionTarget?.title || '' })}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={closeDeleteDialog}
              disabled={deleting}
            >
              {t('common.cancel')}
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={() => void handleDeleteSession()}
              disabled={deleting}
            >
              {deleting ? t('common.saving') : t('common.delete')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <SaveTemplateDialog
        open={Boolean(saveTemplateTarget)}
        defaultName={saveTemplateTarget?.title || ''}
        saving={savingTemplate}
        onOpenChange={(open) => !open && setSaveTemplateTarget(null)}
        onSubmit={(payload) => void handleSaveTemplate(payload)}
      />
    </div>
  )
}

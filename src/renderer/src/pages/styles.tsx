import { useCallback, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Button } from '../components/ui/Button'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle
} from '../components/ui/AlertDialog'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '../components/ui/Tooltip'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from '../components/ui/DropdownMenu'
import { ipc } from '@renderer/lib/ipc'
import type { StyleListItem } from '@renderer/lib/ipc/types'
import { useStylePreviewStore, useToastStore } from '../store'
import {
  ChevronDown,
  Download,
  FolderOpen,
  Loader2,
  Palette,
  PencilLine,
  Plus,
  Search,
  Sparkles,
  Star,
  Trash2,
  Upload,
  X
} from 'lucide-react'
import { useT } from '../i18n'
import { filterStyleCatalog, useStyleCatalog } from '../hooks/useStyleCatalog'
import { useVisibleItemIds } from '../hooks/useVisibleItemIds'
import { parseStyleCases } from '@renderer/lib/style-case'
import { StyleCaseFilter } from '../components/style/StyleCaseFilter'
import { cn } from '@renderer/lib/utils'
import { localAssetUrl } from '@shared/local-asset'

type StyleSummary = StyleListItem

const MAX_VISIBLE_IFRAMES = 8
const OFFICIAL_STYLE_SKILL_URL =
  'https://github.com/296711867/Amy-PPT/tree/main/resources/skills/amy-ppt-layout'

const stylePreviewUrl = (filePath: string): string =>
  import.meta.env.MODE === 'test' ? 'about:blank' : localAssetUrl(filePath)
const compareStylesByUpdated = (a: StyleSummary, b: StyleSummary): number =>
  (b.updatedAt || 0) - (a.updatedAt || 0) ||
  (b.createdAt || 0) - (a.createdAt || 0) ||
  a.id.localeCompare(b.id)
const compareStylesByFavorite = (a: StyleSummary, b: StyleSummary): number =>
  (b.favoriteAt || 0) - (a.favoriteAt || 0) || compareStylesByUpdated(a, b)

export function StylesPage(): React.JSX.Element {
  const navigate = useNavigate()
  const [importingPackageType, setImportingPackageType] = useState<'zip' | 'directory' | ''>('')
  const [exportingStyleId, setExportingStyleId] = useState('')
  const [selectedStyleCase, setSelectedStyleCase] = useState('')
  const [query, setQuery] = useState('')
  const [favoriteOnly, setFavoriteOnly] = useState(false)
  const [deleteTarget, setDeleteTarget] = useState<StyleSummary | null>(null)
  const [deletingStyleId, setDeletingStyleId] = useState('')
  const { error, info, success, warning } = useToastStore()
  const generatingPreviewStyleId = useStylePreviewStore((state) => state.generatingStyleId)
  const previewCompletionVersion = useStylePreviewStore((state) => state.completionVersion)
  const generatePreview = useStylePreviewStore((state) => state.generatePreview)
  const t = useT()

  const {
    styles,
    reload: loadStyles,
    toggleFavorite: handleToggleFavorite,
    favoriteUpdatingStyleId
  } = useStyleCatalog({
    sort: compareStylesByUpdated,
    refreshKey: previewCompletionVersion,
    onLoadError: (e) => {
      error(t('styles.loadFailed'), {
        description: e instanceof Error ? e.message : t('common.retryLater')
      })
    },
    onFavoriteError: (e) => {
      error(t('styles.favoriteFailed'), {
        description: e instanceof Error ? e.message : t('common.retryLater')
      })
    }
  })

  const favoriteCount = useMemo(
    () => styles.filter((style) => style.favoriteAt != null).length,
    [styles]
  )
  const styleCaseAvailableStyles = useMemo(
    () => filterStyleCatalog(styles, { query, favoriteOnly }),
    [favoriteOnly, query, styles]
  )
  const filteredStyles = useMemo(
    () =>
      filterStyleCatalog(styleCaseAvailableStyles, {
        styleCase: selectedStyleCase,
        favoriteOnly,
        sortWhenFavoriteOnly: compareStylesByFavorite
      }),
    [favoriteOnly, selectedStyleCase, styleCaseAvailableStyles]
  )
  const emptyStylesText =
    favoriteOnly && favoriteCount === 0
      ? t('styles.noFavoriteStyles')
      : t('styles.noMatchingStyles')
  const fallbackStyleIds = useMemo(
    () =>
      new Set(
        filteredStyles
          .filter((style) => !style.thumbnailPath && style.previewPath)
          .map((style) => style.id)
      ),
    [filteredStyles]
  )
  const builtinStyleCount = useMemo(
    () => styles.filter((style) => style.source === 'builtin').length,
    [styles]
  )
  const customStyleCount = useMemo(
    () => styles.filter((style) => style.source === 'custom' || style.source === 'override').length,
    [styles]
  )
  const { visibleIds: visibleFallbackIds, setItemRef } = useVisibleItemIds(
    fallbackStyleIds,
    MAX_VISIBLE_IFRAMES
  )

  const handleDelete = useCallback(async (): Promise<void> => {
    if (!deleteTarget || deletingStyleId) return
    const style = deleteTarget
    setDeletingStyleId(style.id)
    try {
      const result = await ipc.deleteStyle(style.id)
      if (!result.deleted) {
        warning(t('styles.deleteFailed'), { description: t('common.retryLater') })
        return
      }
      info(t('styles.deleted'))
      setDeleteTarget(null)
      await loadStyles()
    } catch (e) {
      error(t('styles.deleteFailed'), {
        description: e instanceof Error ? e.message : t('common.retryLater')
      })
    } finally {
      setDeletingStyleId('')
    }
  }, [deleteTarget, deletingStyleId, error, info, warning, t, loadStyles])

  const handleImportPackage = useCallback(
    async (type: 'zip' | 'directory'): Promise<void> => {
      if (importingPackageType) return
      setImportingPackageType(type)
      try {
        const result =
          type === 'zip'
            ? await ipc.importStylePackageZip()
            : await ipc.importStylePackageDirectory()
        if (result.cancelled) return
        success(t('styles.packageImported'), {
          description:
            result.source === 'override'
              ? t('styleEditor.savedOverride')
              : t('styleEditor.savedCustom')
        })
        await loadStyles()
      } catch (e) {
        error(t('styles.packageImportFailed'), {
          description: e instanceof Error ? e.message : t('common.retryLater')
        })
      } finally {
        setImportingPackageType('')
      }
    },
    [error, importingPackageType, loadStyles, success, t]
  )

  const handleExportPackage = useCallback(
    async (style: StyleSummary): Promise<void> => {
      if (exportingStyleId) return
      setExportingStyleId(style.id)
      try {
        const result = await ipc.exportStylePackageZip({ styleId: style.id })
        if (result.canceled) return
        success(t('styles.packageExported'), {
          description: result.filePath || style.label
        })
      } catch (e) {
        error(t('styles.packageExportFailed'), {
          description: e instanceof Error ? e.message : t('common.retryLater')
        })
      } finally {
        setExportingStyleId('')
      }
    },
    [error, exportingStyleId, success, t]
  )

  const handleGeneratePreview = useCallback(
    async (style: StyleSummary): Promise<void> => {
      try {
        const started = await generatePreview(style.id)
        if (!started) return
        success(t('styles.previewGenerated'), {
          description: style.label
        })
      } catch (e) {
        error(t('styles.previewGenerationFailed'), {
          description: e instanceof Error ? e.message : t('common.retryLater')
        })
      }
    },
    [error, generatePreview, success, t]
  )

  return (
    <TooltipProvider delayDuration={180}>
      <div className="mx-auto w-full max-w-6xl px-5 py-7 sm:px-8">
        <div className="mb-6">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex min-w-0 items-center gap-2.5">
              <h1 className="organic-serif text-[28px] font-bold leading-none tracking-[-0.02em] text-foreground sm:text-[32px]">
                {t('styles.title')}
              </h1>
              <span className="rounded-full border border-primary/15 bg-accent/70 px-2.5 py-0.5 text-xs font-semibold text-primary">
                {styles.length}
              </span>
            </div>
            <div className="flex shrink-0 flex-wrap items-center gap-2 sm:justify-end">
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-9 rounded-full px-4 text-xs"
                    disabled={Boolean(importingPackageType)}
                    title={t('styles.importMenuTooltip')}
                  >
                    <Upload className="mr-1.5 h-3.5 w-3.5" />
                    {importingPackageType ? t('styles.importingPackage') : t('styles.importMenu')}
                    <ChevronDown className="ml-1 h-3.5 w-3.5 opacity-70" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-[300px]">
                  <DropdownMenuItem onSelect={() => navigate('/styles/new')}>
                    <Sparkles className="h-4 w-4" />
                    <div className="flex flex-col">
                      <span className="text-sm font-medium">{t('styles.importParse')}</span>
                      <span className="text-[11px] text-muted-foreground">
                        {t('styles.importParseTooltip')}
                      </span>
                    </div>
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    disabled={Boolean(importingPackageType)}
                    onSelect={() => void handleImportPackage('zip')}
                  >
                    <Upload className="h-4 w-4" />
                    <div className="flex flex-col">
                      <span className="text-sm font-medium">{t('styles.importPackage')}</span>
                      <span className="text-[11px] text-muted-foreground">
                        {t('styles.importPackageTooltip')}
                      </span>
                    </div>
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    disabled={Boolean(importingPackageType)}
                    onSelect={() => void handleImportPackage('directory')}
                  >
                    <FolderOpen className="h-4 w-4" />
                    <div className="flex flex-col">
                      <span className="text-sm font-medium">
                        {t('styles.importPackageDirectory')}
                      </span>
                      <span className="text-[11px] text-muted-foreground">
                        {t('styles.importPackageDirectoryTooltip')}
                      </span>
                    </div>
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <div className="px-2 py-1.5 text-[11px] leading-4 text-muted-foreground">
                    {t('styles.importMenuTooltip')}{' '}
                    <a
                      href={OFFICIAL_STYLE_SKILL_URL}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="font-medium text-primary underline underline-offset-2 hover:text-[var(--ui-action-hover)]"
                    >
                      {t('styles.officialSkillLabel')}
                    </a>
                  </div>
                </DropdownMenuContent>
              </DropdownMenu>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    size="sm"
                    className="h-9 rounded-full px-4 text-xs font-semibold"
                    onClick={() => navigate('/styles/new')}
                  >
                    <Plus className="mr-1.5 h-3.5 w-3.5" />
                    {t('styles.newStyle')}
                  </Button>
                </TooltipTrigger>
                <TooltipContent side="bottom" align="end">
                  {t('styles.newStyleTooltip')}
                </TooltipContent>
              </Tooltip>
            </div>
          </div>
          <p className="mt-2 text-xs leading-5 text-muted-foreground">
            {t('styles.description', {
              builtin: builtinStyleCount,
              custom: customStyleCount
            })}
          </p>
        </div>

        <div className="mb-6 space-y-3">
          <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex h-10 flex-1 items-center gap-2 rounded-full border border-border/80 bg-[var(--ui-surface-elevated)] px-4 shadow-[0_1px_2px_rgb(var(--ui-shadow-color)/0.04)] transition-colors focus-within:border-primary/50">
              <Search className="h-4 w-4 shrink-0 text-muted-foreground" />
              <input
                type="text"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder={t('styles.searchPlaceholder')}
                className="min-w-0 flex-1 bg-transparent text-sm text-foreground outline-none placeholder:text-muted-foreground/80"
              />
              {query ? (
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  className="shrink-0 rounded-full p-0.5 text-muted-foreground transition-colors hover:bg-[var(--ui-hover)] hover:text-foreground"
                  aria-label={t('styles.clearSearch')}
                  title={t('styles.clearSearch')}
                >
                  <X className="h-4 w-4" />
                </button>
              ) : null}
            </div>
            <button
              type="button"
              onClick={() => setFavoriteOnly((current) => !current)}
              className={cn(
                'inline-flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-full border px-4 text-xs font-medium shadow-[0_1px_2px_rgb(var(--ui-shadow-color)/0.04)] transition-colors',
                favoriteOnly
                  ? 'border-primary/40 bg-accent/80 font-semibold text-primary'
                  : 'border-border/80 bg-[var(--ui-surface-elevated)] text-muted-foreground hover:border-[var(--ui-border-strong)] hover:bg-[var(--ui-hover)] hover:text-foreground'
              )}
              aria-pressed={favoriteOnly}
            >
              <Star className={cn('h-3.5 w-3.5', favoriteOnly && 'fill-primary text-primary')} />
              {`${t('styles.favoriteStyles')} · ${favoriteCount}`}
            </button>
          </div>
          <StyleCaseFilter
            items={styles}
            availableItems={styleCaseAvailableStyles}
            selected={selectedStyleCase}
            onSelect={setSelectedStyleCase}
            allLabel={t('styles.allStyleCases')}
            title={t('styles.styleCaseFilter')}
          />
        </div>

        <div className="grid grid-cols-[repeat(auto-fill,minmax(280px,1fr))] gap-5">
          {filteredStyles.map((style) => {
            const sourceLabel =
              style.source === 'custom'
                ? t('fonts.schemeCustomTag')
                : style.source === 'override'
                  ? t('fonts.schemeCustomTag')
                  : t('styles.sourceBuiltin')
            return (
            <div
              key={style.id}
              ref={!style.thumbnailPath && style.previewPath ? setItemRef(style.id) : undefined}
              data-style-card-id={style.id}
              className="group overflow-hidden rounded-2xl border border-border/75 bg-[var(--ui-surface-elevated)] text-left shadow-[0_1px_2px_rgb(var(--ui-shadow-color)/0.04),0_6px_18px_-6px_rgb(var(--ui-shadow-color)/0.07)] transition-all duration-200 hover:-translate-y-1 hover:border-[var(--ui-border-strong)] hover:shadow-[0_16px_34px_-10px_rgb(var(--ui-shadow-color)/0.14)]"
            >
              <div className="relative aspect-video overflow-hidden border-b border-border/45 bg-[var(--ui-surface-muted)]">
                {style.thumbnailPath ? (
                  <img
                    src={stylePreviewUrl(style.thumbnailPath)}
                    loading="lazy"
                    alt=""
                    aria-hidden="true"
                    className="absolute inset-0 h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.025]"
                  />
                ) : style.previewPath && visibleFallbackIds.has(style.id) ? (
                  <iframe
                    data-testid="style-preview-iframe"
                    src={stylePreviewUrl(style.previewPath)}
                    sandbox=""
                    tabIndex={-1}
                    className="pointer-events-none absolute left-0 top-0 h-[900px] w-[1600px] origin-top-left border-0 bg-white"
                    style={{ transform: 'scale(0.2)' }}
                    title={`${style.label} preview`}
                  />
                ) : (
                  <div className="flex h-full items-center justify-center text-muted-foreground">
                    {generatingPreviewStyleId === style.id ? (
                      <Loader2 className="h-8 w-8 animate-spin" />
                    ) : (
                      <Palette className="h-8 w-8" />
                    )}
                  </div>
                )}
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      size="sm"
                      variant="outline"
                      className={cn(
                        'absolute left-2.5 top-2.5 z-20 h-8 w-8 rounded-full border-border/70 bg-[var(--ui-surface-elevated)]/92 p-0 text-muted-foreground shadow-sm backdrop-blur-md',
                        style.favoriteAt != null
                          ? 'text-primary opacity-100'
                          : 'opacity-0 group-hover:opacity-100 group-focus-within:opacity-100'
                      )}
                      disabled={favoriteUpdatingStyleId === style.id}
                      onClick={() => void handleToggleFavorite(style)}
                      aria-label={
                        style.favoriteAt != null
                          ? t('styles.unfavoriteStyle')
                          : t('styles.favoriteStyle')
                      }
                      title={
                        style.favoriteAt != null
                          ? t('styles.unfavoriteStyleTooltip')
                          : t('styles.favoriteStyleTooltip')
                      }
                    >
                      {favoriteUpdatingStyleId === style.id ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Star
                          className={cn(
                            'h-3.5 w-3.5',
                            style.favoriteAt != null && 'fill-primary text-primary'
                          )}
                        />
                      )}
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent side="bottom" align="start">
                    {style.favoriteAt != null
                      ? t('styles.unfavoriteStyleTooltip')
                      : t('styles.favoriteStyleTooltip')}
                  </TooltipContent>
                </Tooltip>
                <div className="absolute inset-x-0 top-0 flex items-start justify-end gap-1.5 bg-gradient-to-b from-black/30 to-transparent p-2.5 opacity-0 transition-opacity duration-200 group-hover:opacity-100 group-focus-within:opacity-100">
                  {!style.previewPath && (
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-8 w-8 rounded-full border-border/70 bg-[var(--ui-surface-elevated)]/92 p-0 text-foreground shadow-sm backdrop-blur-md"
                          disabled={Boolean(generatingPreviewStyleId)}
                          onClick={() => void handleGeneratePreview(style)}
                          aria-label={
                            generatingPreviewStyleId === style.id
                              ? t('styles.generatingPreview')
                              : t('styles.generatePreview')
                          }
                          title={
                            generatingPreviewStyleId === style.id
                              ? t('styles.generatingPreview')
                              : t('styles.generatePreviewTooltip')
                          }
                        >
                          {generatingPreviewStyleId === style.id ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Sparkles className="h-3.5 w-3.5" />
                          )}
                        </Button>
                      </TooltipTrigger>
                      <TooltipContent side="bottom" align="end">
                        {generatingPreviewStyleId === style.id
                          ? t('styles.generatingPreview')
                          : t('styles.generatePreviewTooltip')}
                      </TooltipContent>
                    </Tooltip>
                  )}
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-8 w-8 rounded-full border-border/70 bg-[var(--ui-surface-elevated)]/92 p-0 text-foreground shadow-sm backdrop-blur-md"
                        onClick={() => navigate(`/styles/${style.id}`)}
                        aria-label={t('common.edit')}
                        title={t('styles.editTooltip')}
                      >
                        <PencilLine className="h-3.5 w-3.5" />
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent side="bottom" align="end">
                      {t('styles.editTooltip')}
                    </TooltipContent>
                  </Tooltip>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-8 w-8 rounded-full border-border/70 bg-[var(--ui-surface-elevated)]/92 p-0 text-foreground shadow-sm backdrop-blur-md"
                        disabled={exportingStyleId === style.id}
                        onClick={() => void handleExportPackage(style)}
                        aria-label={t('styles.exportPackage')}
                        title={t('styles.exportPackageTooltip')}
                      >
                        {exportingStyleId === style.id ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Download className="h-3.5 w-3.5" />
                        )}
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent side="bottom" align="end">
                      {t('styles.exportPackageTooltip')}
                    </TooltipContent>
                  </Tooltip>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-8 w-8 rounded-full border-border/70 bg-[var(--ui-surface-elevated)]/92 p-0 text-destructive shadow-sm backdrop-blur-md hover:text-[var(--ui-danger-hover)]"
                        onClick={() => setDeleteTarget(style)}
                        aria-label={t('common.delete')}
                        title={t('styles.deleteTooltip')}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent side="bottom" align="end">
                      {t('styles.deleteTooltip')}
                    </TooltipContent>
                  </Tooltip>
                </div>
              </div>
              <div className="p-3.5">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="truncate text-[14px] font-semibold text-foreground">
                      {style.label}
                    </p>
                    <p className="mt-0.5 text-[11px] font-medium text-muted-foreground/85">
                      {style.category} · {sourceLabel}
                    </p>
                  </div>
                </div>
                <p className="mt-1.5 line-clamp-2 min-h-[2.25rem] text-xs leading-[1.45] text-muted-foreground">
                  {style.description || style.id}
                </p>
                {style.styleCase && (
                  <div className="mt-2.5 flex flex-wrap gap-1">
                    {parseStyleCases(style.styleCase).map((styleCase) => (
                      <span
                        key={styleCase}
                        className="rounded-full bg-[var(--ui-surface-muted)]/85 px-2 py-0.5 text-[10.5px] font-medium text-muted-foreground"
                      >
                        {styleCase}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </div>
            )
          })}
        </div>
        {filteredStyles.length === 0 && (
          <div className="rounded-2xl border border-dashed border-border bg-card/40 py-12 text-center text-sm text-muted-foreground">
            {emptyStylesText}
          </div>
        )}
        <AlertDialog
          open={Boolean(deleteTarget)}
          onOpenChange={(open) => {
            if (!open && !deletingStyleId) setDeleteTarget(null)
          }}
        >
          <AlertDialogContent>
            <AlertDialogTitle>{t('styles.deleteConfirmTitle')}</AlertDialogTitle>
            <AlertDialogDescription>
              {t('styles.deleteConfirmDescription', { name: deleteTarget?.label || '' })}
            </AlertDialogDescription>
            <div className="flex justify-end gap-2">
              <AlertDialogCancel disabled={Boolean(deletingStyleId)}>
                {t('common.cancel')}
              </AlertDialogCancel>
              <AlertDialogAction
                disabled={Boolean(deletingStyleId)}
                onClick={(event) => {
                  event.preventDefault()
                  void handleDelete()
                }}
                className="bg-destructive text-destructive-foreground hover:bg-[var(--ui-danger-hover)] disabled:cursor-not-allowed disabled:opacity-65"
              >
                {deletingStyleId ? (
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                ) : (
                  <Trash2 className="mr-2 h-4 w-4" />
                )}
                {t('common.delete')}
              </AlertDialogAction>
            </div>
          </AlertDialogContent>
        </AlertDialog>
      </div>
    </TooltipProvider>
  )
}

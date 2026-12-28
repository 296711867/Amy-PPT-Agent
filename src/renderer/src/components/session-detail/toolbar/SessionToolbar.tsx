import {
  Archive,
  ChevronDown,
  CopyPlus,
  FileDown,
  FileSearch,
  Globe,
  History,
  Home,
  Image as ImageIcon,
  LayoutGrid,
  LayoutTemplate,
  Loader2,
  Monitor,
  MoreHorizontal,
  Package,
  Palette,
  PencilLine,
  Presentation,
  Rows3,
  ShieldCheck,
  Video
} from 'lucide-react'
import { Link } from 'react-router-dom'
import { cn } from '@renderer/lib/utils'
import { useSessionDetailRuntimeStore, useSessionDetailUiStore } from '@renderer/store'
import { Button } from '../../ui/Button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from '../../ui/DropdownMenu'
import { Tooltip, TooltipContent, TooltipTrigger } from '../../ui/Tooltip'
import { useLang } from '@renderer/i18n'
import { SaveTemplateDialog } from '../../templates/SaveTemplateDialog'
import { SaveAsNewSessionDialog } from './SaveAsNewSessionDialog'
import { useSessionToolbarController } from './useSessionToolbarController'

const btnClass =
  'h-8 rounded-full border border-border/80 bg-[var(--ui-surface-elevated)] px-3 text-xs font-medium text-foreground shadow-[0_1px_2px_rgb(var(--ui-shadow-color)/0.04)] hover:border-[var(--ui-border-strong)] hover:bg-[var(--ui-hover)]'
const iconClass = 'mr-1.5 h-3.5 w-3.5'
const dropIconClass = 'mr-2 h-3.5 w-3.5 text-muted-foreground'

export function SessionToolbar({
  sessionId,
  isSavingEdits
}: {
  sessionId: string
  isSavingEdits?: boolean
}): React.JSX.Element {
  const { lang, t } = useLang()
  const {
    hasPages,
    isGenerating,
    historyDisabled,
    selectedPageHasPendingEdits,
    canPreview,
    canRevealFile,
    sessionTitle,
    saveTemplateOpen,
    savingTemplate,
    saveAsNewSessionOpen,
    savingAsNewSession,
    saveAsNewSessionDisabled,
    defaultTemplateName,
    defaultSaveAsNewSessionName,
    setSaveTemplateOpen,
    setSaveAsNewSessionOpen,
    handleSaveTemplate,
    handleSaveAsNewSession,
    exportActions,
    openHistory
  } = useSessionToolbarController(sessionId)

  const ribbonActions = useSessionDetailRuntimeStore((state) => state.workspaceRibbonActions)
  const workspaceTab = useSessionDetailUiStore((state) => state.workspaceTab)
  const setWorkspaceTab = useSessionDetailUiStore((state) => state.setWorkspaceTab)

  const isExportingPdf = useSessionDetailUiStore((state) => state.isExportingPdf)
  const isExportingPng = useSessionDetailUiStore((state) => state.isExportingPng)
  const isExportingLongImage = useSessionDetailUiStore((state) => state.isExportingLongImage)
  const isExportingPptx = useSessionDetailUiStore((state) => state.isExportingPptx)
  const isExportingVideo = useSessionDetailUiStore((state) => state.isExportingVideo)
  const isExportingSlidePack = useSessionDetailUiStore((state) => state.isExportingSlidePack)
  const isExportingSessionZip = useSessionDetailUiStore((state) => state.isExportingSessionZip)
  const isExporting =
    isExportingPdf ||
    isExportingPng ||
    isExportingLongImage ||
    isExportingPptx ||
    isExportingVideo ||
    isExportingSlidePack ||
    isExportingSessionZip

  const exportingAny = isExporting
  const editLocked = selectedPageHasPendingEdits || !!isSavingEdits
  const toolbarActionsDisabled = exportingAny || isGenerating || editLocked
  // Never trap the user on the workbench because of unsaved edits or background generation;
  // only lock navigation away during an active binary export.
  const homeDisabled = exportingAny

  return (
    <>
      <div className="flex h-full w-full items-center justify-between gap-3 px-4">
        {/* Left: Back + Title + Pangmen-style View Switcher */}
        <div className="flex min-w-0 items-center gap-2.5">
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-border/80 bg-[var(--ui-surface-elevated)] text-foreground shadow-[0_1px_2px_rgb(var(--ui-shadow-color)/0.04)] transition-colors hover:border-primary/40 hover:bg-accent/60 hover:text-primary disabled:pointer-events-none disabled:opacity-45"
                onClick={() => ribbonActions?.onBackToSessions()}
                disabled={homeDisabled}
              >
                <Home className="h-3.5 w-3.5" />
              </button>
            </TooltipTrigger>
            <TooltipContent side="bottom">{t('sessionDetail.backToSessions')}</TooltipContent>
          </Tooltip>

          <Tooltip>
            <TooltipTrigger asChild>
              <div className="flex max-w-[230px] shrink-0 items-center gap-2 rounded-full border border-border/65 bg-[var(--ui-surface-elevated)]/90 px-3.5 py-1.5">
                <div className="min-w-0 flex-1 truncate text-xs font-semibold text-foreground">
                  {sessionTitle}
                </div>
              </div>
            </TooltipTrigger>
            <TooltipContent side="bottom" align="start">
              {sessionTitle}
            </TooltipContent>
          </Tooltip>

          {/* Deck-Level View Mode Switcher (Slide Studio / 4-col Grid / Style) */}
          {hasPages && (
            <div className="hidden items-center rounded-full border border-border/75 bg-[var(--ui-surface-muted)]/80 p-0.5 lg:flex">
              <button
                type="button"
                disabled={toolbarActionsDisabled}
                onClick={() => {
                  if (workspaceTab === 'browse' || workspaceTab === 'style') {
                    setWorkspaceTab('preview')
                  }
                }}
                className={cn(
                  'inline-flex h-7 items-center gap-1.5 rounded-full px-3 text-xs font-medium transition-all',
                  workspaceTab !== 'browse' && workspaceTab !== 'style'
                    ? 'bg-[var(--ui-surface-elevated)] font-semibold text-primary shadow-[0_1px_3px_rgb(var(--ui-shadow-color)/0.1)]'
                    : 'text-muted-foreground hover:text-foreground'
                )}
              >
                <PencilLine className="h-3 w-3" />
                {lang === 'en' ? 'Slide View' : '单页视图'}
              </button>
              <button
                type="button"
                disabled={toolbarActionsDisabled}
                onClick={() => setWorkspaceTab('browse')}
                className={cn(
                  'inline-flex h-7 items-center gap-1.5 rounded-full px-3 text-xs font-medium transition-all',
                  workspaceTab === 'browse'
                    ? 'bg-[var(--ui-surface-elevated)] font-semibold text-primary shadow-[0_1px_3px_rgb(var(--ui-shadow-color)/0.1)]'
                    : 'text-muted-foreground hover:text-foreground'
                )}
              >
                <LayoutGrid className="h-3 w-3" />
                {lang === 'en' ? 'Grid' : '网格浏览'}
              </button>
              <button
                type="button"
                disabled={toolbarActionsDisabled}
                onClick={() => setWorkspaceTab('style')}
                className={cn(
                  'inline-flex h-7 items-center gap-1.5 rounded-full px-3 text-xs font-medium transition-all',
                  workspaceTab === 'style'
                    ? 'bg-[var(--ui-surface-elevated)] font-semibold text-primary shadow-[0_1px_3px_rgb(var(--ui-shadow-color)/0.1)]'
                    : 'text-muted-foreground hover:text-foreground'
                )}
              >
                <Palette className="h-3 w-3" />
                {lang === 'en' ? 'Style' : '换风格'}
              </button>
            </div>
          )}
        </div>

        {/* Right: Present + Primary Export + History + More (Unified Rules tucked neatly inside More) */}
        <div className="flex shrink-0 items-center gap-2">
        {/* Export dropdown — primary delivery action */}
        {hasPages && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                type="button"
                size="sm"
                className="h-8 gap-1 rounded-full bg-primary px-3.5 text-xs font-semibold text-primary-foreground shadow-[0_4px_12px_rgb(var(--ui-shadow-color)/0.2)] hover:bg-[var(--ui-action-hover)]"
                disabled={toolbarActionsDisabled}
              >
                {exportingAny ? (
                  <Loader2 className={cn(iconClass, 'animate-spin')} />
                ) : (
                  <FileDown className={iconClass} />
                )}
                {t('sessionDetail.toolbarExport')}
                {!exportingAny && <ChevronDown className="h-3 w-3" />}
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-80">
              <DropdownMenuItem
                disabled={!exportActions.canExportPptx}
                onClick={() => void exportActions.exportPptx()}
              >
                <Presentation className={dropIconClass} />
                {t('sessionDetail.toolbarExportPptxEditable')}
              </DropdownMenuItem>
              <DropdownMenuItem
                className="items-start"
                disabled={!exportActions.canExportPptx}
                onClick={() => void exportActions.exportPptx({ nativeCharts: 'editable' })}
              >
                <Presentation className={cn(dropIconClass, 'mt-0.5')} />
                <span className="flex min-w-0 flex-1 flex-col gap-0.5 whitespace-normal">
                  <span>{t('sessionDetail.toolbarExportPptxNativeCharts')}</span>
                  <span className="text-[11px] leading-snug text-muted-foreground">
                    {t('sessionDetail.toolbarExportPptxNativeChartsDesc')}
                  </span>
                </span>
              </DropdownMenuItem>
              <DropdownMenuItem
                className="items-start"
                disabled={!exportActions.canExportPptx}
                onClick={() => void exportActions.exportPptx({ imageOnly: true })}
              >
                <ImageIcon className={cn(dropIconClass, 'mt-0.5')} />
                <span className="flex min-w-0 flex-1 flex-col gap-0.5 whitespace-normal">
                  <span>{t('sessionDetail.toolbarExportPptxImageOnly')}</span>
                </span>
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={() => void exportActions.exportPng()}>
                <ImageIcon className={dropIconClass} />
                {t('sessionDetail.toolbarExportPng')}
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => void exportActions.exportLongImage()}>
                <Rows3 className={dropIconClass} />
                {t('sessionDetail.toolbarExportLongImage')}
              </DropdownMenuItem>
              <DropdownMenuItem
                className="items-start"
                disabled={!exportActions.canExportVideo}
                title={exportActions.videoExportUnavailableReason || undefined}
                onClick={() => void exportActions.exportVideo()}
              >
                <Video className={dropIconClass} />
                <span className="flex min-w-0 flex-1 flex-col gap-0.5 whitespace-normal">
                  <span>{t('sessionDetail.toolbarExportVideo')}</span>
                  {!exportActions.canExportVideo && exportActions.videoExportUnavailableReason && (
                    <span className="text-[11px] leading-snug text-muted-foreground">
                      {exportActions.videoExportUnavailableReason}
                    </span>
                  )}
                </span>
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => void exportActions.exportPdf()}>
                <FileDown className={dropIconClass} />
                {t('sessionDetail.toolbarExportPdf')}
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                className="items-start"
                onClick={() => void exportActions.exportSlidePack()}
              >
                <Package className={cn(dropIconClass, 'mt-0.5')} />
                <span className="flex min-w-0 flex-1 flex-col gap-0.5 whitespace-normal">
                  <span>{t('sessionDetail.toolbarExportSlidePack')}</span>
                  <span className="text-[11px] leading-snug text-muted-foreground">
                    {t('sessionDetail.toolbarExportSlidePackDesc')}
                  </span>
                </span>
              </DropdownMenuItem>
              <DropdownMenuItem
                className="items-start"
                onClick={() => void exportActions.exportSessionZip()}
              >
                <Archive className={cn(dropIconClass, 'mt-0.5')} />
                <span className="flex min-w-0 flex-1 flex-col gap-0.5 whitespace-normal">
                  <span>{t('sessionDetail.toolbarExportSessionZip')}</span>
                  <span className="text-[11px] leading-snug text-muted-foreground">
                    {t('sessionDetail.toolbarExportSessionZipDesc')}
                  </span>
                </span>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}

        {/* Browse */}
        {canPreview && (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className={btnClass}
                onClick={() => void exportActions.openProjectPreview()}
                disabled={toolbarActionsDisabled}
              >
                <Globe className={iconClass} />
                {t('sessionDetail.preview')}
              </Button>
            </TooltipTrigger>
            <TooltipContent side="bottom" align="start">
              {t('sessionDetail.previewTooltip')}
            </TooltipContent>
          </Tooltip>
        )}

        {/* Present */}
        {hasPages && (
          <Tooltip>
            <TooltipTrigger asChild>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className={btnClass}
                  onClick={() => void exportActions.openPresentation()}
                  disabled={toolbarActionsDisabled}
                >
                  <Monitor className={iconClass} />
                  {t('sessionDetail.present')}
                </Button>
            </TooltipTrigger>
            <TooltipContent side="bottom" align="start">
              {t('sessionDetail.presentTooltip')}
            </TooltipContent>
          </Tooltip>
        )}

        {/* Version History */}
        {hasPages && (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className={btnClass}
                onClick={openHistory}
                disabled={historyDisabled || exportingAny}
              >
                <History className={iconClass} />
                {t('sessionDetail.history')}
              </Button>
            </TooltipTrigger>
            <TooltipContent side="bottom" align="start">
              {t('sessionDetail.historyTooltip')}
            </TooltipContent>
          </Tooltip>
        )}

        {/* More dropdown */}
        {hasPages && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className={cn(btnClass, 'px-2')}
                disabled={toolbarActionsDisabled}
              >
                <MoreHorizontal className="h-3.5 w-3.5" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="min-w-[12rem]">
              <DropdownMenuItem asChild>
                <Link to="/rules" className="flex items-center">
                  <ShieldCheck className={dropIconClass} />
                  {lang === 'en' ? 'Unified Rules' : '统一创作规则'}
                </Link>
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                disabled={saveAsNewSessionDisabled || editLocked}
                onClick={() => setSaveAsNewSessionOpen(true)}
              >
                {savingAsNewSession ? (
                  <Loader2 className={cn(dropIconClass, 'animate-spin')} />
                ) : (
                  <CopyPlus className={dropIconClass} />
                )}
                {t('sessionDetail.saveAsNewSession')}
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                disabled={editLocked || exportingAny || isGenerating}
                onClick={() => setSaveTemplateOpen(true)}
              >
                <LayoutTemplate className={dropIconClass} />
                {t('sessionDetail.saveTemplate')}
              </DropdownMenuItem>
              {canRevealFile && (
                <DropdownMenuItem
                  disabled={editLocked || exportingAny || isGenerating}
                  onClick={() => void exportActions.revealSelectedPageFile()}
                >
                  <FileSearch className={dropIconClass} />
                  {t('sessionDetail.revealFile')}
                </DropdownMenuItem>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
        </div>
      </div>

      <SaveTemplateDialog
        open={saveTemplateOpen}
        defaultName={defaultTemplateName}
        saving={savingTemplate}
        onOpenChange={setSaveTemplateOpen}
        onSubmit={(payload) => void handleSaveTemplate(payload)}
      />
      <SaveAsNewSessionDialog
        open={saveAsNewSessionOpen}
        defaultName={defaultSaveAsNewSessionName}
        saving={savingAsNewSession}
        onOpenChange={setSaveAsNewSessionOpen}
        onSubmit={(payload) => void handleSaveAsNewSession(payload)}
      />
    </>
  )
}

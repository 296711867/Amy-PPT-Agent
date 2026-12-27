import { ChevronDown, Eye, LayoutTemplate, PencilLine, Sparkles, Trash2 } from 'lucide-react'
import { Button } from '../ui/Button'
import { Card, CardContent, CardHeader, CardTitle } from '../ui/Card'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger
} from '../ui/DropdownMenu'
import type { TemplateListItem } from '@renderer/lib/ipc'
import { useT } from '@renderer/i18n'
import dayjs from 'dayjs'
import { localAssetUrl } from '@shared/local-asset'
import { resolveSlideSize } from '@shared/slide-size'

export function TemplateCard({
  template,
  directCreating,
  onUseDirect,
  onUseGenerate,
  onEdit,
  onDelete,
  onPreview
}: {
  template: TemplateListItem
  directCreating?: boolean
  onUseDirect: (template: TemplateListItem) => void
  onUseGenerate: (template: TemplateListItem) => void
  onEdit: (template: TemplateListItem) => void
  onDelete: (template: TemplateListItem) => void
  onPreview: (template: TemplateListItem) => void
}): React.JSX.Element {
  const t = useT()
  const thumbnailUrl = template.thumbnailPath ? localAssetUrl(template.thumbnailPath) : ''
  const slideSize = resolveSlideSize({
    id: template.slideSizeId,
    width: template.slideWidth,
    height: template.slideHeight
  })

  return (
    <Card
      data-template-card-id={template.id}
      className="group overflow-hidden !rounded-2xl border-border/75 transition-all duration-200 ease-out hover:-translate-y-1 hover:border-[var(--ui-border-strong)] hover:shadow-[0_16px_34px_-10px_rgb(var(--ui-shadow-color)/0.14)]"
    >
      <button
        type="button"
        className="relative block w-full overflow-hidden border-b border-border/45 bg-[var(--ui-surface-muted)]/60 text-left"
        style={{ aspectRatio: `${slideSize.width}/${slideSize.height}` }}
        onClick={() => onPreview(template)}
        disabled={!template.previewHtmlPath}
        aria-label={t('common.preview')}
      >
        {thumbnailUrl ? (
          <img
            src={thumbnailUrl}
            loading="lazy"
            alt=""
            aria-hidden="true"
            className="absolute inset-0 h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.025]"
          />
        ) : (
          <div className="amy-dot-canvas absolute inset-0 flex items-center justify-center text-muted-foreground">
            <div className="flex items-center gap-2 rounded-full border border-border/80 bg-[var(--ui-surface-elevated)]/90 px-3.5 py-1.5 text-xs shadow-sm backdrop-blur-sm">
              <LayoutTemplate className="h-3.5 w-3.5 text-primary" />
              <span>{t('templates.thumbnailGenerating')}</span>
            </div>
          </div>
        )}
      </button>
      <CardHeader className="p-4 pb-2">
        <CardTitle className="flex items-start justify-between gap-3 text-[15px]">
          <span className="min-w-0 truncate text-foreground">{template.name}</span>
          <span className="shrink-0 rounded-full border border-border/70 bg-[var(--ui-surface-muted)] px-2.5 py-0.5 text-[11px] font-medium text-muted-foreground">
            {t('templates.pageCount', { count: template.pageCount })}
          </span>
        </CardTitle>
      </CardHeader>
      <CardContent className="p-4 pt-0">
        <p className="line-clamp-2 min-h-[40px] text-xs leading-5 text-muted-foreground">
          {template.description || t('templates.noDescription')}
        </p>
        {template.tags.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-1.5">
            {template.tags.slice(0, 4).map((tag) => (
              <span
                key={tag}
                className="rounded-full bg-[var(--ui-surface-muted)]/85 px-2.5 py-0.5 text-[11px] text-muted-foreground"
              >
                {tag}
              </span>
            ))}
          </div>
        )}
        <div className="mt-4 flex items-center justify-between gap-3 border-t border-border/55 pt-3">
          <span className="min-w-0 truncate text-[11px] tabular-nums text-muted-foreground">
            {dayjs(template.updatedAt).format('YYYY/MM/DD')}
          </span>
          <div className="flex shrink-0 items-center gap-1.5">
            <div className="flex items-center gap-0.5 rounded-full bg-[var(--ui-surface-muted)]/75 p-0.5">
              {template.previewHtmlPath ? (
                <Button
                  size="sm"
                  variant="ghost"
                  className="h-7 w-7 rounded-full p-0 text-muted-foreground hover:text-foreground"
                  onClick={() => onPreview(template)}
                  title={t('common.preview')}
                  aria-label={t('common.preview')}
                >
                  <Eye className="h-3.5 w-3.5" />
                </Button>
              ) : null}
              <Button
                size="sm"
                variant="ghost"
                className="h-7 w-7 rounded-full p-0 text-muted-foreground hover:text-foreground"
                onClick={() => onEdit(template)}
                title={t('common.edit')}
                aria-label={t('common.edit')}
              >
                <PencilLine className="h-3.5 w-3.5" />
              </Button>
              <Button
                size="sm"
                variant="ghost"
                className="h-7 w-7 rounded-full p-0 text-destructive hover:bg-[var(--ui-danger-soft)] hover:text-[var(--ui-danger-hover)]"
                onClick={() => onDelete(template)}
                title={t('common.delete')}
                aria-label={t('common.delete')}
              >
                <Trash2 className="h-3.5 w-3.5" />
              </Button>
            </div>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  size="sm"
                  className="h-8 rounded-full bg-primary px-3.5 text-xs font-semibold text-primary-foreground shadow-none hover:bg-[var(--ui-action-hover)]"
                  disabled={directCreating}
                >
                  <LayoutTemplate className="mr-1.5 h-3.5 w-3.5" />
                  {directCreating ? t('templates.creatingEditable') : t('templates.use')}
                  <ChevronDown className="ml-1 h-3.5 w-3.5" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-44">
                <DropdownMenuItem
                  className="text-xs"
                  onSelect={() => onUseDirect(template)}
                  disabled={directCreating}
                >
                  <PencilLine className="h-3.5 w-3.5" />
                  {t('templates.createEditable')}
                </DropdownMenuItem>
                <DropdownMenuItem
                  className="text-xs"
                  onSelect={() => onUseGenerate(template)}
                  disabled={directCreating}
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  {t('templates.createAndGenerate')}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>
      </CardContent>
    </Card>
  )
}

export function TemplateEmptyState(): React.JSX.Element {
  const t = useT()

  return (
    <section className="flex min-h-[calc(100vh-220px)] items-center justify-center px-4 py-12">
      <div className="flex w-full max-w-[460px] flex-col items-center text-center">
        <div className="mb-6 flex h-16 w-16 items-center justify-center rounded-2xl border border-border/80 bg-accent/70 text-primary">
          <LayoutTemplate className="h-7 w-7" />
        </div>
        <h3 className="text-xl font-semibold text-foreground">{t('templates.emptyTitle')}</h3>
        <p className="mt-2 text-sm leading-6 text-muted-foreground">
          {t('templates.emptyDescription')}
        </p>
        <p className="mt-1 text-xs leading-5 text-muted-foreground">{t('templates.emptyHint')}</p>
      </div>
    </section>
  )
}

import { CheckCircle2, CircleHelp, Pencil, Plus, Trash2 } from 'lucide-react'
import type { ModelConfig } from '../../lib/ipc'
import { Button } from '../ui/Button'
import { Card, CardContent, CardHeader, CardTitle } from '../ui/Card'
import { Popover, PopoverContent, PopoverTrigger } from '../ui/Popover'
import type { SettingsTranslate } from './types'

const MODEL_PROVIDER_LINKS = [
  { label: 'DeepSeek', url: 'https://platform.deepseek.com' },
  { label: 'Moonshot (Kimi)', url: 'https://platform.moonshot.cn' },
  { label: 'GLM (智谱)', url: 'https://open.bigmodel.cn' },
  { label: 'Qwen (通义千问)', url: 'https://bailian.console.aliyun.com/' },
  { label: 'Doubao (豆包)', url: 'https://console.volcengine.com/ark' },
  { label: 'Mimo (小米)', url: 'https://platform.xiaomimimo.com' },
  { label: 'MiniMax', url: 'https://www.minimaxi.com/' },
  { label: 'OpenAI', url: 'https://platform.openai.com' },
  { label: 'Claude (Anthropic)', url: 'https://console.anthropic.com' },
  { label: 'Google Gemini', url: 'https://ai.google.dev' }
]

interface ModelSettingsTabProps {
  activeModelConfig?: ModelConfig
  activatingId: string | null
  deletingId: string | null
  modelConfigs: ModelConfig[]
  t: SettingsTranslate
  onActivate: (id: string) => void
  onCreate: () => void
  onDelete: (config: ModelConfig) => void
  onEdit: (config: ModelConfig) => void
}

export function ModelSettingsTab({
  activeModelConfig,
  activatingId,
  deletingId,
  modelConfigs,
  t,
  onActivate,
  onCreate,
  onDelete,
  onEdit
}: ModelSettingsTabProps): React.JSX.Element {
  return (
    <Card className="mb-4">
      <CardHeader className="flex-row items-center justify-between p-5 pb-3">
        <div>
          <CardTitle className="flex items-center gap-1.5 text-base">
            {t('settings.modelAccess')}
            <Popover>
              <PopoverTrigger asChild>
                <CircleHelp className="h-3.5 w-3.5 cursor-pointer text-muted-foreground/50 transition-colors hover:text-foreground" />
              </PopoverTrigger>
              <PopoverContent
                side="bottom"
                align="start"
                className="w-auto max-w-xs border-border bg-[var(--ui-surface-elevated)] p-3"
              >
                <p className="mb-2 text-[11px] font-semibold text-foreground">
                  {t('settings.modelHelpTitle')}
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {MODEL_PROVIDER_LINKS.map((item) => (
                    <a
                      key={item.url}
                      href={item.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="rounded-md border border-border bg-[var(--ui-surface-muted)] px-2 py-1 text-[11px] text-foreground transition-colors hover:border-[var(--ui-border-strong)] hover:bg-accent hover:text-primary"
                    >
                      {item.label}
                    </a>
                  ))}
                </div>
              </PopoverContent>
            </Popover>
            <a
              href="https://github.com/296711867/Amy-PPT#模型配置"
              target="_blank"
              rel="noopener noreferrer"
              className="ml-1 text-xs font-medium text-primary underline-offset-4 transition-colors hover:underline"
            >
              {t('settings.modelHelpDocs')}
            </a>
          </CardTitle>
          {activeModelConfig && (
            <span className="mt-2 inline-flex max-w-full truncate rounded-full border border-primary/30 bg-accent px-2.5 py-1 text-xs font-medium text-primary">
              {t('settings.currentActiveModel', { name: activeModelConfig.name })}
            </span>
          )}
        </div>
        <Button size="sm" onClick={onCreate}>
          <Plus className="mr-1.5 h-4 w-4" />
          {t('settings.addModel')}
        </Button>
      </CardHeader>
      <CardContent className="space-y-2.5 p-5 pt-0">
        {modelConfigs.length === 0 ? (
          <div className="rounded-lg border border-dashed border-border bg-[var(--ui-surface-muted)]/60 p-6 text-sm text-muted-foreground">
            {t('settings.noModels')}
          </div>
        ) : (
          modelConfigs.map((config) => (
            <div
              key={config.id}
              className={
                config.active
                  ? 'flex flex-col gap-3 rounded-xl border border-primary/45 bg-accent/65 p-3.5 shadow-[inset_3px_0_0_var(--ui-action)] sm:flex-row sm:items-center sm:justify-between'
                  : 'flex flex-col gap-3 rounded-xl border border-border bg-[var(--ui-surface-elevated)]/80 p-3.5 sm:flex-row sm:items-center sm:justify-between'
              }
            >
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  {config.active && <CheckCircle2 className="h-4 w-4 text-primary" />}
                  <p className="font-medium text-foreground">{config.name}</p>
                  <span className="rounded-full bg-[var(--ui-surface-inset)] px-2 py-0.5 text-[11px] uppercase text-muted-foreground">
                    {config.provider}
                  </span>
                </div>
                <p className="mt-1 truncate text-xs text-muted-foreground">{config.model}</p>
                {config.baseUrl && (
                  <p className="mt-0.5 truncate text-xs text-muted-foreground">{config.baseUrl}</p>
                )}
              </div>
              <div className="flex shrink-0 flex-wrap gap-2">
                <Button
                  size="sm"
                  variant={config.active ? 'secondary' : 'outline'}
                  disabled={config.active || activatingId === config.id}
                  onClick={() => onActivate(config.id)}
                >
                  {config.active ? t('settings.activeModel') : t('settings.activateModel')}
                </Button>
                <Button size="sm" variant="ghost" onClick={() => onEdit(config)}>
                  <Pencil className="h-4 w-4" />
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={deletingId === config.id}
                  onClick={() => onDelete(config)}
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>
            </div>
          ))
        )}
      </CardContent>
    </Card>
  )
}

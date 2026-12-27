import type {
  AnimationPreferencesPayload,
  DeckEditScope,
  DesignContract,
  OutlineItem,
  SelectedElementRuntimeContext
} from '@shared/generation'
import type { LayoutRulesProfile } from '@shared/layout-rules'
import type { SlideSizePreset } from '@shared/slide-size'

export interface DeepAgentStreamResult {
  stream: (...args: any[]) => Promise<AsyncIterable<unknown>>
}

/** Immutable session/run input shared by the Agent factory, prompt composers, and tool adapters. */
export interface SessionDeckGenerationContext {
  mode?: 'generate' | 'edit' | 'retry'
  editScope?: DeckEditScope
  provider?: string
  model?: string
  sessionId: string
  projectDir: string
  indexPath: string
  pageFileMap: Record<string, string>
  pageNumbers?: Record<string, number>
  selectPageIds?: string[]
  allowedPageIds?: string[]
  topic: string
  deckTitle: string
  styleId: string | null | undefined
  /** Snapshot of the database styleSkill markdown for this run. */
  styleSkillPrompt?: string
  /** Snapshot of the user-configured global layout profile for this run. */
  layoutRulesPrompt?: string
  /** Structured SSOT layout + anti-habit profile snapshot for static/render hard gates. */
  layoutRules?: LayoutRulesProfile
  styleKey?: string
  styleName?: string
  styleVersion?: string
  slideSize: SlideSizePreset
  appLocale?: 'zh' | 'en'
  animationPreferences?: AnimationPreferencesPayload | null
  userMessage: string
  outlineTitles: string[]
  outlineItems: OutlineItem[]
  sourceDocumentPaths?: string[]
  designContract?: DesignContract
  /** Template generation must inspect the copied template page before rewriting it. */
  templatePageReadRequired?: boolean
  /** Single-source rule mode resolved by the agent factory to keep prompts aligned with exposed skills. */
  layoutRuleSource?: 'inline' | 'skill' | 'template'
  /** Exact skill names mounted into the agent filesystem for this run. */
  exposedSkillNames?: string[]
  // Edit-mode fields (filled when mode=edit)
  selectedPageId?: string
  selectedPageNumber?: number
  selectedSelector?: string
  elementTag?: string
  elementText?: string
  selectedElementContext?: SelectedElementRuntimeContext
  existingPageIds?: string[]
}

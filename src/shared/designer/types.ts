export type UiFamilyId =
  | 'fantasy-dark-gold'
  | 'urban-tech'
  | 'retro-cinema'
  | 'airy-romance'
  | 'pop-cartoon'

export type ArchetypeId =
  | 'A01'
  | 'A02'
  | 'A03'
  | 'A04'
  | 'A05'
  | 'A06'
  | 'A07'
  | 'A08'
  | 'A09'
  | 'A10'
  | 'A11'
  | 'A12'

export type PageRole = 'cover' | 'toc' | 'section' | 'content' | 'character' | 'ending'

export type AssetRole = 'background' | 'hero' | 'logo' | 'avatar' | 'scene' | 'decoration'

export type SlotRole =
  | AssetRole
  | 'title'
  | 'body'
  | 'presenter'
  | 'chapter'
  | 'badge'
  | 'panel'

export type MotifKind = 'star4' | 'diamond' | 'slash' | 'line' | 'roundRect'

export type Box = readonly [x: number, y: number, width: number, height: number]

export type HexColor = `#${string}`

export type QualityGateStatus = 'passed' | 'failed' | 'skipped'

export interface DesignerManifest {
  schemaVersion: 1
  id: string
  displayName: string
  version: string
  domain: string
  summary: string
  canvas: readonly [1600, 900]
  families: UiFamilyId[]
  archetypes: ArchetypeId[]
  promptFiles: string[]
  corpusStats?: {
    sourceDeckCount: number
    uniqueDeckCount: number
    totalSlidesScanned: number
    qualifiedSlidesUsed: number
    quarantinedPiiSlides: number
  }
}

export interface DesignerDna {
  safeMarginPx: number
  fontPx: Record<'cover' | 'title' | 'heading' | 'body' | 'meta', number>
  maxChars: Record<PageRole, number>
  heroWidthRatio: readonly [number, number]
  maxHeroOverlapPx: number
  maxDecorations: number
  medianPicsPerSlide?: number
  designPrinciples: string[]
}

export interface DesignerPolicy {
  version: 1
  logo: { max: 0 | 1; maxWidthRatio: number }
  presenter: { max: 0 | 1 | 2 }
  chapter: { max: 0 | 1 }
  badge: { max: 0 | 1 | 2 | 3 }
  minFontPx: number
}

export interface UiFamilyColors {
  background: HexColor
  surface: HexColor
  text: HexColor
  accent: HexColor
  border: HexColor
  mutedText?: HexColor
  accentText?: HexColor
}

export interface UiFamilyPreset {
  id: UiFamilyId
  label: string
  description: string
  colors: UiFamilyColors
  fonts: {
    title: string
    body: string
    fontSchemeId?: string
  }
  panelOpacity: number
  panelRadiusPx?: number
  motifs: MotifKind[]
  recommendedFor?: string[]
}

export interface ArchetypeSlotSpec {
  id: string
  role: SlotRole
  box: Box
  z: number
  required: boolean
  maxLines?: number
  maxChars?: number
  align?: 'left' | 'center' | 'right'
  fontRole?: 'cover' | 'title' | 'heading' | 'body' | 'meta'
  fit?: 'contain' | 'cover'
  anchor?: 'center' | 'bottom-right' | 'bottom-left' | 'bottom-center' | 'top-left' | 'top-right'
  verticalText?: boolean
}

export interface LayoutArchetypeSpec {
  id: ArchetypeId
  name: string
  description: string
  roles: PageRole[]
  slots: ArchetypeSlotSpec[]
  constraints?: {
    protectText?: boolean
    protectFace?: boolean
    allowHeroPanelOverlap?: boolean
  }
}

export interface IpSkinConfig {
  id: string
  name?: string
  familyId: UiFamilyId
  colors?: Partial<UiFamilyColors>
  fonts?: Partial<UiFamilyPreset['fonts']>
  assetIds: string[]
  watermarkText?: string
}

export interface DesignAssetRecord {
  id: string
  role: AssetRole
  source: 'local' | 'official-web' | 'generated' | 'derived'
  fileName: string
  localPath?: string
  sourceUrl?: string
  sha256: string
  width: number
  height: number
  alpha: boolean
  contentBox: Box
  faceBox?: Box
  rightsStatus: 'authorized' | 'unverified' | 'restricted'
}

export type SlotBinding =
  | { kind: 'text'; value: string }
  | { kind: 'image'; assetId: string }

export interface ComposeDesignerPageInput {
  role: PageRole
  archetypeId: ArchetypeId
  title: string
  contentOutline?: string
  layoutIntent?: string
  visualFormat?: string
  audienceMove?: string
  layoutId?: string
  slots: Record<string, SlotBinding>
}

export interface ComposeDesignerDeckInput {
  designerId: string
  designerVersion?: string
  title: string
  skin: IpSkinConfig
  assets?: DesignAssetRecord[]
  pages: ComposeDesignerPageInput[]
}

export interface DesignerValidationContext {
  designerId?: string
  designerPolicy?: DesignerPolicy
  designerPageRole?: PageRole
  designerSlots?: readonly ArchetypeSlotSpec[]
}

export interface DesignerSkillBundle {
  manifest: DesignerManifest
  dna: DesignerDna
  policy: DesignerPolicy
  skillMarkdown: string
  families: Record<UiFamilyId, UiFamilyPreset>
  archetypes: Record<ArchetypeId, LayoutArchetypeSpec>
  prompts: Record<string, string>
  rootDir: string
}

import type {
  ArchetypeId,
  ArchetypeSlotSpec,
  AssetRole,
  Box,
  ComposeDesignerDeckInput,
  ComposeDesignerPageInput,
  DesignAssetRecord,
  DesignerDna,
  DesignerManifest,
  DesignerPolicy,
  HexColor,
  IpSkinConfig,
  LayoutArchetypeSpec,
  MotifKind,
  PageRole,
  SlotBinding,
  SlotRole,
  UiFamilyId,
  UiFamilyPreset
} from './types'

export const CANVAS_WIDTH = 1600
export const CANVAS_HEIGHT = 900

export const UI_FAMILY_IDS: readonly UiFamilyId[] = [
  'fantasy-dark-gold',
  'urban-tech',
  'retro-cinema',
  'airy-romance',
  'pop-cartoon'
] as const

export const ARCHETYPE_IDS: readonly ArchetypeId[] = [
  'A01',
  'A02',
  'A03',
  'A04',
  'A05',
  'A06',
  'A07',
  'A08',
  'A09',
  'A10',
  'A11',
  'A12'
] as const

export const PAGE_ROLES: readonly PageRole[] = [
  'cover',
  'toc',
  'section',
  'content',
  'character',
  'ending'
] as const

export const ASSET_ROLES: readonly AssetRole[] = [
  'background',
  'hero',
  'logo',
  'avatar',
  'scene',
  'decoration'
] as const

export const SLOT_ROLES: readonly SlotRole[] = [
  ...ASSET_ROLES,
  'title',
  'body',
  'presenter',
  'chapter',
  'badge',
  'panel'
] as const

export const MOTIF_KINDS: readonly MotifKind[] = [
  'star4',
  'diamond',
  'slash',
  'line',
  'roundRect'
] as const

const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/
const SAFE_ID_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/i
const SAFE_FILENAME_RE = /^[a-zA-Z0-9._-]{1,128}\.(?:png|jpe?g|webp|svg)$/i
const SHA256_RE = /^[0-9a-f]{64}$/i

const UI_FAMILY_SET = new Set<string>(UI_FAMILY_IDS)
const ARCHETYPE_SET = new Set<string>(ARCHETYPE_IDS)
const PAGE_ROLE_SET = new Set<string>(PAGE_ROLES)
const ASSET_ROLE_SET = new Set<string>(ASSET_ROLES)
const SLOT_ROLE_SET = new Set<string>(SLOT_ROLES)
const MOTIF_SET = new Set<string>(MOTIF_KINDS)

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function assertAllowedKeys(obj: Record<string, unknown>, allowed: readonly string[], label: string): void {
  const allowSet = new Set(allowed)
  for (const key of Object.keys(obj)) {
    if (!allowSet.has(key)) {
      throw new Error(`${label}: unexpected property "${key}".`)
    }
  }
}

export function assertSafeId(value: unknown, label: string): string {
  if (typeof value !== 'string' || !SAFE_ID_RE.test(value.trim())) {
    throw new Error(`${label}: invalid identifier "${String(value)}".`)
  }
  return value.trim()
}

export function assertHexColor(value: unknown, label: string): HexColor {
  if (typeof value !== 'string' || !HEX_COLOR_RE.test(value.trim())) {
    throw new Error(`${label}: expected 6-digit hex color (#RRGGBB), got "${String(value)}".`)
  }
  return value.trim().toUpperCase() as HexColor
}

export function assertFiniteNumber(
  value: unknown,
  label: string,
  min = -Infinity,
  max = Infinity
): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) {
    throw new Error(`${label}: expected finite number in [${min}, ${max}], got ${String(value)}.`)
  }
  return value
}

export function assertBox(
  value: unknown,
  label: string,
  bounds?: { maxWidth: number; maxHeight: number; allowNegativeOverflow?: boolean }
): Box {
  if (!Array.isArray(value) || value.length !== 4) {
    throw new Error(`${label}: expected [x, y, width, height] tuple.`)
  }
  const [x, y, w, h] = value.map((v, idx) => assertFiniteNumber(v, `${label}[${idx}]`))
  if (w <= 0 || h <= 0) {
    throw new Error(`${label}: width and height must be positive.`)
  }
  if (bounds) {
    const minCoord = bounds.allowNegativeOverflow ? -160 : 0
    if (x < minCoord || y < minCoord) {
      throw new Error(`${label}: box origin (${x}, ${y}) exceeds allowed canvas bounds.`)
    }
    const maxW = bounds.allowNegativeOverflow ? bounds.maxWidth + 160 : bounds.maxWidth
    const maxH = bounds.allowNegativeOverflow ? bounds.maxHeight + 160 : bounds.maxHeight
    if (x + w > maxW || y + h > maxH) {
      throw new Error(`${label}: box (${x}+${w}, ${y}+${h}) exceeds canvas (${bounds.maxWidth}x${bounds.maxHeight}).`)
    }
  }
  return [x, y, w, h] as const
}

export function assertSafeAssetFileName(value: unknown, label: string): string {
  if (typeof value !== 'string') {
    throw new Error(`${label}: fileName must be a string.`)
  }
  const trimmed = value.trim()
  if (
    !SAFE_FILENAME_RE.test(trimmed) ||
    trimmed.includes('..') ||
    trimmed.includes('/') ||
    trimmed.includes('\\')
  ) {
    throw new Error(`${label}: unsafe asset fileName "${trimmed}".`)
  }
  return trimmed
}

export function validateDesignerManifest(raw: unknown): DesignerManifest {
  if (!isRecord(raw)) throw new Error('manifest: expected object.')
  assertAllowedKeys(
    raw,
    [
      'schemaVersion',
      'id',
      'displayName',
      'version',
      'domain',
      'summary',
      'canvas',
      'families',
      'archetypes',
      'promptFiles',
      'corpusStats'
    ],
    'manifest'
  )
  if (raw.schemaVersion !== 1) throw new Error('manifest.schemaVersion must be 1.')
  const id = assertSafeId(raw.id, 'manifest.id')
  const displayName =
    typeof raw.displayName === 'string' && raw.displayName.trim().length > 0
      ? raw.displayName.trim()
      : (() => {
          throw new Error('manifest.displayName is required.')
        })()
  const version =
    typeof raw.version === 'string' && /^\d+\.\d+\.\d+/.test(raw.version.trim())
      ? raw.version.trim()
      : (() => {
          throw new Error('manifest.version must be semver.')
        })()
  const domain = typeof raw.domain === 'string' && raw.domain.trim() ? raw.domain.trim() : 'presentation'
  const summary = typeof raw.summary === 'string' ? raw.summary.trim() : ''
  if (!Array.isArray(raw.canvas) || raw.canvas[0] !== 1600 || raw.canvas[1] !== 900) {
    throw new Error('manifest.canvas must be [1600, 900].')
  }
  if (!Array.isArray(raw.families) || raw.families.length === 0) {
    throw new Error('manifest.families must be a non-empty array.')
  }
  const families = raw.families.map((f, i) => {
    if (typeof f !== 'string' || !UI_FAMILY_SET.has(f)) {
      throw new Error(`manifest.families[${i}]: invalid family "${String(f)}".`)
    }
    return f as UiFamilyId
  })
  if (!Array.isArray(raw.archetypes) || raw.archetypes.length === 0) {
    throw new Error('manifest.archetypes must be a non-empty array.')
  }
  const archetypes = raw.archetypes.map((a, i) => {
    if (typeof a !== 'string' || !ARCHETYPE_SET.has(a)) {
      throw new Error(`manifest.archetypes[${i}]: invalid archetype "${String(a)}".`)
    }
    return a as ArchetypeId
  })
  const promptFiles = Array.isArray(raw.promptFiles)
    ? raw.promptFiles.filter((p): p is string => typeof p === 'string' && /^[a-z0-9_-]+\.md$/i.test(p))
    : []
  const corpusStats = isRecord(raw.corpusStats)
    ? {
        sourceDeckCount: assertFiniteNumber(raw.corpusStats.sourceDeckCount, 'corpusStats.sourceDeckCount', 0),
        uniqueDeckCount: assertFiniteNumber(raw.corpusStats.uniqueDeckCount, 'corpusStats.uniqueDeckCount', 0),
        totalSlidesScanned: assertFiniteNumber(raw.corpusStats.totalSlidesScanned, 'corpusStats.totalSlidesScanned', 0),
        qualifiedSlidesUsed: assertFiniteNumber(
          raw.corpusStats.qualifiedSlidesUsed,
          'corpusStats.qualifiedSlidesUsed',
          0
        ),
        quarantinedPiiSlides: assertFiniteNumber(
          raw.corpusStats.quarantinedPiiSlides,
          'corpusStats.quarantinedPiiSlides',
          0
        )
      }
    : undefined
  return {
    schemaVersion: 1,
    id,
    displayName,
    version,
    domain,
    summary,
    canvas: [1600, 900] as const,
    families,
    archetypes,
    promptFiles,
    ...(corpusStats ? { corpusStats } : {})
  }
}

export function validateDesignerDna(raw: unknown): DesignerDna {
  if (!isRecord(raw)) throw new Error('dna: expected object.')
  assertAllowedKeys(
    raw,
    [
      'safeMarginPx',
      'fontPx',
      'maxChars',
      'heroWidthRatio',
      'maxHeroOverlapPx',
      'maxDecorations',
      'medianPicsPerSlide',
      'designPrinciples'
    ],
    'dna'
  )
  const safeMarginPx = assertFiniteNumber(raw.safeMarginPx, 'dna.safeMarginPx', 32, 160)
  if (!isRecord(raw.fontPx)) throw new Error('dna.fontPx must be an object.')
  const fontPx = {
    cover: assertFiniteNumber(raw.fontPx.cover, 'dna.fontPx.cover', 40, 140),
    title: assertFiniteNumber(raw.fontPx.title, 'dna.fontPx.title', 28, 96),
    heading: assertFiniteNumber(raw.fontPx.heading, 'dna.fontPx.heading', 24, 64),
    body: assertFiniteNumber(raw.fontPx.body, 'dna.fontPx.body', 18, 44),
    meta: assertFiniteNumber(raw.fontPx.meta, 'dna.fontPx.meta', 18, 36)
  }
  if (!isRecord(raw.maxChars)) throw new Error('dna.maxChars must be an object.')
  const maxChars = {
    cover: assertFiniteNumber(raw.maxChars.cover, 'dna.maxChars.cover', 8, 200),
    toc: assertFiniteNumber(raw.maxChars.toc, 'dna.maxChars.toc', 16, 260),
    section: assertFiniteNumber(raw.maxChars.section, 'dna.maxChars.section', 8, 200),
    content: assertFiniteNumber(raw.maxChars.content, 'dna.maxChars.content', 30, 600),
    character: assertFiniteNumber(raw.maxChars.character, 'dna.maxChars.character', 20, 450),
    ending: assertFiniteNumber(raw.maxChars.ending, 'dna.maxChars.ending', 4, 160)
  }
  if (!Array.isArray(raw.heroWidthRatio) || raw.heroWidthRatio.length !== 2) {
    throw new Error('dna.heroWidthRatio must be [min, max].')
  }
  const hMin = assertFiniteNumber(raw.heroWidthRatio[0], 'dna.heroWidthRatio[0]', 0.15, 0.7)
  const hMax = assertFiniteNumber(raw.heroWidthRatio[1], 'dna.heroWidthRatio[1]', hMin, 0.85)
  const maxHeroOverlapPx = assertFiniteNumber(raw.maxHeroOverlapPx, 'dna.maxHeroOverlapPx', 0, 240)
  const maxDecorations = assertFiniteNumber(raw.maxDecorations, 'dna.maxDecorations', 0, 16)
  const medianPicsPerSlide =
    raw.medianPicsPerSlide !== undefined
      ? assertFiniteNumber(raw.medianPicsPerSlide, 'dna.medianPicsPerSlide', 0, 40)
      : undefined
  const designPrinciples = Array.isArray(raw.designPrinciples)
    ? raw.designPrinciples.filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
    : []
  return {
    safeMarginPx,
    fontPx,
    maxChars,
    heroWidthRatio: [hMin, hMax] as const,
    maxHeroOverlapPx,
    maxDecorations,
    ...(medianPicsPerSlide !== undefined ? { medianPicsPerSlide } : {}),
    designPrinciples
  }
}

export function validateDesignerPolicy(raw: unknown): DesignerPolicy {
  if (!isRecord(raw)) throw new Error('policy: expected object.')
  assertAllowedKeys(raw, ['version', 'logo', 'presenter', 'chapter', 'badge', 'minFontPx'], 'policy')
  if (raw.version !== 1) throw new Error('policy.version must be 1.')
  if (!isRecord(raw.logo) || !isRecord(raw.presenter) || !isRecord(raw.chapter) || !isRecord(raw.badge)) {
    throw new Error('policy requires logo, presenter, chapter, and badge sections.')
  }
  const logoMax = assertFiniteNumber(raw.logo.max, 'policy.logo.max', 0, 1) as 0 | 1
  const logoWidthRatio = assertFiniteNumber(raw.logo.maxWidthRatio, 'policy.logo.maxWidthRatio', 0.02, 0.12)
  const presenterMax = assertFiniteNumber(raw.presenter.max, 'policy.presenter.max', 0, 2) as 0 | 1 | 2
  const chapterMax = assertFiniteNumber(raw.chapter.max, 'policy.chapter.max', 0, 1) as 0 | 1
  const badgeMax = assertFiniteNumber(raw.badge.max, 'policy.badge.max', 0, 3) as 0 | 1 | 2 | 3
  const minFontPx = assertFiniteNumber(raw.minFontPx, 'policy.minFontPx', 18, 32)
  return {
    version: 1,
    logo: { max: logoMax, maxWidthRatio: logoWidthRatio },
    presenter: { max: presenterMax },
    chapter: { max: chapterMax },
    badge: { max: badgeMax },
    minFontPx
  }
}

export function validateUiFamilyPreset(raw: unknown): UiFamilyPreset {
  if (!isRecord(raw)) throw new Error('family: expected object.')
  assertAllowedKeys(
    raw,
    ['id', 'label', 'description', 'colors', 'fonts', 'panelOpacity', 'panelRadiusPx', 'motifs', 'recommendedFor'],
    'family'
  )
  if (typeof raw.id !== 'string' || !UI_FAMILY_SET.has(raw.id)) {
    throw new Error(`family.id invalid: "${String(raw.id)}".`)
  }
  if (!isRecord(raw.colors)) throw new Error('family.colors must be an object.')
  assertAllowedKeys(
    raw.colors,
    ['background', 'surface', 'text', 'accent', 'border', 'mutedText', 'accentText'],
    'family.colors'
  )
  const colors = {
    background: assertHexColor(raw.colors.background, 'family.colors.background'),
    surface: assertHexColor(raw.colors.surface, 'family.colors.surface'),
    text: assertHexColor(raw.colors.text, 'family.colors.text'),
    accent: assertHexColor(raw.colors.accent, 'family.colors.accent'),
    border: assertHexColor(raw.colors.border, 'family.colors.border'),
    ...(raw.colors.mutedText !== undefined
      ? { mutedText: assertHexColor(raw.colors.mutedText, 'family.colors.mutedText') }
      : {}),
    ...(raw.colors.accentText !== undefined
      ? { accentText: assertHexColor(raw.colors.accentText, 'family.colors.accentText') }
      : {})
  }
  if (!isRecord(raw.fonts) || typeof raw.fonts.title !== 'string' || typeof raw.fonts.body !== 'string') {
    throw new Error('family.fonts must define title and body strings.')
  }
  const panelOpacity = assertFiniteNumber(raw.panelOpacity, 'family.panelOpacity', 0.1, 1)
  const panelRadiusPx =
    raw.panelRadiusPx !== undefined ? assertFiniteNumber(raw.panelRadiusPx, 'family.panelRadiusPx', 0, 48) : undefined
  if (!Array.isArray(raw.motifs) || raw.motifs.length === 0) {
    throw new Error('family.motifs must be a non-empty array.')
  }
  const motifs = raw.motifs.map((m, i) => {
    if (typeof m !== 'string' || !MOTIF_SET.has(m)) {
      throw new Error(`family.motifs[${i}] invalid: "${String(m)}".`)
    }
    return m as MotifKind
  })
  return {
    id: raw.id as UiFamilyId,
    label: typeof raw.label === 'string' && raw.label.trim() ? raw.label.trim() : raw.id,
    description: typeof raw.description === 'string' ? raw.description.trim() : '',
    colors,
    fonts: {
      title: raw.fonts.title.trim(),
      body: raw.fonts.body.trim(),
      ...(typeof raw.fonts.fontSchemeId === 'string' ? { fontSchemeId: raw.fonts.fontSchemeId.trim() } : {})
    },
    panelOpacity,
    ...(panelRadiusPx !== undefined ? { panelRadiusPx } : {}),
    motifs,
    ...(Array.isArray(raw.recommendedFor)
      ? { recommendedFor: raw.recommendedFor.filter((x): x is string => typeof x === 'string') }
      : {})
  }
}

export function validateLayoutArchetypeSpec(raw: unknown): LayoutArchetypeSpec {
  if (!isRecord(raw)) throw new Error('archetype: expected object.')
  assertAllowedKeys(raw, ['id', 'name', 'description', 'roles', 'slots', 'constraints'], 'archetype')
  if (typeof raw.id !== 'string' || !ARCHETYPE_SET.has(raw.id)) {
    throw new Error(`archetype.id invalid: "${String(raw.id)}".`)
  }
  if (!Array.isArray(raw.roles) || raw.roles.length === 0) {
    throw new Error('archetype.roles must be non-empty.')
  }
  const roles = raw.roles.map((r, i) => {
    if (typeof r !== 'string' || !PAGE_ROLE_SET.has(r)) {
      throw new Error(`archetype.roles[${i}] invalid: "${String(r)}".`)
    }
    return r as PageRole
  })
  if (!Array.isArray(raw.slots) || raw.slots.length === 0) {
    throw new Error('archetype.slots must be non-empty.')
  }
  const seenIds = new Set<string>()
  const slots: ArchetypeSlotSpec[] = raw.slots.map((s, idx) => {
    if (!isRecord(s)) throw new Error(`archetype.slots[${idx}] must be object.`)
    assertAllowedKeys(
      s,
      ['id', 'role', 'box', 'z', 'required', 'maxLines', 'maxChars', 'align', 'fontRole', 'fit', 'anchor', 'verticalText'],
      `archetype.slots[${idx}]`
    )
    const id = assertSafeId(s.id, `archetype.slots[${idx}].id`)
    if (seenIds.has(id)) throw new Error(`archetype ${raw.id}: duplicate slot id "${id}".`)
    seenIds.add(id)
    if (typeof s.role !== 'string' || !SLOT_ROLE_SET.has(s.role)) {
      throw new Error(`archetype.slots[${idx}].role invalid: "${String(s.role)}".`)
    }
    const role = s.role as SlotRole
    const allowOverflow = role === 'hero' || role === 'decoration' || role === 'background'
    const box = assertBox(s.box, `archetype.slots[${idx}].box`, {
      maxWidth: CANVAS_WIDTH,
      maxHeight: CANVAS_HEIGHT,
      allowNegativeOverflow: allowOverflow
    })
    const z = assertFiniteNumber(s.z, `archetype.slots[${idx}].z`, 0, 100)
    const required = Boolean(s.required)
    const slot: ArchetypeSlotSpec = { id, role, box, z, required }
    if (s.maxLines !== undefined) slot.maxLines = assertFiniteNumber(s.maxLines, `${id}.maxLines`, 1, 20)
    if (s.maxChars !== undefined) slot.maxChars = assertFiniteNumber(s.maxChars, `${id}.maxChars`, 1, 500)
    if (s.align === 'left' || s.align === 'center' || s.align === 'right') slot.align = s.align
    if (
      s.fontRole === 'cover' ||
      s.fontRole === 'title' ||
      s.fontRole === 'heading' ||
      s.fontRole === 'body' ||
      s.fontRole === 'meta'
    ) {
      slot.fontRole = s.fontRole
    }
    if (s.fit === 'contain' || s.fit === 'cover') slot.fit = s.fit
    if (
      s.anchor === 'center' ||
      s.anchor === 'bottom-right' ||
      s.anchor === 'bottom-left' ||
      s.anchor === 'bottom-center' ||
      s.anchor === 'top-left' ||
      s.anchor === 'top-right'
    ) {
      slot.anchor = s.anchor
    }
    if (s.verticalText !== undefined) slot.verticalText = Boolean(s.verticalText)
    return slot
  })
  return {
    id: raw.id as ArchetypeId,
    name: typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim() : raw.id,
    description: typeof raw.description === 'string' ? raw.description.trim() : '',
    roles,
    slots,
    ...(isRecord(raw.constraints)
      ? {
          constraints: {
            protectText: Boolean(raw.constraints.protectText),
            protectFace: Boolean(raw.constraints.protectFace),
            allowHeroPanelOverlap: Boolean(raw.constraints.allowHeroPanelOverlap)
          }
        }
      : {})
  }
}

export function validateDesignAssetRecord(raw: unknown): DesignAssetRecord {
  if (!isRecord(raw)) throw new Error('asset: expected object.')
  assertAllowedKeys(
    raw,
    [
      'id',
      'role',
      'source',
      'fileName',
      'localPath',
      'sourceUrl',
      'sha256',
      'width',
      'height',
      'alpha',
      'contentBox',
      'faceBox',
      'rightsStatus'
    ],
    'asset'
  )
  const id = assertSafeId(raw.id, 'asset.id')
  if (typeof raw.role !== 'string' || !ASSET_ROLE_SET.has(raw.role)) {
    throw new Error(`asset.role invalid: "${String(raw.role)}".`)
  }
  const source = raw.source
  if (source !== 'local' && source !== 'official-web' && source !== 'generated' && source !== 'derived') {
    throw new Error(`asset.source invalid: "${String(source)}".`)
  }
  const fileName = assertSafeAssetFileName(raw.fileName, 'asset.fileName')
  if (typeof raw.sha256 !== 'string' || !SHA256_RE.test(raw.sha256)) {
    throw new Error(`asset.sha256 must be 64-char hex digest.`)
  }
  const width = assertFiniteNumber(raw.width, 'asset.width', 16, 8192)
  const height = assertFiniteNumber(raw.height, 'asset.height', 16, 8192)
  const contentBox = assertBox(raw.contentBox, 'asset.contentBox', { maxWidth: width, maxHeight: height })
  const faceBox =
    raw.faceBox !== undefined
      ? assertBox(raw.faceBox, 'asset.faceBox', { maxWidth: width, maxHeight: height })
      : undefined
  const rightsStatus = raw.rightsStatus
  if (rightsStatus !== 'authorized' && rightsStatus !== 'unverified' && rightsStatus !== 'restricted') {
    throw new Error(`asset.rightsStatus invalid: "${String(rightsStatus)}".`)
  }
  return {
    id,
    role: raw.role as AssetRole,
    source,
    fileName,
    ...(typeof raw.localPath === 'string' && raw.localPath.trim() ? { localPath: raw.localPath.trim() } : {}),
    ...(typeof raw.sourceUrl === 'string' && raw.sourceUrl.trim() ? { sourceUrl: raw.sourceUrl.trim() } : {}),
    sha256: raw.sha256.toLowerCase(),
    width,
    height,
    alpha: Boolean(raw.alpha),
    contentBox,
    ...(faceBox ? { faceBox } : {}),
    rightsStatus
  }
}

export function validateComposeDesignerDeckInput(
  raw: unknown,
  knownAssetIds?: Set<string>
): ComposeDesignerDeckInput {
  if (!isRecord(raw)) throw new Error('compose input: expected object.')
  // Explicitly reject client-supplied designerPolicy or arbitrary HTML smuggling
  if ('designerPolicy' in raw || 'policy' in raw || 'html' in raw) {
    throw new Error('compose input: client cannot supply policy or raw HTML directly.')
  }
  assertAllowedKeys(raw, ['designerId', 'designerVersion', 'title', 'skin', 'assets', 'pages'], 'compose input')
  const designerId = assertSafeId(raw.designerId, 'designerId')
  const designerVersion =
    typeof raw.designerVersion === 'string' && raw.designerVersion.trim()
      ? raw.designerVersion.trim()
      : undefined
  const title =
    typeof raw.title === 'string' && raw.title.trim().length > 0
      ? raw.title.trim().slice(0, 120)
      : (() => {
          throw new Error('title is required.')
        })()

  if (!isRecord(raw.skin)) throw new Error('skin is required.')
  assertAllowedKeys(raw.skin, ['id', 'name', 'familyId', 'colors', 'fonts', 'assetIds', 'watermarkText'], 'skin')
  const skinId = assertSafeId(raw.skin.id, 'skin.id')
  if (typeof raw.skin.familyId !== 'string' || !UI_FAMILY_SET.has(raw.skin.familyId)) {
    throw new Error(`skin.familyId invalid: "${String(raw.skin.familyId)}".`)
  }
  const skinColors: IpSkinConfig['colors'] = {}
  if (raw.skin.colors !== undefined) {
    if (!isRecord(raw.skin.colors)) throw new Error('skin.colors must be an object.')
    assertAllowedKeys(
      raw.skin.colors,
      ['background', 'surface', 'text', 'accent', 'border', 'mutedText', 'accentText'],
      'skin.colors'
    )
    for (const [k, v] of Object.entries(raw.skin.colors)) {
      if (v !== undefined) {
        ;(skinColors as Record<string, HexColor>)[k] = assertHexColor(v, `skin.colors.${k}`)
      }
    }
  }
  const skinFonts: IpSkinConfig['fonts'] = {}
  if (raw.skin.fonts !== undefined) {
    if (!isRecord(raw.skin.fonts)) throw new Error('skin.fonts must be an object.')
    assertAllowedKeys(raw.skin.fonts, ['title', 'body', 'fontSchemeId'], 'skin.fonts')
    if (typeof raw.skin.fonts.title === 'string') skinFonts.title = raw.skin.fonts.title.trim()
    if (typeof raw.skin.fonts.body === 'string') skinFonts.body = raw.skin.fonts.body.trim()
    if (typeof raw.skin.fonts.fontSchemeId === 'string') skinFonts.fontSchemeId = raw.skin.fonts.fontSchemeId.trim()
  }
  const assetIds = Array.isArray(raw.skin.assetIds)
    ? raw.skin.assetIds.map((id, i) => assertSafeId(id, `skin.assetIds[${i}]`))
    : []

  const inlineAssets = Array.isArray(raw.assets) ? raw.assets.map(validateDesignAssetRecord) : undefined
  const validAssets = new Set<string>([
    ...(knownAssetIds ? Array.from(knownAssetIds) : []),
    ...(inlineAssets ? inlineAssets.map((a) => a.id) : [])
  ])
  if (validAssets.size > 0) {
    for (const aid of assetIds) {
      if (!validAssets.has(aid)) {
        throw new Error(`skin.assetIds references unknown asset "${aid}".`)
      }
    }
  }

  if (!Array.isArray(raw.pages) || raw.pages.length === 0 || raw.pages.length > 40) {
    throw new Error('pages must be a non-empty array (1..40 pages).')
  }
  const pages: ComposeDesignerPageInput[] = raw.pages.map((p, idx) => {
    if (!isRecord(p)) throw new Error(`pages[${idx}] must be object.`)
    if ('html' in p || 'policy' in p || 'designerPolicy' in p) {
      throw new Error(`pages[${idx}] cannot pass raw html or policy.`)
    }
    assertAllowedKeys(
      p,
      [
        'role',
        'archetypeId',
        'title',
        'contentOutline',
        'layoutIntent',
        'visualFormat',
        'audienceMove',
        'layoutId',
        'slots'
      ],
      `pages[${idx}]`
    )
    if (typeof p.role !== 'string' || !PAGE_ROLE_SET.has(p.role)) {
      throw new Error(`pages[${idx}].role invalid: "${String(p.role)}".`)
    }
    if (typeof p.archetypeId !== 'string' || !ARCHETYPE_SET.has(p.archetypeId)) {
      throw new Error(`pages[${idx}].archetypeId invalid: "${String(p.archetypeId)}".`)
    }
    const pTitle =
      typeof p.title === 'string' && p.title.trim()
        ? p.title.trim()
        : (() => {
            throw new Error(`pages[${idx}].title is required.`)
          })()
    if (!isRecord(p.slots)) throw new Error(`pages[${idx}].slots must be an object.`)
    const slots: Record<string, SlotBinding> = {}
    for (const [slotId, binding] of Object.entries(p.slots)) {
      assertSafeId(slotId, `pages[${idx}].slots key`)
      if (!isRecord(binding)) throw new Error(`pages[${idx}].slots.${slotId} must be object.`)
      if (binding.kind === 'text') {
        assertAllowedKeys(binding, ['kind', 'value'], `pages[${idx}].slots.${slotId}`)
        if (typeof binding.value !== 'string') {
          throw new Error(`pages[${idx}].slots.${slotId}.value must be string.`)
        }
        slots[slotId] = { kind: 'text', value: binding.value }
      } else if (binding.kind === 'image') {
        assertAllowedKeys(binding, ['kind', 'assetId'], `pages[${idx}].slots.${slotId}`)
        const aid = assertSafeId(binding.assetId, `pages[${idx}].slots.${slotId}.assetId`)
        if (validAssets.size > 0 && !validAssets.has(aid)) {
          throw new Error(`pages[${idx}].slots.${slotId} references unknown asset "${aid}".`)
        }
        slots[slotId] = { kind: 'image', assetId: aid }
      } else {
        throw new Error(`pages[${idx}].slots.${slotId}.kind must be "text" or "image".`)
      }
    }
    return {
      role: p.role as PageRole,
      archetypeId: p.archetypeId as ArchetypeId,
      title: pTitle,
      ...(typeof p.contentOutline === 'string' ? { contentOutline: p.contentOutline } : {}),
      ...(typeof p.layoutIntent === 'string' ? { layoutIntent: p.layoutIntent } : {}),
      ...(typeof p.visualFormat === 'string' ? { visualFormat: p.visualFormat } : {}),
      ...(typeof p.audienceMove === 'string' ? { audienceMove: p.audienceMove } : {}),
      ...(typeof p.layoutId === 'string' ? { layoutId: p.layoutId } : {}),
      slots
    }
  })

  return {
    designerId,
    ...(designerVersion ? { designerVersion } : {}),
    title,
    skin: {
      id: skinId,
      ...(typeof raw.skin.name === 'string' ? { name: raw.skin.name.trim() } : {}),
      familyId: raw.skin.familyId as UiFamilyId,
      ...(Object.keys(skinColors).length > 0 ? { colors: skinColors } : {}),
      ...(Object.keys(skinFonts).length > 0 ? { fonts: skinFonts } : {}),
      assetIds,
      ...(typeof raw.skin.watermarkText === 'string' ? { watermarkText: raw.skin.watermarkText.trim().slice(0, 48) } : {})
    },
    ...(inlineAssets ? { assets: inlineAssets } : {}),
    pages
  }
}

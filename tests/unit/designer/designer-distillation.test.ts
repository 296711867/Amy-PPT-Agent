import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { getDesignerSkill, listDesignerSkills, clearDesignerSkillCache } from '@main/designer/skill-registry'
import { compileDesignerDeck } from '@main/designer/layout-compiler'
import { validateComposeDesignerDeckInput } from '@shared/designer/schema'
import { resolveSlideSize } from '@shared/slide-size'
import { validatePageQuality } from '@main/presentation/html/page-quality-validator'
import { checkCustomSlideQuality, wrapCustomSlideHtml } from '@server/mcp/slide-builder'
import type {
  ArchetypeId,
  ComposeDesignerPageInput,
  DesignAssetRecord,
  SlotBinding,
  UiFamilyId
} from '@shared/designer/types'

const SKILLS_DIR = path.resolve(process.cwd(), 'resources', 'designer-skills')
const WIDE_16_9 = resolveSlideSize('wide-16-9')

function makeMockAssets(): Map<string, DesignAssetRecord> {
  const sha = 'a'.repeat(64)
  const list: DesignAssetRecord[] = [
    {
      id: 'bg-01',
      role: 'background',
      source: 'generated',
      fileName: 'bg-01.png',
      sha256: sha,
      width: 1600,
      height: 900,
      alpha: false,
      contentBox: [0, 0, 1600, 900],
      rightsStatus: 'authorized'
    },
    {
      id: 'hero-01',
      role: 'hero',
      source: 'official-web',
      fileName: 'hero-01.png',
      sha256: sha,
      width: 1200,
      height: 1600,
      alpha: true,
      contentBox: [120, 40, 960, 1520],
      faceBox: [420, 140, 320, 320],
      rightsStatus: 'authorized'
    },
    {
      id: 'logo-01',
      role: 'logo',
      source: 'official-web',
      fileName: 'logo-01.png',
      sha256: sha,
      width: 320,
      height: 120,
      alpha: true,
      contentBox: [10, 10, 300, 100],
      rightsStatus: 'authorized'
    },
    {
      id: 'scene-01',
      role: 'scene',
      source: 'official-web',
      fileName: 'scene-01.png',
      sha256: sha,
      width: 1600,
      height: 900,
      alpha: false,
      contentBox: [0, 0, 1600, 900],
      rightsStatus: 'authorized'
    },
    {
      id: 'avatar-01',
      role: 'avatar',
      source: 'derived',
      fileName: 'avatar-01.png',
      sha256: sha,
      width: 400,
      height: 400,
      alpha: true,
      contentBox: [0, 0, 400, 400],
      rightsStatus: 'authorized'
    }
  ]
  return new Map(list.map((a) => [a.id, a]))
}

function bindSlotsForArchetype(
  bundle: ReturnType<typeof getDesignerSkill>,
  archetypeId: ArchetypeId
): Record<string, SlotBinding> {
  const spec = bundle.archetypes[archetypeId]
  const bindings: Record<string, SlotBinding> = {}
  for (const slot of spec.slots) {
    if (slot.role === 'panel' || slot.role === 'decoration') continue
    if (slot.role === 'background') bindings[slot.id] = { kind: 'image', assetId: 'bg-01' }
    else if (slot.role === 'hero') bindings[slot.id] = { kind: 'image', assetId: 'hero-01' }
    else if (slot.role === 'logo') bindings[slot.id] = { kind: 'image', assetId: 'logo-01' }
    else if (slot.role === 'scene') bindings[slot.id] = { kind: 'image', assetId: 'scene-01' }
    else if (slot.role === 'avatar') bindings[slot.id] = { kind: 'image', assetId: 'avatar-01' }
    else if (slot.role === 'chapter') bindings[slot.id] = { kind: 'text', value: '01' }
    else if (slot.role === 'presenter') bindings[slot.id] = { kind: 'text', value: '汇报人：电石' }
    else if (slot.role === 'badge') bindings[slot.id] = { kind: 'text', value: '五星 · 湮灭' }
    else if (slot.role === 'title') bindings[slot.id] = { kind: 'text', value: '星海共鸣体系' }
    else if (slot.role === 'body') bindings[slot.id] = { kind: 'text', value: '聚焦世界观视觉语言与角色构图层次，确保大字可读与干净留白。' }
  }
  return bindings
}

describe('Designer Distillation Skill Engine (dianshi-qwq)', () => {
  it('loads and strictly validates the real distilled dianshi-qwq skill pack', () => {
    clearDesignerSkillCache()
    const summaries = listDesignerSkills(SKILLS_DIR)
    expect(summaries.some((s) => s.id === 'dianshi-qwq')).toBe(true)

    const bundle = getDesignerSkill('dianshi-qwq', SKILLS_DIR)
    expect(bundle.manifest.id).toBe('dianshi-qwq')
    expect(bundle.manifest.families).toHaveLength(5)
    expect(bundle.manifest.archetypes).toHaveLength(12)
    expect(bundle.manifest.corpusStats?.sourceDeckCount).toBeGreaterThanOrEqual(60)
    expect(bundle.manifest.corpusStats?.qualifiedSlidesUsed).toBeGreaterThan(500)
    expect(bundle.manifest.corpusStats?.quarantinedPiiSlides).toBeGreaterThan(0)
    expect(bundle.skillMarkdown).toContain('电石QWQ')
    expect(bundle.prompts['background.md']).toContain('无字')
    expect(bundle.prompts['component.md']).toContain('透明')
  })

  it('compiles all 12 archetypes across all 5 UI families and passes quality harness with DesignerPolicy', () => {
    const bundle = getDesignerSkill('dianshi-qwq', SKILLS_DIR)
    const assets = makeMockAssets()
    const families: UiFamilyId[] = [
      'fantasy-dark-gold',
      'urban-tech',
      'retro-cinema',
      'airy-romance',
      'pop-cartoon'
    ]
    const archetypes = bundle.manifest.archetypes

    for (const familyId of families) {
      const pages: ComposeDesignerPageInput[] = archetypes.map((aid, idx) => {
        const spec = bundle.archetypes[aid]
        return {
          role: spec.roles[0],
          archetypeId: aid,
          title: `${familyId}-${aid}-页${idx + 1}`,
          slots: bindSlotsForArchetype(bundle, aid)
        }
      })

      const compiled = compileDesignerDeck(
        bundle,
        {
          designerId: 'dianshi-qwq',
          title: `测试-${familyId}`,
          skin: {
            id: `skin-${familyId}`,
            familyId,
            assetIds: Array.from(assets.keys())
          },
          pages
        },
        assets
      )

      expect(compiled.slides).toHaveLength(12)
      for (let i = 0; i < compiled.slides.length; i++) {
        const s = compiled.slides[i]
        expect(s.html).not.toContain('clip-path')
        expect(s.html).not.toContain('backdrop-filter')
        expect(s.html).not.toContain('writing-mode')

        const wrapped = wrapCustomSlideHtml({
          pageNumber: i + 1,
          pageId: `page-${i + 1}`,
          title: s.title,
          html: s.html,
          bg: s.bg,
          slideSize: WIDE_16_9,
          layoutIntent: s.layoutIntent
        })

        const check = checkCustomSlideQuality({
          pageNumber: i + 1,
          title: s.title,
          html: wrapped,
          slideSize: WIDE_16_9,
          layoutIntent: s.layoutIntent,
          designerContext: {
            designerId: bundle.manifest.id,
            designerPolicy: bundle.policy,
            designerPageRole: s.pageRole,
            designerSlots: s.slots
          }
        })
        expect(check.errors, `${familyId}/${s.archetypeId} errors: ${JSON.stringify(check.errors)}`).toEqual([])
        expect(check.passed).toBe(true)
      }
    }
  })

  it('blocks client-supplied policy/HTML smuggling in schema validation', () => {
    expect(() =>
      validateComposeDesignerDeckInput({
        designerId: 'dianshi-qwq',
        title: 'Smuggle test',
        designerPolicy: { version: 1 },
        skin: { id: 's1', familyId: 'urban-tech', assetIds: [] },
        pages: []
      })
    ).toThrow(/policy|raw HTML/i)
  })

  it('rejects forged designer slots smuggling footers or wrong-role badges while keeping default mode strict', () => {
    const bundle = getDesignerSkill('dianshi-qwq', SKILLS_DIR)

    // Forged presenter slot on a content page smuggling footer page number
    const forgedHtml = wrapCustomSlideHtml({
      pageNumber: 2,
      pageId: 'page-2',
      title: '伪造测试',
      bg: '#111827',
      slideSize: WIDE_16_9,
      layoutIntent: 'concept',
      html: `
        <div class="w-full h-full px-24 py-16">
          <h1 class="text-[44px] font-bold text-white">核心内容页</h1>
          <p class="text-[22px] text-white mt-6">正文内容测试，确保页面主体文本数量足够支撑正常版面验收标准。</p>
          <div data-designer-slot="presenter" data-designer-role="presenter" style="position:absolute;left:100px;top:820px;width:400px;height:40px;font-size:20px;color:#ffffff">第 2 页 · 数据来源：测试</div>
        </div>
      `
    })

    const forgedViolations = validatePageQuality(forgedHtml, WIDE_16_9, {
      layoutIntent: 'concept',
      designerContext: {
        designerId: bundle.manifest.id,
        designerPolicy: bundle.policy,
        designerPageRole: 'content'
      }
    })
    expect(forgedViolations.some((v) => v.severity === 'error')).toBe(true)

    // Default mode (no designerContext) still blocks footer microtext cleanly
    const defaultViolations = validatePageQuality(forgedHtml, WIDE_16_9, { layoutIntent: 'concept' })
    expect(defaultViolations.some((v) => v.code === 'anti-habit-footer-microtext')).toBe(true)
  })
})

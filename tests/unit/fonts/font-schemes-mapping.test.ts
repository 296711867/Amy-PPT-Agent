import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  BUILT_IN_FONT_SCHEMES,
  STYLE_RECOMMENDED_FONT_SCHEMES,
  collectFontSchemeFamilies,
  getBuiltInFontSchemeById,
  getRecommendedFontSchemeIdForStyle,
  hasRecommendedFontSchemeForStyle,
  resolveEffectiveFontSchemeForStyle
} from '../../../src/shared/font-schemes'
import { AVAILABLE_GOOGLE_FONTS } from '../../../src/main/presentation/fonts/font-registry'
import { readStylePackage } from '../../../src/main/styles/style-package'

const STYLES_DIR = path.join(process.cwd(), 'resources', 'styles')
const BUNDLED_GOOGLE_DIR = path.join(process.cwd(), 'resources', 'google-fonts')

describe('curated open-source font schemes & 40-style typography mapping', () => {
  it('defines 12 unique built-in schemes with all Google schemes backed by bundled woff2 assets', () => {
    expect(BUILT_IN_FONT_SCHEMES).toHaveLength(12)
    const ids = new Set(BUILT_IN_FONT_SCHEMES.map((s) => s.id))
    expect(ids.size).toBe(12)

    const openSourceSchemes = BUILT_IN_FONT_SCHEMES.filter(
      (s) => s.title.source === 'google' && s.subtitle.source === 'google' && s.body.source === 'google'
    )
    expect(openSourceSchemes.length).toBeGreaterThanOrEqual(10)

    for (const scheme of openSourceSchemes) {
      for (const family of collectFontSchemeFamilies(scheme)) {
        expect(AVAILABLE_GOOGLE_FONTS[family], `missing google registry entry for ${family}`).toBeTruthy()
        const dir = path.join(BUNDLED_GOOGLE_DIR, family.replace(/ /g, '_'))
        expect(fs.existsSync(path.join(dir, 'faces.css')), `missing faces.css for ${family}`).toBe(true)
      }
    }

    // Legacy 5 preset IDs remain intact for backward compatibility
    for (const legacyId of [
      'brand-launch',
      'modern-chinese',
      'office-business',
      'editorial-publishing',
      'international-tech'
    ]) {
      expect(getBuiltInFontSchemeById(legacyId), `missing legacy scheme ${legacyId}`).toBeTruthy()
    }
  })

  it('stamps a valid recommendedFontSchemeId onto all 40 bundled style.json packages', async () => {
    const dirs = fs
      .readdirSync(STYLES_DIR)
      .filter((name) => fs.statSync(path.join(STYLES_DIR, name)).isDirectory())
      .sort()

    expect(dirs.length).toBeGreaterThanOrEqual(40)
    for (const dir of dirs) {
      const pkg = await readStylePackage(path.join(STYLES_DIR, dir))
      expect(pkg.json.recommendedFontSchemeId, `${dir} missing recommendedFontSchemeId`).toBeTruthy()
      expect(pkg.json.recommendedFontSchemeId).toBe(STYLE_RECOMMENDED_FONT_SCHEMES[dir])
      expect(
        getBuiltInFontSchemeById(pkg.json.recommendedFontSchemeId),
        `${dir} references unknown scheme ${pkg.json.recommendedFontSchemeId}`
      ).toBeTruthy()
    }
  })

  it('deterministically resolves style schemes and falls back to open-source when system fonts are unavailable', () => {
    const googleOnly = new Set(Object.keys(AVAILABLE_GOOGLE_FONTS))
    const withHarmony = new Set([...googleOnly, 'HarmonyOS Sans SC'])

    // Huawei style uses HarmonyOS Sans SC when present, falls back to modern-chinese when absent
    expect(
      resolveEffectiveFontSchemeForStyle({
        styleKey: 'huawei-crimson-enterprise',
        availableFamilies: withHarmony
      }).id
    ).toBe('harmony-enterprise')

    expect(
      resolveEffectiveFontSchemeForStyle({
        styleKey: 'huawei-crimson-enterprise',
        availableFamilies: googleOnly
      }).id
    ).toBe('modern-chinese')

    // Dunhuang cultural style resolves to Ma Shan Zheng + ZCOOL XiaoWei + Noto Serif SC
    expect(
      resolveEffectiveFontSchemeForStyle({
        styleKey: 'culture-dunhuang-mineral',
        availableFamilies: googleOnly
      }).id
    ).toBe('ink-heritage')

    // Unknown / custom user style is NOT force-locked by built-in table, while fallback helper defaults safely
    expect(hasRecommendedFontSchemeForStyle('my-custom-user-style')).toBe(false)
    expect(hasRecommendedFontSchemeForStyle('culture-dunhuang-mineral')).toBe(true)
    expect(getRecommendedFontSchemeIdForStyle('non-existent-style')).toBe('modern-chinese')
  })
})

import type {
  ImageGenerationInput,
  ImageGenerationProviderAdapter,
  ImageGenerationResult,
  ResolvedImageModelConfig
} from '../types'
import {
  downloadOpenStockImage,
  searchOpenStockImages,
  sizeToOrientation,
  type OpenStockLicenseFilter
} from '../open-web-search'

/**
 * Zero-config free stock photo adapter backed by Openverse + Wikimedia Commons.
 * Requires no API key; enforces license filtering, required-term gating, and SSRF protection.
 */
export const openWebSearchAdapter: ImageGenerationProviderAdapter = {
  async generate(
    config: ResolvedImageModelConfig,
    input: ImageGenerationInput
  ): Promise<ImageGenerationResult[]> {
    const licenseFilter: OpenStockLicenseFilter =
      config.modelConfig.strictNoAttribution === true ? 'no-attribution-only' : 'all'
    const requiredTerms = Array.isArray(config.modelConfig.requiredTerms)
      ? config.modelConfig.requiredTerms.map((item) => String(item).trim()).filter(Boolean)
      : undefined
    const desiredCount = Math.max(1, Math.min(4, input.count || 1))
    const candidates = await searchOpenStockImages({
      query: input.prompt,
      orientation: sizeToOrientation(input.size || '16:9'),
      licenseFilter,
      requiredTerms,
      limit: Math.max(8, desiredCount * 3),
      signal: input.signal
    })

    const results: ImageGenerationResult[] = []
    for (const candidate of candidates) {
      if (results.length >= desiredCount) break
      try {
        const downloaded = await downloadOpenStockImage(candidate.downloadUrl, input.signal)
        results.push(downloaded)
      } catch {
        // Try next ranked candidate if a specific upstream host fails
      }
    }

    if (results.length === 0) {
      throw new Error(
        `未在开源正版图库（Openverse / Wikimedia）中找到符合许可与画质要求的图片：${input.prompt}`
      )
    }
    return results
  }
}

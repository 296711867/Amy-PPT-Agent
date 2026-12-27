import { HumanMessage, SystemMessage } from '@langchain/core/messages'
import { extractJsonBlock, extractModelText, resolveModel } from '../agent-runtime/model'
import type { ModelRuntimeConfig } from '../agent-runtime/model'

export interface StyleRecommendationCandidate {
  id: string
  styleKey: string
  label: string
  description: string
  category: string
  styleCase?: string
}

export interface StyleRecommendationItem {
  styleId: string
  reason: string
}

const MAX_RECOMMENDATIONS = 4

export function fallbackKeywordStyleRecommendations(
  topic: string,
  context: string | undefined,
  candidates: StyleRecommendationCandidate[]
): StyleRecommendationItem[] {
  const haystack = `${topic} ${context || ''}`.toLowerCase()
  const tokens = haystack
    .split(/[\s,.;:!?，。；：！？、/\\|()（）【】[\]]+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2)

  const scored = candidates.map((item) => {
    const target = `${item.label} ${item.styleKey} ${item.description} ${item.category} ${item.styleCase || ''}`.toLowerCase()
    let score = 0
    for (const token of tokens) {
      if (target.includes(token)) score += 3
    }
    if (/汇报|总结|商业|年度|战略|复盘|管理|报告|consulting|business|report|麦肯锡/.test(haystack)) {
      if (/商务汇报|无图咨询|mckinsey|business|corporate|minimal|navy|consulting/.test(target)) {
        score += 4
      }
    }
    if (/ai|科技|技术|架构|产品|发布|系统|软件|tech|product|launch|data|华为|苹果|西门子/.test(haystack)) {
      if (/科技\/数字化|tech|huawei|siemens|apple|glow|nebula|obsidian/.test(target)) {
        score += 4
      }
    }
    if (/教学|课程|培训|科普|学术|研究|论文|答辩|education|course|academic/.test(haystack)) {
      if (/学术\/科研|academic|edu|sage|clay|mint/.test(target)) {
        score += 4
      }
    }
    if (/党政|政务|党建|国企|央企|政府|民生|政策|乡村振兴|公共数据/.test(haystack)) {
      if (/政务\/国央企|gov|党政|公共数据|乡村振兴/.test(target)) {
        score += 5
      }
    }
    if (/医疗|医药|临床|护理|医院|生物|创新药|健康|medical|clinical|biotech/.test(haystack)) {
      if (/医疗\/医药|medical|临床|护理|生物医药/.test(target)) {
        score += 5
      }
    }
    if (/能源|电力|制造|工厂|车间|双碳|新能源|工业|施耐德|电网|industrial|energy/.test(haystack)) {
      if (/能源\/制造|industrial|energy|stategrid|施耐德|制造/.test(target)) {
        score += 5
      }
    }
    if (/金融|银行|基金|资管|投行|支付|理财|财富|finance|bank|fintech/.test(haystack)) {
      if (/金融\/银行|finance|资管|金融科技/.test(target)) {
        score += 5
      }
    }
    if (/文旅|文化|国风|国潮|敦煌|非遗|博物馆|展览|宋韵|culture|heritage/.test(haystack)) {
      if (/文化\/文旅|culture|青瓷|敦煌|文旅/.test(target)) {
        score += 5
      }
    }
    if (/营销|种草|大促|零售|联名|品牌|小红书|增长|marketing|retail|growth/.test(haystack)) {
      if (/营销活动|marketing|种草|零售|orange/.test(target)) {
        score += 5
      }
    }
    if (/年会|盛典|表彰|手绘|设计|建筑|创意|瑞士|gala|swiss|sketch/.test(haystack)) {
      if (/创意视觉|creative|swiss|gala|handdrawn|aesop|muji/.test(target)) {
        score += 5
      }
    }
    return { item, score }
  })

  scored.sort((a, b) => b.score - a.score || a.item.label.localeCompare(b.item.label))
  return scored.slice(0, MAX_RECOMMENDATIONS).map(({ item }) => ({
    styleId: item.id,
    reason: item.description || item.styleCase || `适配「${item.label}」视觉表达`
  }))
}

export async function recommendStylesForTopic(args: {
  topic: string
  context?: string
  candidates: StyleRecommendationCandidate[]
  provider?: string
  apiKey?: string
  model?: string
  baseUrl?: string
  maxTokens?: number
  modelRuntime?: ModelRuntimeConfig
  timeoutMs?: number
}): Promise<StyleRecommendationItem[]> {
  if (args.candidates.length === 0) return []
  if (!args.provider || !args.apiKey || !args.model) {
    return fallbackKeywordStyleRecommendations(args.topic, args.context, args.candidates)
  }

  try {
    const model = resolveModel(
      args.provider,
      args.apiKey,
      args.model,
      args.baseUrl || '',
      0.2,
      Math.min(args.maxTokens || 2048, 2048),
      args.modelRuntime
    )

    const catalogLines = args.candidates
      .slice(0, 90)
      .map(
        (c) =>
          `- id="${c.id}" | key="${c.styleKey}" | name="${c.label}" | category="${c.category}" | case="${c.styleCase || ''}" | desc="${c.description.slice(0, 120)}"`
      )
      .join('\n')

    const systemPrompt = [
      'You are a presentation visual director.',
      'Select up to 4 distinct best-fitting presentation styles from the provided catalog for the user topic.',
      'Return ONLY a strict JSON array of objects: [{"styleId": "...", "reason": "15-30 Chinese chars explaining why it fits"}].',
      'Every styleId MUST be an exact id from the catalog. Do not output markdown fences or extra text.'
    ].join('\n')

    const userPrompt = [
      `主题：${args.topic}`,
      args.context?.trim() ? `补充背景：${args.context.trim().slice(0, 800)}` : '',
      '',
      '可选风格目录：',
      catalogLines
    ]
      .filter(Boolean)
      .join('\n')

    const response = await model.invoke(
      [new SystemMessage(systemPrompt), new HumanMessage(userPrompt)],
      { signal: AbortSignal.timeout(args.timeoutMs ?? 20_000) }
    )
    const raw = extractModelText(response).trim()
    const jsonBlock = extractJsonBlock(raw).trim() || raw
    const parsed = JSON.parse(jsonBlock) as unknown
    const list = Array.isArray(parsed) ? parsed : []
    const byId = new Map(args.candidates.map((c) => [c.id, c]))
    const byKey = new Map(args.candidates.map((c) => [c.styleKey, c]))

    const recommendations: StyleRecommendationItem[] = []
    const seen = new Set<string>()
    for (const entry of list) {
      if (!entry || typeof entry !== 'object') continue
      const record = entry as Record<string, unknown>
      const rawId = String(record.styleId || record.id || record.style || '').trim()
      const matched = byId.get(rawId) || byKey.get(rawId)
      if (!matched || seen.has(matched.id)) continue
      seen.add(matched.id)
      const reason = String(record.reason || '').trim() || matched.description || matched.label
      recommendations.push({ styleId: matched.id, reason })
      if (recommendations.length >= MAX_RECOMMENDATIONS) break
    }
    if (recommendations.length > 0) return recommendations
  } catch {
    // Gracefully fall back to local keyword matching so recommendation never blocks UX.
  }

  return fallbackKeywordStyleRecommendations(args.topic, args.context, args.candidates)
}

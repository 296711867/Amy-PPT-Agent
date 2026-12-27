/**
 * 用户可选的页面生成并发偏好：
 * - auto：智能并发（≥3 页默认 3 路并行，2 页 2 路），遇到限流时自动 AIMD 折半降级（3→1）
 * - serial：始终逐页生成，适合限流严格的免费档模型
 * - parallel：高并发 4 路并行，限流时平滑折半（4→2→1）
 * - turbo：极速 6 路并行，适合高配商业 API，限流时平滑折半（6→3→1）
 */
export type PageConcurrencyPreference = 'auto' | 'serial' | 'parallel' | 'turbo'

export const PAGE_CONCURRENCY_SETTING_KEY = 'page_concurrency'

export const PAGE_CONCURRENCY_PREFERENCES: readonly PageConcurrencyPreference[] = [
  'auto',
  'serial',
  'parallel',
  'turbo'
]

export const DEFAULT_PAGE_CONCURRENCY_PREFERENCE: PageConcurrencyPreference = 'auto'

export function normalizePageConcurrencyPreference(value: unknown): PageConcurrencyPreference {
  return PAGE_CONCURRENCY_PREFERENCES.includes(value as PageConcurrencyPreference)
    ? (value as PageConcurrencyPreference)
    : DEFAULT_PAGE_CONCURRENCY_PREFERENCE
}

/** Resolve the initial worker count for a run before any adaptive AIMD downgrade. */
export function resolvePageWorkerCount(
  preference: PageConcurrencyPreference,
  totalPages: number
): number {
  const safePages = Math.max(1, Math.floor(totalPages || 1))
  if (preference === 'serial' || safePages <= 1) return 1
  if (preference === 'turbo') return Math.min(6, safePages)
  if (preference === 'parallel') return Math.min(4, safePages)
  return safePages >= 3 ? 3 : 2
}

import { useCallback, useEffect, useRef, useState } from 'react'
import { ipc, type HtmlThumbnailTask } from '@renderer/lib/ipc'
import type { StyleListItem } from '@renderer/lib/ipc/types'
import { filterByStyleCase, filterByStyleKeyword, parseStyleCases } from '@renderer/lib/style-case'
import { useThumbnailUpdates } from './useThumbnailUpdates'

export interface UseStyleCatalogOptions {
  sort?: (left: StyleListItem, right: StyleListItem) => number
  refreshKey?: number
  onLoadError?: (error: unknown) => void
  onFavoriteError?: (error: unknown) => void
}

export interface StyleCatalogFilterOptions {
  query?: string
  styleCase?: string
  favoriteOnly?: boolean
  sortWhenFavoriteOnly?: (left: StyleListItem, right: StyleListItem) => number
}

export const PANGMEN_CATEGORY_ORDER = [
  '商务汇报',
  '科技/数字化',
  '学术/科研',
  '政务/国央企',
  '医疗/医药',
  '能源/制造',
  '金融/银行',
  '创意视觉',
  '营销活动',
  '文化/文旅',
  '无图咨询'
] as const

export type StyleEditorialBadge = {
  label: string
  tone: 'hot' | 'recommend' | 'noimg' | 'brand'
}

const FEATURED_BADGE_RANK: Record<StyleEditorialBadge['tone'], number> = {
  hot: 4,
  noimg: 3,
  recommend: 2,
  brand: 1
}

/**
 * Derives a crisp Pangmen-style editorial badge from style metadata without requiring schema changes.
 */
export function getStyleBadge(style: Pick<StyleListItem, 'aliases' | 'category' | 'label'>): StyleEditorialBadge | null {
  const aliases = Array.isArray(style.aliases) ? style.aliases : []
  if (aliases.includes('默认无图') || style.category === '无图咨询' || style.label.includes('无图')) {
    return { label: '默认无图', tone: 'noimg' }
  }
  if (aliases.includes('热门')) {
    return { label: '热门', tone: 'hot' }
  }
  if (aliases.includes('品牌风格')) {
    return { label: '品牌风格', tone: 'brand' }
  }
  if (aliases.includes('推荐')) {
    return { label: '推荐', tone: 'recommend' }
  }
  return null
}

/**
 * Sorts styles with curated featured hits (热门 / 默认无图 / 推荐 / 品牌风格) upfront.
 */
export function sortStylesFeaturedFirst<T extends StyleListItem>(styles: ReadonlyArray<T>): T[] {
  const catIndex = new Map<string, number>(PANGMEN_CATEGORY_ORDER.map((c, idx) => [c, idx]))
  return [...styles].sort((a, b) => {
    const ba = getStyleBadge(a)
    const bb = getStyleBadge(b)
    const ra = ba ? FEATURED_BADGE_RANK[ba.tone] : 0
    const rb = bb ? FEATURED_BADGE_RANK[bb.tone] : 0
    if (rb !== ra) return rb - ra
    const ca = catIndex.get(a.category) ?? 99
    const cb = catIndex.get(b.category) ?? 99
    if (ca !== cb) return ca - cb
    return a.label.localeCompare(b.label, 'zh-CN')
  })
}

/**
 * Returns clean ordered primary category tabs (matching Pangmen's 11-category taxonomy),
 * falling back to top styleCase tags if categories are unpopulated.
 */
export function getStyleCategoryTabs(styles: ReadonlyArray<StyleListItem>, limit = 12): string[] {
  const counts = new Map<string, number>()
  for (const style of styles) {
    const cat = (style.category || '').trim()
    if (cat && cat !== '内置' && cat !== '自定义') {
      counts.set(cat, (counts.get(cat) || 0) + 1)
    }
  }
  if (counts.size === 0) {
    return getTopStyleCaseTags(styles, limit)
  }
  const orderMap = new Map<string, number>(PANGMEN_CATEGORY_ORDER.map((c, idx) => [c, idx]))
  return Array.from(counts.keys())
    .sort((a, b) => {
      const oa = orderMap.get(a) ?? 999
      const ob = orderMap.get(b) ?? 999
      if (oa !== ob) return oa - ob
      return (counts.get(b) || 0) - (counts.get(a) || 0) || a.localeCompare(b, 'zh-CN')
    })
    .slice(0, limit)
}

/**
 * Returns the most frequent style-case tags across a style catalog.
 */
export function getTopStyleCaseTags(styles: ReadonlyArray<StyleListItem>, limit = 12): string[] {
  const counts = new Map<string, number>()
  for (const style of styles) {
    for (const tag of parseStyleCases(style.styleCase)) {
      counts.set(tag, (counts.get(tag) || 0) + 1)
    }
  }
  return Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([tag]) => tag)
}

/**
 * Pure reusable style filter shared across Home Gallery, Style Picker Modal, and Styles page.
 */
export function filterStyleCatalog<T extends StyleListItem>(
  styles: T[],
  options: StyleCatalogFilterOptions
): T[] {
  let list = filterByStyleKeyword(styles, options.query || '')
  if (options.favoriteOnly) {
    list = list.filter((style) => style.favoriteAt != null)
  }
  if (options.styleCase && options.styleCase !== '__all__' && options.styleCase !== '__fav__') {
    const target = options.styleCase
    list = list.filter(
      (style) => style.category === target || parseStyleCases(style.styleCase).includes(target)
    )
  }
  if (options.favoriteOnly && options.sortWhenFavoriteOnly) {
    return [...list].sort(options.sortWhenFavoriteOnly)
  }
  return list
}

/**
 * Shared style catalog hook unifying list loading, live thumbnail updates,
 * and optimistic favorite mutations across Home and Styles management pages.
 */
export function useStyleCatalog(options: UseStyleCatalogOptions = {}) {
  const { sort, refreshKey = 0, onLoadError, onFavoriteError } = options
  const [styles, setStyles] = useState<StyleListItem[]>([])
  const [favoriteUpdatingStyleId, setFavoriteUpdatingStyleId] = useState('')

  const sortRef = useRef(sort)
  const onLoadErrorRef = useRef(onLoadError)
  const onFavoriteErrorRef = useRef(onFavoriteError)
  sortRef.current = sort
  onLoadErrorRef.current = onLoadError
  onFavoriteErrorRef.current = onFavoriteError

  const reload = useCallback(async (): Promise<void> => {
    try {
      const { items } = await ipc.listStyles()
      const comparator = sortRef.current
      setStyles(comparator ? [...items].sort(comparator) : items)
    } catch (error) {
      onLoadErrorRef.current?.(error)
    }
  }, [])

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void reload()
    }, 0)
    return () => window.clearTimeout(timer)
  }, [reload, refreshKey])

  const applyThumbnail = useCallback((task: HtmlThumbnailTask): void => {
    if (!task.thumbnailPath) return
    setStyles((current) =>
      current.map((item) =>
        item.id === task.resourceId ? { ...item, thumbnailPath: task.thumbnailPath } : item
      )
    )
  }, [])

  useThumbnailUpdates('style', applyThumbnail)

  const toggleFavorite = useCallback(
    async (
      style: StyleListItem,
      onUpdated?: (favoriteAt: number | null) => void
    ): Promise<number | null | undefined> => {
      if (favoriteUpdatingStyleId) return undefined
      const nextFav = style.favoriteAt == null
      const previousFavoriteAt = style.favoriteAt ?? null
      const optimisticFavoriteAt = nextFav ? Math.floor(Date.now() / 1000) : null
      setFavoriteUpdatingStyleId(style.id)
      setStyles((prev) =>
        prev.map((item) =>
          item.id === style.id ? { ...item, favoriteAt: optimisticFavoriteAt } : item
        )
      )
      onUpdated?.(optimisticFavoriteAt)
      try {
        const res = await ipc.setStyleFavorite({ styleId: style.id, favorite: nextFav })
        if (res && 'success' in res && res.success === false) {
          throw new Error('Failed to update style favorite')
        }
        setStyles((prev) =>
          prev.map((item) =>
            item.id === style.id ? { ...item, favoriteAt: res.favoriteAt } : item
          )
        )
        onUpdated?.(res.favoriteAt)
        return res.favoriteAt
      } catch (error) {
        setStyles((prev) =>
          prev.map((item) =>
            item.id === style.id ? { ...item, favoriteAt: previousFavoriteAt } : item
          )
        )
        onUpdated?.(previousFavoriteAt)
        onFavoriteErrorRef.current?.(error)
        return undefined
      } finally {
        setFavoriteUpdatingStyleId('')
      }
    },
    [favoriteUpdatingStyleId]
  )

  return {
    styles,
    setStyles,
    reload,
    toggleFavorite,
    favoriteUpdatingStyleId
  }
}

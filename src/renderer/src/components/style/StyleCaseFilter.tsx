import * as React from 'react'
import { useMemo, useState } from 'react'
import { ChevronDown, ChevronUp } from 'lucide-react'
import { buildStyleCaseOptions, type StyleCaseItem } from '@renderer/lib/style-case'
import { cn } from '@renderer/lib/utils'

const COMPACT_LIMIT = 8

export type StyleCaseFilterProps = {
  /** 任意带 styleCase 字段的条目数组（风格列表 / 下拉选项均适用） */
  items: StyleCaseItem[]
  /** 可选候选集：用于禁用当前搜索/收藏条件下不会产生结果的 chip，不影响展示计数 */
  availableItems?: StyleCaseItem[]
  /** 当前选中的用途标签，空串表示"全部" */
  selected: string
  onSelect: (label: string) => void
  /** "全部" chip 的文案 */
  allLabel: string
  /** 可选标题（如"按适用场景筛选"），不传则不渲染 */
  title?: string
  /** 外层容器样式，由调用方决定是卡片还是窄条 */
  className?: string
}

const chipClassName = (active: boolean): string =>
  cn(
    'inline-flex shrink-0 items-center rounded-full border px-3 py-1 text-xs font-medium transition-all disabled:cursor-not-allowed disabled:opacity-40',
    active
      ? 'border-primary bg-primary text-primary-foreground shadow-[0_2px_8px_-2px_rgb(var(--ui-shadow-color)/0.22)]'
      : 'border-border/75 bg-[var(--ui-surface-elevated)] text-muted-foreground hover:border-[var(--ui-border-strong)] hover:bg-[var(--ui-hover)] hover:text-foreground'
  )

/**
 * 用途（styleCase）筛选 chip 栏。风格库页与风格下拉共用，保证两处分类一致。
 * 默认紧凑单行展示前 8 个高频场景并保证当前选中项始终可见，点击展开可查看全部。
 */
export function StyleCaseFilter({
  items,
  availableItems,
  selected,
  onSelect,
  allLabel,
  title,
  className
}: StyleCaseFilterProps): React.JSX.Element | null {
  const [expanded, setExpanded] = useState(false)
  const options = useMemo(() => buildStyleCaseOptions(items), [items])
  const availableLabels = useMemo(() => {
    if (!availableItems) return null
    return new Set(buildStyleCaseOptions(availableItems).map((option) => option.label))
  }, [availableItems])
  const allVisible = useMemo(() => {
    const popular = options.filter((option) => option.count > 1)
    const matched = options.find((option) => option.label === selected)
    return matched && !popular.some((option) => option.label === matched.label)
      ? [...popular, matched]
      : popular
  }, [options, selected])

  const displayed = useMemo(() => {
    if (expanded || allVisible.length <= COMPACT_LIMIT) return allVisible
    const head = allVisible.slice(0, COMPACT_LIMIT)
    const matched = allVisible.find((option) => option.label === selected)
    return matched && !head.some((option) => option.label === matched.label)
      ? [...head, matched]
      : head
  }, [allVisible, expanded, selected])

  if (options.length === 0) return null
  const hiddenCount = Math.max(0, allVisible.length - displayed.length)

  return (
    <div className={className}>
      {title ? (
        <p className="sr-only">{title}</p>
      ) : null}
      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          className={chipClassName(selected === '')}
          onClick={() => onSelect('')}
        >
          {`${allLabel} · ${items.length}`}
        </button>
        {displayed.map((option) => (
          <button
            key={option.label}
            type="button"
            className={chipClassName(selected === option.label)}
            disabled={
              selected !== option.label && availableLabels
                ? !availableLabels.has(option.label)
                : false
            }
            onClick={() => onSelect(option.label)}
          >
            {`${option.label} · ${option.count}`}
          </button>
        ))}
        {allVisible.length > COMPACT_LIMIT ? (
          <button
            type="button"
            onClick={() => setExpanded((prev) => !prev)}
            className="inline-flex shrink-0 items-center gap-1 rounded-full border border-dashed border-border px-2.5 py-1 text-xs font-medium text-muted-foreground transition-colors hover:border-primary/40 hover:text-primary"
          >
            {expanded ? (
              <>
                <ChevronUp className="h-3 w-3" />
                <span>收起</span>
              </>
            ) : (
              <>
                <span>+{hiddenCount}</span>
                <ChevronDown className="h-3 w-3" />
              </>
            )}
          </button>
        ) : null}
      </div>
    </div>
  )
}

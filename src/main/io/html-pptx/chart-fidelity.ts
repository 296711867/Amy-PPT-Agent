import type {
  ChartDecision,
  ChartSnapshot,
  NativeChartMode,
  SupportedChartType
} from './chart-types'

const SUPPORTED_CHART_TYPES: readonly SupportedChartType[] = ['bar', 'line', 'pie', 'doughnut']

const preserve = (reason: string): ChartDecision => ({ action: 'preserve', reason })

/**
 * Strict Fidelity Gate deciding whether a Chart.js snapshot can be safely upgraded
 * into a native PowerPoint OOXML chart + embedded Excel workbook without visual loss.
 *
 * Any custom plugin, unsupported styling callback, gradient, rounded bar, dual-axis
 * combo, or non-replaceable layer automatically preserves the high-resolution Chart.js image.
 */
export function decideChartFidelity(
  chart: ChartSnapshot,
  mode: NativeChartMode
): ChartDecision {
  if (mode !== 'editable') {
    return preserve('mode-preserve')
  }
  if (!SUPPORTED_CHART_TYPES.some((type) => type === chart.type)) {
    return preserve(`unsupported-type:${chart.type}`)
  }
  if (!chart.canReplaceExtractedImage) {
    return preserve('image-not-replaceable')
  }
  if (chart.pluginIds.length > 0) {
    return preserve(`custom-plugins:${chart.pluginIds.join(',')}`)
  }
  if (chart.unsupportedFeatures.length > 0) {
    return preserve(`unsupported-features:${chart.unsupportedFeatures.join(',')}`)
  }
  if (
    ![chart.bounds, chart.chartArea].every(
      (box) => [box.x, box.y, box.w, box.h].every(Number.isFinite) && box.w > 0 && box.h > 0
    )
  ) {
    return preserve('invalid-geometry')
  }

  const isRadial = chart.type === 'pie' || chart.type === 'doughnut'
  if (chart.labels.length === 0 || chart.series.length === 0) {
    return preserve('empty-data')
  }
  if (chart.labels.length > 1_048_575 || chart.series.length > 16_383) {
    return preserve('excel-dimension-limit')
  }

  if (isRadial) {
    const firstSeries = chart.series[0]
    if (
      chart.series.length !== 1 ||
      chart.axes.length > 0 ||
      firstSeries.values.some((v) => v !== null && v < 0) ||
      !firstSeries.values.some((v) => v !== null && v > 0)
    ) {
      return preserve('unsupported-radial-data')
    }
  } else {
    const hasCategoryAxis = chart.axes.some(
      (axis) => axis.axis === chart.indexAxis && axis.type === 'category'
    )
    const hasValueAxis = chart.axes.some(
      (axis) => axis.axis !== chart.indexAxis && axis.type === 'linear' && axis.max > axis.min
    )
    if (chart.axes.length !== 2 || !hasCategoryAxis || !hasValueAxis) {
      return preserve('unsupported-axes')
    }
  }

  for (const series of chart.series) {
    if (
      series.values.length !== chart.labels.length ||
      series.points.length !== series.values.length ||
      !series.values.some((v) => typeof v === 'number' && Number.isFinite(v)) ||
      series.values.some((v) => v !== null && !Number.isFinite(v))
    ) {
      return preserve(`invalid-series:${series.name}`)
    }
    const hasInvalidPoint = series.points.some(
      (pt) =>
        !pt ||
        ![pt.fillColor, pt.borderColor].every((hex) => /^[0-9a-f]{6}$/i.test(hex)) ||
        ![pt.fillAlpha, pt.borderAlpha].every((alpha) => Number.isFinite(alpha) && alpha >= 0 && alpha <= 1) ||
        !Number.isFinite(pt.borderWidthPt) ||
        pt.borderWidthPt < 0
    )
    if (hasInvalidPoint) {
      return preserve(`invalid-point-style:${series.name}`)
    }
  }

  if (new Set(chart.series.map((s) => s.stack)).size > 1) {
    return preserve('multiple-stack-groups')
  }

  return { action: 'native', chart }
}

export type NativeChartMode = 'preserve' | 'editable'

export type SupportedChartType = 'bar' | 'line' | 'pie' | 'doughnut'

export type ChartNumberFormat =
  | 'General'
  | '0'
  | '0.0'
  | '0.00'
  | '0%'
  | '0.0%'
  | '0.00%'
  | '0"%"'
  | '0.0"%"'
  | '0.00"%"'

export interface ChartBounds {
  x: number
  y: number
  w: number
  h: number
}

export interface ChartFont {
  family: string
  sizePt: number
  bold: boolean
  italic: boolean
}

export interface ChartPointStyle {
  fillColor: string
  fillAlpha: number
  borderColor: string
  borderAlpha: number
  borderWidthPt: number
  radiusPt: number
}

export interface ChartSeries {
  name: string
  values: Array<number | null>
  points: ChartPointStyle[]
  numberFormat: ChartNumberFormat
  lineColor: string
  lineAlpha: number
  lineWidthPt: number
  stack: string
}

export interface ChartAxis {
  id: string
  axis: 'x' | 'y'
  type: string
  min: number
  max: number
  stepSize: number | null
  display: boolean
  gridVisible: boolean
  gridColor: string
  gridAlpha: number
  gridWidthPt: number
  tickColor: string
  tickAlpha: number
  tickFont: ChartFont
  numberFormat: ChartNumberFormat
  tickLabels: string[]
}

export interface ChartLegend {
  display: boolean
  position: string
  color: string
  alpha: number
  font: ChartFont
}

export interface ChartDataLabels {
  display: boolean
  position: string
  color: string
  font: ChartFont
  numberFormat: ChartNumberFormat
}

export interface ChartSnapshot {
  sourceId: string
  type: string
  bounds: ChartBounds
  chartArea: ChartBounds
  canReplaceExtractedImage: boolean
  indexAxis: 'x' | 'y'
  stacked: boolean
  labels: string[]
  series: ChartSeries[]
  axes: ChartAxis[]
  legend: ChartLegend
  dataLabels: ChartDataLabels
  fontFamilies: string[]
  pluginIds: string[]
  localPluginIds: string[]
  globalPluginIds: string[]
  unsupportedFeatures: string[]
  cutoutPercent: number
  rotationDeg: number
}

export type ChartDecision =
  | { action: 'preserve'; reason: string }
  | { action: 'native'; chart: ChartSnapshot }

export interface SlideChartSidecar {
  pageId: string
  charts: ChartSnapshot[]
}

export interface ChartUpgradeSummary {
  upgraded: number
  preserved: number
  reasons: Array<{
    pageId: string
    sourceId: string
    reason: string
  }>
}

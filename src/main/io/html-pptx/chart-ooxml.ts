import type {
  ChartAxis,
  ChartFont,
  ChartLegend,
  ChartPointStyle,
  ChartSeries,
  ChartSnapshot
} from './chart-types'
import { columnIndexToExcelName } from './chart-workbook'

const NS_CHART = 'http://schemas.openxmlformats.org/drawingml/2006/chart'
const NS_DRAWING = 'http://schemas.openxmlformats.org/drawingml/2006/main'
const NS_REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const NS_PACKAGE_REL = 'http://schemas.openxmlformats.org/package/2006/relationships'

const XML_HEADER = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'

const EMU_PER_PT = 12700

// Axis IDs are scoped to a chart part.
const CATEGORY_AXIS_ID = 10000001
const VALUE_AXIS_ID = 10000002

const TRANSPARENT_LINE = '<a:ln><a:noFill/></a:ln>'

const TRANSPARENT_SHAPE =
  '<c:spPr><a:noFill/><a:ln><a:noFill/></a:ln></c:spPr>'

const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value))

const escapeXml = (value: string): string =>
  value
    .replace(
      /[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]|[\ud800-\udfff]/gu,
      '\uFFFD'
    )
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
    .replace(/\r/g, '&#13;')

const serializeNumber = (value: number): string => {
  if (!Number.isFinite(value)) {
    throw new RangeError(`Invalid chart numeric value: ${String(value)}`)
  }

  return Object.is(value, -0) ? '0' : String(value)
}

const normalizeColor = (value: string): string => {
  const color = value.trim().replace(/^#/, '').toUpperCase()

  if (!/^[0-9A-F]{6}$/.test(color)) {
    throw new Error(`Invalid chart RGB color: ${value}`)
  }

  return color
}

const normalizeAlpha = (value: number): number => {
  if (!Number.isFinite(value)) {
    throw new RangeError(`Invalid chart alpha: ${String(value)}`)
  }

  return Math.round(clamp(value, 0, 1) * 100000)
}

const normalizeLineWidth = (widthPt: number): number => {
  if (!Number.isFinite(widthPt) || widthPt < 0) {
    throw new RangeError(`Invalid chart line width: ${String(widthPt)}`)
  }

  return clamp(Math.round(widthPt * EMU_PER_PT), 0, 20116800)
}

const validateRelationshipId = (value: string): string => {
  if (!/^[A-Za-z_][A-Za-z0-9_.-]*$/.test(value)) {
    throw new Error(`Invalid OOXML relationship ID: ${value}`)
  }

  return value
}

const buildSolidFill = (color: string, alpha: number): string => {
  const rgb = normalizeColor(color)
  const opacity = normalizeAlpha(alpha)

  if (opacity === 0) {
    return '<a:noFill/>'
  }

  return [
    '<a:solidFill>',
    `<a:srgbClr val="${rgb}">`,
    `<a:alpha val="${opacity}"/>`,
    '</a:srgbClr>',
    '</a:solidFill>'
  ].join('')
}

const buildLine = (
  color: string,
  alpha: number,
  widthPt: number
): string => {
  const width = normalizeLineWidth(widthPt)

  if (width === 0 || normalizeAlpha(alpha) === 0) {
    return TRANSPARENT_LINE
  }

  return [
    `<a:ln w="${width}">`,
    buildSolidFill(color, alpha),
    '<a:prstDash val="solid"/>',
    '</a:ln>'
  ].join('')
}

const buildPointShapeProperties = (point: ChartPointStyle): string =>
  [
    '<c:spPr>',
    buildSolidFill(point.fillColor, point.fillAlpha),
    buildLine(point.borderColor, point.borderAlpha, point.borderWidthPt),
    '</c:spPr>'
  ].join('')

const buildSeriesLineProperties = (series: ChartSeries): string =>
  [
    '<c:spPr>',
    '<a:noFill/>',
    buildLine(series.lineColor, series.lineAlpha, series.lineWidthPt),
    '</c:spPr>'
  ].join('')

const buildTextProperties = (
  font: ChartFont,
  color: string,
  alpha: number
): string => {
  const family = escapeXml(font.family.trim() || 'Arial')

  if (!Number.isFinite(font.sizePt) || font.sizePt <= 0) {
    throw new RangeError(`Invalid chart font size: ${String(font.sizePt)}`)
  }

  const size = clamp(Math.round(font.sizePt * 100), 100, 400000)
  const bold = font.bold ? 1 : 0
  const italic = font.italic ? 1 : 0

  return [
    '<c:txPr>',
    '<a:bodyPr/>',
    '<a:lstStyle/>',
    '<a:p>',
    '<a:pPr>',
    `<a:defRPr lang="zh-CN" sz="${size}" b="${bold}" i="${italic}">`,
    buildSolidFill(color, alpha),
    `<a:latin typeface="${family}"/>`,
    `<a:ea typeface="${family}"/>`,
    `<a:cs typeface="${family}"/>`,
    '</a:defRPr>',
    '</a:pPr>',
    '<a:endParaRPr lang="zh-CN"/>',
    '</a:p>',
    '</c:txPr>'
  ].join('')
}

const buildStringCache = (values: readonly string[]): string => {
  const points = values
    .map(
      (value, index) =>
        `<c:pt idx="${index}"><c:v>${escapeXml(value)}</c:v></c:pt>`
    )
    .join('')

  return [
    '<c:strCache>',
    `<c:ptCount val="${values.length}"/>`,
    points,
    '</c:strCache>'
  ].join('')
}

const buildStringReference = (
  formula: string,
  values: readonly string[]
): string =>
  [
    '<c:strRef>',
    `<c:f>${escapeXml(formula)}</c:f>`,
    buildStringCache(values),
    '</c:strRef>'
  ].join('')

const buildNumberCache = (
  values: readonly (number | null)[],
  formatCode: string
): string => {
  const points: string[] = []

  values.forEach((value, index) => {
    // A missing point retains its original index in the sequence.
    // The cache count still covers the entire worksheet range.
    if (value === null) return

    points.push(
      `<c:pt idx="${index}"><c:v>${serializeNumber(value)}</c:v></c:pt>`
    )
  })

  return [
    '<c:numCache>',
    `<c:formatCode>${escapeXml(formatCode)}</c:formatCode>`,
    `<c:ptCount val="${values.length}"/>`,
    points.join(''),
    '</c:numCache>'
  ].join('')
}

const buildNumberReference = (
  formula: string,
  values: readonly (number | null)[],
  formatCode: string
): string =>
  [
    '<c:numRef>',
    `<c:f>${escapeXml(formula)}</c:f>`,
    buildNumberCache(values, formatCode),
    '</c:numRef>'
  ].join('')

const buildSeriesName = (
  series: ChartSeries,
  seriesIndex: number
): string => {
  const column = columnIndexToExcelName(seriesIndex + 1)
  const formula = `Sheet1!$${column}$1`

  return [
    '<c:tx>',
    buildStringReference(formula, [series.name]),
    '</c:tx>'
  ].join('')
}

const buildCategoryReference = (labels: readonly string[]): string => {
  const lastRow = labels.length + 1
  const formula = `Sheet1!$A$2:$A$${lastRow}`

  return [
    '<c:cat>',
    buildStringReference(formula, labels),
    '</c:cat>'
  ].join('')
}

const buildValueReference = (
  series: ChartSeries,
  seriesIndex: number
): string => {
  const column = columnIndexToExcelName(seriesIndex + 1)
  const lastRow = series.values.length + 1
  const formula = `Sheet1!$${column}$2:$${column}$${lastRow}`

  return [
    '<c:val>',
    buildNumberReference(formula, series.values, series.numberFormat),
    '</c:val>'
  ].join('')
}

const buildMarker = (point: ChartPointStyle): string => {
  if (!Number.isFinite(point.radiusPt) || point.radiusPt < 0) {
    throw new RangeError(`Invalid marker radius: ${String(point.radiusPt)}`)
  }

  if (point.radiusPt === 0) {
    return '<c:marker><c:symbol val="none"/></c:marker>'
  }

  // DrawingML marker size is the diameter in points.
  const diameter = clamp(Math.round(point.radiusPt * 2), 2, 72)

  return [
    '<c:marker>',
    '<c:symbol val="circle"/>',
    `<c:size val="${diameter}"/>`,
    buildPointShapeProperties(point),
    '</c:marker>'
  ].join('')
}

const buildDataPoint = (
  point: ChartPointStyle,
  pointIndex: number,
  chartType: string
): string => {
  const visualProperties =
    chartType === 'line'
      ? buildMarker(point)
      : buildPointShapeProperties(point)

  return [
    '<c:dPt>',
    `<c:idx val="${pointIndex}"/>`,
    visualProperties,
    '</c:dPt>'
  ].join('')
}

const buildSeries = (
  chart: ChartSnapshot,
  series: ChartSeries,
  seriesIndex: number
): string => {
  if (series.values.length !== chart.labels.length) {
    throw new Error(`Chart series length mismatch: ${series.name}`)
  }

  if (series.points.length !== series.values.length) {
    throw new Error(`Chart point style count mismatch: ${series.name}`)
  }

  const firstPoint = series.points[0]

  if (!firstPoint) {
    throw new Error(`Chart series has no point styles: ${series.name}`)
  }

  const elements: string[] = [
    '<c:ser>',
    `<c:idx val="${seriesIndex}"/>`,
    `<c:order val="${seriesIndex}"/>`,
    buildSeriesName(series, seriesIndex)
  ]

  if (chart.type === 'line') {
    elements.push(buildSeriesLineProperties(series))
    elements.push(buildMarker(firstPoint))
  } else {
    elements.push(buildPointShapeProperties(firstPoint))
  }

  if (chart.type === 'bar') {
    elements.push('<c:invertIfNegative val="0"/>')
  }

  series.points.forEach((point, pointIndex) => {
    if (series.values[pointIndex] === null) return

    elements.push(buildDataPoint(point, pointIndex, chart.type))
  })

  elements.push(buildCategoryReference(chart.labels))
  elements.push(buildValueReference(series, seriesIndex))

  if (chart.type === 'line') {
    elements.push('<c:smooth val="0"/>')
  }

  elements.push('</c:ser>')

  return elements.join('')
}

const buildAllSeries = (chart: ChartSnapshot): string =>
  chart.series
    .map((series, index) => buildSeries(chart, series, index))
    .join('')

const buildAxisReferences = (): string =>
  [
    `<c:axId val="${CATEGORY_AXIS_ID}"/>`,
    `<c:axId val="${VALUE_AXIS_ID}"/>`
  ].join('')

const buildBarChart = (chart: ChartSnapshot): string => {
  const direction = chart.indexAxis === 'y' ? 'bar' : 'col'
  const grouping = chart.stacked ? 'stacked' : 'clustered'

  return [
    '<c:barChart>',
    `<c:barDir val="${direction}"/>`,
    `<c:grouping val="${grouping}"/>`,
    '<c:varyColors val="0"/>',
    buildAllSeries(chart),
    '<c:gapWidth val="100"/>',
    chart.stacked ? '<c:overlap val="100"/>' : '',
    buildAxisReferences(),
    '</c:barChart>'
  ].join('')
}

const buildLineChart = (chart: ChartSnapshot): string => {
  if (chart.stacked) {
    throw new Error('Stacked line charts require a separate fidelity policy')
  }

  if (chart.indexAxis !== 'x') {
    throw new Error('Horizontal line charts are not supported')
  }

  const hasMarkers = chart.series.some((series) =>
    series.points.some((point) => point.radiusPt > 0)
  )

  return [
    '<c:lineChart>',
    '<c:grouping val="standard"/>',
    '<c:varyColors val="0"/>',
    buildAllSeries(chart),
    `<c:marker val="${hasMarkers ? 1 : 0}"/>`,
    '<c:smooth val="0"/>',
    buildAxisReferences(),
    '</c:lineChart>'
  ].join('')
}

const buildPieChart = (chart: ChartSnapshot): string =>
  [
    '<c:pieChart>',
    '<c:varyColors val="1"/>',
    buildAllSeries(chart),
    '<c:firstSliceAng val="0"/>',
    '</c:pieChart>'
  ].join('')

const buildDoughnutChart = (chart: ChartSnapshot): string => {
  if (!Number.isFinite(chart.cutoutPercent)) {
    throw new Error('Invalid doughnut cutout percentage')
  }

  const holeSize = clamp(Math.round(chart.cutoutPercent), 10, 90)

  return [
    '<c:doughnutChart>',
    '<c:varyColors val="1"/>',
    buildAllSeries(chart),
    '<c:firstSliceAng val="0"/>',
    `<c:holeSize val="${holeSize}"/>`,
    '</c:doughnutChart>'
  ].join('')
}

const buildChartType = (chart: ChartSnapshot): string => {
  switch (chart.type) {
    case 'bar':
      return buildBarChart(chart)

    case 'line':
      return buildLineChart(chart)

    case 'pie':
      return buildPieChart(chart)

    case 'doughnut':
      return buildDoughnutChart(chart)

    default:
      throw new Error(`Unsupported native chart type: ${chart.type}`)
  }
}

const buildGridlines = (axis: ChartAxis): string => {
  if (
    !axis.gridVisible ||
    axis.gridWidthPt <= 0 ||
    axis.gridAlpha <= 0
  ) {
    return ''
  }

  return [
    '<c:majorGridlines>',
    '<c:spPr>',
    buildLine(axis.gridColor, axis.gridAlpha, axis.gridWidthPt),
    '</c:spPr>',
    '</c:majorGridlines>'
  ].join('')
}

const buildAxisNumberFormat = (axis: ChartAxis): string =>
  `<c:numFmt formatCode="${escapeXml(axis.numberFormat)}" sourceLinked="0"/>`

const buildAxisAppearance = (axis: ChartAxis): string =>
  [
    buildGridlines(axis),
    buildAxisNumberFormat(axis),
    '<c:majorTickMark val="none"/>',
    '<c:minorTickMark val="none"/>',
    `<c:tickLblPos val="${axis.display ? 'nextTo' : 'none'}"/>`,
    '<c:spPr>',
    TRANSPARENT_LINE,
    '</c:spPr>',
    buildTextProperties(axis.tickFont, axis.tickColor, axis.tickAlpha)
  ].join('')

const buildCategoryAxis = (
  axis: ChartAxis,
  horizontalBar: boolean
): string => {
  // Chart.js horizontal bars place the first category at the top.
  const orientation = horizontalBar ? 'maxMin' : 'minMax'
  const position = horizontalBar ? 'l' : 'b'

  return [
    '<c:catAx>',
    `<c:axId val="${CATEGORY_AXIS_ID}"/>`,
    '<c:scaling>',
    `<c:orientation val="${orientation}"/>`,
    '</c:scaling>',
    `<c:delete val="${axis.display ? 0 : 1}"/>`,
    `<c:axPos val="${position}"/>`,
    buildAxisAppearance(axis),
    `<c:crossAx val="${VALUE_AXIS_ID}"/>`,
    '<c:crosses val="autoZero"/>',
    '<c:auto val="1"/>',
    '<c:lblAlgn val="ctr"/>',
    '<c:lblOffset val="100"/>',
    '<c:noMultiLvlLbl val="1"/>',
    '</c:catAx>'
  ].join('')
}

const buildValueAxis = (
  axis: ChartAxis,
  horizontalBar: boolean,
  chartType: string
): string => {
  if (
    !Number.isFinite(axis.min) ||
    !Number.isFinite(axis.max) ||
    axis.max <= axis.min
  ) {
    throw new Error(`Invalid value axis range: ${axis.id}`)
  }

  const position = horizontalBar ? 'b' : 'l'
  const crosses = horizontalBar ? 'max' : 'autoZero'
  const crossBetween = chartType === 'bar' ? 'between' : 'midCat'

  const majorUnit =
    axis.stepSize !== null &&
    Number.isFinite(axis.stepSize) &&
    axis.stepSize > 0
      ? `<c:majorUnit val="${serializeNumber(axis.stepSize)}"/>`
      : ''

  // CT_Scaling requires max before min.
  return [
    '<c:valAx>',
    `<c:axId val="${VALUE_AXIS_ID}"/>`,
    '<c:scaling>',
    '<c:orientation val="minMax"/>',
    `<c:max val="${serializeNumber(axis.max)}"/>`,
    `<c:min val="${serializeNumber(axis.min)}"/>`,
    '</c:scaling>',
    `<c:delete val="${axis.display ? 0 : 1}"/>`,
    `<c:axPos val="${position}"/>`,
    buildAxisAppearance(axis),
    `<c:crossAx val="${CATEGORY_AXIS_ID}"/>`,
    `<c:crosses val="${crosses}"/>`,
    `<c:crossBetween val="${crossBetween}"/>`,
    majorUnit,
    '</c:valAx>'
  ].join('')
}

const buildAxes = (chart: ChartSnapshot): string => {
  if (chart.type === 'pie' || chart.type === 'doughnut') {
    return ''
  }

  const categoryAxis = chart.axes.find(
    (axis) => axis.axis === chart.indexAxis && axis.type === 'category'
  )

  const valueAxis = chart.axes.find(
    (axis) => axis.axis !== chart.indexAxis && axis.type === 'linear'
  )

  if (!categoryAxis || !valueAxis || chart.axes.length !== 2) {
    throw new Error('Expected exactly one category axis and one linear value axis')
  }

  const horizontalBar = chart.type === 'bar' && chart.indexAxis === 'y'

  return [
    buildCategoryAxis(categoryAxis, horizontalBar),
    buildValueAxis(valueAxis, horizontalBar, chart.type)
  ].join('')
}

const buildLegend = (legend: ChartLegend): string => {
  if (!legend.display) return ''

  const positions: Readonly<Record<string, string>> = {
    top: 't',
    bottom: 'b',
    left: 'l',
    right: 'r'
  }

  const position = positions[legend.position]

  if (!position) {
    throw new Error(`Unsupported chart legend position: ${legend.position}`)
  }

  return [
    '<c:legend>',
    `<c:legendPos val="${position}"/>`,
    '<c:layout/>',
    '<c:overlay val="0"/>',
    TRANSPARENT_SHAPE,
    buildTextProperties(legend.font, legend.color, legend.alpha),
    '</c:legend>'
  ].join('')
}

const buildPlotLayout = (chart: ChartSnapshot): string => {
  const bounds = chart.bounds
  const area = chart.chartArea

  if (
    ![bounds.x, bounds.y, bounds.w, bounds.h].every(Number.isFinite) ||
    ![area.x, area.y, area.w, area.h].every(Number.isFinite) ||
    bounds.w <= 0 ||
    bounds.h <= 0 ||
    area.w <= 0 ||
    area.h <= 0
  ) {
    throw new Error('Invalid native chart layout')
  }

  const relativeX = (area.x - bounds.x) / bounds.w
  const relativeY = (area.y - bounds.y) / bounds.h
  const relativeW = area.w / bounds.w
  const relativeH = area.h / bounds.h

  const tolerance = 0.002

  if (
    relativeX < -tolerance ||
    relativeY < -tolerance ||
    relativeX + relativeW > 1 + tolerance ||
    relativeY + relativeH > 1 + tolerance
  ) {
    throw new Error('Chart plot area exceeds original canvas bounds')
  }

  const x = clamp(relativeX, 0, 1)
  const y = clamp(relativeY, 0, 1)
  const w = clamp(relativeW, 0, 1 - x)
  const h = clamp(relativeH, 0, 1 - y)

  const factor = (value: number): string =>
    serializeNumber(Number(value.toFixed(8)))

  return [
    '<c:layout>',
    '<c:manualLayout>',
    '<c:layoutTarget val="inner"/>',
    '<c:xMode val="factor"/>',
    '<c:yMode val="factor"/>',
    '<c:wMode val="factor"/>',
    '<c:hMode val="factor"/>',
    `<c:x val="${factor(x)}"/>`,
    `<c:y val="${factor(y)}"/>`,
    `<c:w val="${factor(w)}"/>`,
    `<c:h val="${factor(h)}"/>`,
    '</c:manualLayout>',
    '</c:layout>'
  ].join('')
}

const validateChartInput = (chart: ChartSnapshot): void => {
  if (chart.labels.length === 0 || chart.series.length === 0) {
    throw new Error('Cannot create an empty native chart')
  }

  if (chart.labels.length > 1048575 || chart.series.length > 16383) {
    throw new RangeError('Chart exceeds Excel workbook dimensions')
  }

  if (chart.dataLabels.display) {
    throw new Error('Native data-label mapping is not enabled')
  }

  if (
    (chart.type === 'pie' || chart.type === 'doughnut') &&
    chart.series.length !== 1
  ) {
    throw new Error('Only single-series radial charts are supported')
  }

  if (chart.rotationDeg !== 0) {
    throw new Error('Rotated chart mapping is not enabled')
  }

  for (const series of chart.series) {
    if (
      series.values.length !== chart.labels.length ||
      series.points.length !== series.values.length
    ) {
      throw new Error(`Invalid chart series dimensions: ${series.name}`)
    }

    if (!series.values.some((value) => value !== null && Number.isFinite(value))) {
      throw new Error(`Chart series contains no finite values: ${series.name}`)
    }
  }
}

export interface BuildChartXmlOptions {
  workbookRelId?: string
}

/**
 * Generates a Transitional DrawingML chart part.
 *
 * Worksheet conventions shared with chart-workbook.ts:
 *   A1       Category
 *   A2:An    Category labels
 *   B1:C1    Series names
 *   B2:Cn    Native numeric values
 *
 * ChartSnapshot bounds and chartArea are absolute slide coordinates in inches.
 * Font sizes and stroke widths are points.
 * Alpha values are in the range 0..1.
 */
export function buildChartXml(
  chart: ChartSnapshot,
  options: BuildChartXmlOptions = {}
): string {
  validateChartInput(chart)

  const workbookRelId = validateRelationshipId(
    options.workbookRelId ?? 'rId1'
  )

  return [
    XML_HEADER,
    `<c:chartSpace xmlns:c="${NS_CHART}" xmlns:a="${NS_DRAWING}" xmlns:r="${NS_REL}">`,
    '<c:date1904 val="0"/>',
    '<c:lang val="zh-CN"/>',
    '<c:roundedCorners val="0"/>',
    '<c:chart>',
    '<c:autoTitleDeleted val="1"/>',
    '<c:plotArea>',
    buildPlotLayout(chart),
    buildChartType(chart),
    buildAxes(chart),
    TRANSPARENT_SHAPE,
    '</c:plotArea>',
    buildLegend(chart.legend),
    '<c:plotVisOnly val="1"/>',
    '<c:dispBlanksAs val="gap"/>',
    '<c:showDLblsOverMax val="0"/>',
    '</c:chart>',
    TRANSPARENT_SHAPE,
    `<c:externalData r:id="${workbookRelId}">`,
    '<c:autoUpdate val="0"/>',
    '</c:externalData>',
    '</c:chartSpace>'
  ].join('')
}

/**
 * Generates the relationship part belonging to a chart.
 *
 * Example target: ../embeddings/chart1.xlsx
 */
export function buildChartRelsXml(
  workbookTarget: string,
  workbookRelId = 'rId1'
): string {
  const id = validateRelationshipId(workbookRelId)

  if (
    !workbookTarget ||
    /[\u0000-\u001f\\?#]/u.test(workbookTarget) ||
    /^[A-Za-z][A-Za-z0-9+.-]*:/u.test(workbookTarget) ||
    workbookTarget.startsWith('/') ||
    !workbookTarget.toLowerCase().endsWith('.xlsx')
  ) {
    throw new Error(`Invalid embedded workbook target: ${workbookTarget}`)
  }

  return [
    XML_HEADER,
    `<Relationships xmlns="${NS_PACKAGE_REL}">`,
    `<Relationship Id="${id}"`,
    ` Type="${NS_REL}/package"`,
    ` Target="${escapeXml(workbookTarget)}"/>`,
    '</Relationships>'
  ].join('')
}

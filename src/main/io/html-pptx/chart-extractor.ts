import type { PptxExportLayout } from './static-background'
import type { ChartSnapshot } from './chart-types'

/**
 * Build a browser script that inspects live Chart.js instances on a frozen slide page
 * and returns strictly JSON-serializable ChartSnapshot records.
 *
 * Designed for zero-regression fidelity gating:
 * - Detects both local `config.plugins` and enabled global Chart.js plugins.
 * - Recognizes Amy-PPT runtime-injected default number formatters (`__amyPptDefaultFormatter`
 *   or matching `ensureChartNumberFormatters` bodies) while flagging user custom tick callbacks.
 * - Flags gradients, CanvasPatterns, borderRadius, mixed/dual-axis charts, custom canvas
 *   compositing, and unreplaceable canvas layers so only clean standard charts upgrade natively.
 */
export function buildExtractPptxChartsScript(layout: PptxExportLayout): string {
  const { slideWidthIn, slideHeightIn, captureWidthPx, captureHeightPx } = layout
  if (![slideWidthIn, slideHeightIn, captureWidthPx, captureHeightPx].every((v) => Number.isFinite(v) && v > 0)) {
    throw new RangeError('Invalid PPTX layout')
  }

  return String.raw`(() => {
  const C = window.Chart
  const R = window.__PPT_CHART_REGISTRY__
  const root = document.querySelector('.ppt-page-root') || document.body
  const rootRect = root.getBoundingClientRect()
  const sx = ${slideWidthIn} / (rootRect.width || ${captureWidthPx})
  const sy = ${slideHeightIn} / (rootRect.height || ${captureHeightPx})
  const pt = 72 * sy
  const output = []
  const builtinPlugins = new Set(['colors', 'decimation', 'filler', 'legend', 'subtitle', 'title', 'tooltip'])
  const probeCanvas = document.createElement('canvas')
  probeCanvas.width = 1
  probeCanvas.height = 1
  const probeCtx = probeCanvas.getContext('2d')

  const isDefaultTickFormatter = (fn) => {
    if (typeof fn !== 'function') return true
    if (fn.__amyPptDefaultFormatter === true) return true
    if (Object.values(C?.Ticks?.formatters || {}).includes(fn)) return true
    const body = Function.prototype.toString.call(fn).replace(/\s+/g, '')
    return (
      /returnthis\.getLabelForValue\(value\);?\}returnString\(value==null\?['"]{2}:value\);?\}$/.test(body) ||
      /returntypeofvalue===['"]number['"]\?formatChartNumber\(value,6\):String\(value(?:==null\?['"]{2}:value)?\);?\}$/.test(body)
    )
  }

  for (const [index, el] of Array.from(root.querySelectorAll('canvas')).entries()) {
    const rect = el.getBoundingClientRect()
    const css = getComputedStyle(el)
    if (!rect.width || !rect.height || css.visibility !== 'visible' || css.display === 'none') continue
    const chart = C?.getChart?.(el) || R?.get?.(el)
    if (!chart || chart.canvas !== el) continue

    const sourceId = el.id || 'canvas-' + index
    const bounds = {
      x: (rect.left - rootRect.left) * sx,
      y: (rect.top - rootRect.top) * sy,
      w: rect.width * sx,
      h: rect.height * sy
    }
    const unsupported = new Set()
    const fontFamilies = new Set()
    const flag = (reason) => unsupported.add(reason)
    const cfg = chart.config || {}
    const raw = cfg.options || {}
    const opts = chart.options || {}
    const pluginsOpt = opts.plugins || {}
    const type = String(cfg.type || '')
    const radial = type === 'pie' || type === 'doughnut'
    const indexAxis = opts.indexAxis === 'y' ? 'y' : 'x'
    const area = chart.chartArea

    const num = (val, fallback = 0) => (typeof val === 'number' && Number.isFinite(val) ? val : fallback)
    const readFont = (fontSpec) => {
      const f = fontSpec || {}
      const family = String(f.family || opts.font?.family || 'Arial')
        .split(',')[0]
        .trim()
        .replace(/^['"]|['"]$/g, '')
      if (family) fontFamilies.add(family)
      return {
        family: family || 'Arial',
        sizePt: num(f.size, 12) * pt,
        bold: f.weight === 'bold' || Number(f.weight) >= 600,
        italic: f.style === 'italic'
      }
    }

    const resolveColor = (value, key) => {
      if (typeof value !== 'string' || !CSS.supports('color', value) || !probeCtx) {
        flag(key + ':gradient-pattern-or-invalid-color')
        return ['000000', 1]
      }
      probeCtx.clearRect(0, 0, 1, 1)
      probeCtx.fillStyle = value
      probeCtx.fillRect(0, 0, 1, 1)
      const data = probeCtx.getImageData(0, 0, 1, 1).data
      const hex = Array.from(data.slice(0, 3), (c) => c.toString(16).padStart(2, '0'))
        .join('')
        .toUpperCase()
      return [hex, data[3] / 255]
    }

    const localPluginIds = Array.from(cfg.plugins || [], (p) => String(p?.id || 'anonymous'))
    const registryItems = C?.registry?.plugins?.items
    if (!registryItems || typeof chart.isPluginEnabled !== 'function') {
      flag('plugin-registry-unavailable')
    }
    const globalPluginIds = Object.keys(registryItems || {}).filter(
      (key) => !builtinPlugins.has(key) && chart.isPluginEnabled?.(key)
    )
    const pluginIds = Array.from(new Set(localPluginIds.concat(globalPluginIds)))
    pluginIds.forEach((id) => flag('plugin:' + id))

    for (let node = el; node && node !== root; node = node.parentElement) {
      const style = getComputedStyle(node)
      if (
        style.opacity !== '1' ||
        style.transform !== 'none' ||
        style.filter !== 'none' ||
        style.clipPath !== 'none' ||
        style.mixBlendMode !== 'normal'
      ) {
        flag('canvas-compositing')
      }
    }
    if (
      !area ||
      !chart.width ||
      !chart.height ||
      Math.abs(chart.width - rect.width) > 1.5 ||
      Math.abs(chart.height - rect.height) > 1.5
    ) {
      flag('canvas-geometry')
    }

    const seen = new WeakSet()
    const scanRaw = (value, pathKey) => {
      if (typeof value === 'function') {
        flag('callback:' + pathKey)
        return
      }
      if (!value || typeof value !== 'object' || seen.has(value)) return
      seen.add(value)
      if (value instanceof CanvasGradient || value instanceof CanvasPattern) {
        flag('gradient-or-pattern:' + pathKey)
        return
      }
      for (const [k, v] of Object.entries(value)) {
        if (['data', '_chartjs', 'tooltip', 'animation', 'animations', 'transitions'].includes(k)) {
          continue
        }
        if (
          k === 'borderRadius' &&
          (typeof v === 'object' && v !== null
            ? Object.values(v).some((item) => Number(item) > 0)
            : Number(v) > 0)
        ) {
          flag('borderRadius:' + pathKey)
        }
        scanRaw(v, pathKey + '.' + k)
      }
    }

    for (const key of ['color', 'borderColor', 'backgroundColor', 'elements', 'datasets', 'layout']) {
      scanRaw(raw[key], key)
    }
    if (pluginsOpt.title?.display || pluginsOpt.subtitle?.display) flag('chart-title')
    if (pluginsOpt.datalabels && pluginsOpt.datalabels.display !== false) flag('custom-data-labels')
    if (radial && (num(opts.rotation, 0) !== 0 || num(opts.circumference, 360) !== 360)) {
      flag('partial-or-rotated-circle')
    }

    const axes = Object.values(chart.scales || {}).map((scale) => {
      const q = scale.options || {}
      const ticksOpt = q.ticks || {}
      const gridOpt = q.grid || {}
      const rawScale = raw.scales?.[scale.id] || {}
      const rawTicks = rawScale.ticks || {}

      if (
        !isDefaultTickFormatter(rawTicks.callback) &&
        rawTicks.callback !== C?.registry?.getScale?.(scale.type)?.defaults?.ticks?.callback
      ) {
        flag('callback:' + scale.id + '.ticks.callback')
      }
      for (const key of ['font', 'color', 'backdropColor', 'textStrokeColor']) {
        scanRaw(rawTicks[key], scale.id + '.ticks.' + key)
      }
      for (const key of ['color', 'lineWidth', 'borderDash']) {
        scanRaw(rawScale.grid?.[key], scale.id + '.grid.' + key)
      }

      const expectedPosition = scale.axis === 'x' ? 'bottom' : 'left'
      const actualPosition = q.position || expectedPosition
      if (
        q.reverse ||
        q.title?.display ||
        scale.labelRotation ||
        actualPosition !== expectedPosition ||
        !['category', 'linear'].includes(scale.type) ||
        q.stacked === 'single'
      ) {
        flag('special-axis:' + scale.id)
      }

      const tickList = Array.from(scale.ticks || [])
      if (tickList.some((tick) => Array.isArray(tick.label))) {
        flag('multiline-ticks')
      }
      const [gridColor, gridAlpha] = resolveColor(gridOpt.color || 'transparent', 'grid')
      const [tickColor, tickAlpha] = resolveColor(ticksOpt.color || '#666666', 'ticks')
      const stepSize =
        num(ticksOpt.stepSize, 0) > 0
          ? num(ticksOpt.stepSize)
          : tickList.length > 1 && scale.type === 'linear'
            ? Math.abs(tickList[1].value - tickList[0].value)
            : null

      return {
        id: String(scale.id),
        axis: scale.axis === 'y' ? 'y' : 'x',
        type: String(scale.type || ''),
        min: num(scale.min),
        max: num(scale.max),
        stepSize,
        display: q.display !== false,
        gridVisible: gridOpt.display !== false && gridOpt.drawOnChartArea !== false,
        gridColor,
        gridAlpha,
        gridWidthPt: num(gridOpt.lineWidth, 1) * pt,
        tickColor,
        tickAlpha,
        tickFont: readFont(ticksOpt.font),
        numberFormat: 'General',
        tickLabels: tickList.map((tick) => String(tick.label ?? ''))
      }
    })

    if (axes.filter((a) => a.axis === 'x').length > 1 || axes.filter((a) => a.axis === 'y').length > 1) {
      flag('multiple-axes')
    }
    const stacked = Object.values(chart.scales || {}).some((s) => s.options?.stacked === true)
    const labels = Array.from(chart.data?.labels || [], (label) => {
      if (Array.isArray(label) || (typeof label === 'object' && label !== null)) {
        flag('complex-category')
      }
      return String(label ?? '')
    })

    const series = (chart.data?.datasets || []).map((dataset, dsIndex) => {
      scanRaw(dataset, 'dataset' + dsIndex)
      const meta = chart.getDatasetMeta(dsIndex)
      const lineOpts = meta?.dataset?.options || {}
      if (meta?.type !== type || (dataset.indexAxis && dataset.indexAxis !== indexAxis)) {
        flag('mixed-chart')
      }
      if (!chart.isDatasetVisible(dsIndex) || dataset.hidden) {
        flag('hidden-series')
      }
      if (
        dataset.segment ||
        dataset.fill ||
        dataset.stepped ||
        dataset.tension ||
        dataset.borderDash?.length ||
        lineOpts.tension ||
        lineOpts.stepped ||
        lineOpts.fill ||
        lineOpts.borderDash?.length
      ) {
        flag('special-series-style')
      }

      const values = Array.from(dataset.data || [], (rawVal, ptIndex) => {
        if (rawVal == null) return null
        const parsed = meta?.controller?.getParsed?.(ptIndex)
        const val = radial ? parsed : parsed?.[indexAxis === 'y' ? 'x' : 'y']
        if (Array.isArray(rawVal) || typeof rawVal === 'object' || !Number.isFinite(val)) {
          flag('complex-or-invalid-data')
          return null
        }
        return val
      })

      const points = (meta?.data || []).map((elem, ptIndex) => {
        const elemOpts = elem?.options || {}
        if (!chart.getDataVisibility(ptIndex) || elem?.hidden) {
          flag('hidden-point')
        }
        if (
          elemOpts.borderRadius &&
          (typeof elemOpts.borderRadius === 'object'
            ? Object.values(elemOpts.borderRadius).some((v) => Number(v) > 0)
            : Number(elemOpts.borderRadius) > 0)
        ) {
          flag('borderRadius')
        }
        if (
          elemOpts.offset ||
          elemOpts.spacing ||
          (elemOpts.pointStyle && elemOpts.pointStyle !== 'circle') ||
          typeof elemOpts.borderWidth === 'object'
        ) {
          flag('special-point-style')
        }
        const [fillColor, fillAlpha] = resolveColor(elemOpts.backgroundColor || 'transparent', 'fill')
        const [borderColor, borderAlpha] = resolveColor(elemOpts.borderColor || 'transparent', 'border')
        return {
          fillColor,
          fillAlpha,
          borderColor,
          borderAlpha,
          borderWidthPt: num(elemOpts.borderWidth, 0) * pt,
          radiusPt: num(elemOpts.radius, 0) * pt
        }
      })

      const [lineColor, lineAlpha] = resolveColor(lineOpts.borderColor || 'transparent', 'line')
      return {
        name: String(dataset.label ?? 'Series ' + (dsIndex + 1)),
        values,
        points,
        numberFormat: 'General',
        lineColor,
        lineAlpha,
        lineWidthPt: num(lineOpts.borderWidth, 0) * pt,
        stack: String(dataset.stack ?? '')
      }
    })

    const legendOpt = pluginsOpt.legend || {}
    const legendLabels = legendOpt.labels || {}
    const [legendColor, legendAlpha] = resolveColor(legendLabels.color || '#666666', 'legend')
    if (
      legendOpt.title?.display ||
      legendOpt.reverse ||
      legendLabels.filter ||
      legendLabels.sort ||
      raw.plugins?.legend?.labels?.generateLabels
    ) {
      flag('special-legend')
    }
    const legend = {
      display: Boolean(legendOpt.display),
      position: String(legendOpt.position || 'top'),
      color: legendColor,
      alpha: legendAlpha,
      font: readFont(legendLabels.font)
    }
    const dataLabels = {
      display: false,
      position: 'bestFit',
      color: '000000',
      font: readFont(opts.font),
      numberFormat: 'General'
    }

    const rawCutout = opts.cutout
    if (radial && rawCutout && !(typeof rawCutout === 'string' && /^\d+(\.\d+)?%$/.test(rawCutout))) {
      flag('non-percent-cutout')
    }

    output.push({
      sourceId,
      type,
      bounds,
      chartArea: {
        x: bounds.x + num(area?.left) * sx,
        y: bounds.y + num(area?.top) * sy,
        w: num(area?.width) * sx,
        h: num(area?.height) * sy
      },
      canReplaceExtractedImage:
        el.dataset.pptxExtractedImage === '1' && !el.hasAttribute('data-pptx-static-background-image'),
      indexAxis,
      stacked,
      labels,
      series,
      axes,
      legend,
      dataLabels,
      fontFamilies: Array.from(fontFamilies),
      pluginIds,
      localPluginIds,
      globalPluginIds,
      unsupportedFeatures: Array.from(unsupported),
      cutoutPercent: radial ? num(parseFloat(String(rawCutout ?? '0')), 0) : 0,
      rotationDeg: num(opts.rotation, 0)
    })
  }

  return output
})()`
}

export function normalizeExtractedChartSnapshots(raw: unknown): ChartSnapshot[] {
  if (!Array.isArray(raw)) return []
  const isStringArray = (value: unknown): value is string[] =>
    Array.isArray(value) && value.every((item) => typeof item === 'string')

  return raw.filter((candidate): candidate is ChartSnapshot => {
    if (!candidate || typeof candidate !== 'object') return false
    const chart = candidate as ChartSnapshot
    return (
      typeof chart.sourceId === 'string' &&
      typeof chart.type === 'string' &&
      typeof chart.canReplaceExtractedImage === 'boolean' &&
      [chart.bounds, chart.chartArea].every(
        (box) => Boolean(box) && [box.x, box.y, box.w, box.h].every(Number.isFinite)
      ) &&
      [
        chart.labels,
        chart.pluginIds,
        chart.localPluginIds,
        chart.globalPluginIds,
        chart.unsupportedFeatures,
        chart.fontFamilies
      ].every(isStringArray) &&
      Array.isArray(chart.series) &&
      chart.series.every(
        (s) =>
          Boolean(s) &&
          typeof s.name === 'string' &&
          Array.isArray(s.values) &&
          s.values.every((n) => n === null || Number.isFinite(n)) &&
          Array.isArray(s.points)
      ) &&
      Array.isArray(chart.axes) &&
      Boolean(chart.legend) &&
      Boolean(chart.dataLabels)
    )
  })
}

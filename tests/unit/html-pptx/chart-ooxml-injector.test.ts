import fs from 'fs'
import os from 'os'
import path from 'path'
import { afterEach, describe, expect, it } from 'vitest'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { buildExtractPptxChartsScript } from '../../../src/main/io/html-pptx/chart-extractor'
import { decideChartFidelity } from '../../../src/main/io/html-pptx/chart-fidelity'
import { buildChartRelsXml, buildChartXml } from '../../../src/main/io/html-pptx/chart-ooxml'
import { injectNativeChartsIntoPptx } from '../../../src/main/io/html-pptx/chart-ooxml-injector'
import {
  buildChartWorkbook,
  columnIndexToExcelName
} from '../../../src/main/io/html-pptx/chart-workbook'
import type { ChartSnapshot, SlideChartSidecar } from '../../../src/main/io/html-pptx/chart-types'

const tempDirs: string[] = []

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()
    if (dir && fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  }
})

const makeBarChart = (overrides: Partial<ChartSnapshot> = {}): ChartSnapshot => ({
  sourceId: 'revenue-bar-chart',
  type: 'bar',
  bounds: { x: 0.533333, y: 2.833333, w: 7.133333, h: 4.133333 },
  chartArea: { x: 1.0, y: 3.1, w: 6.4, h: 3.4 },
  canReplaceExtractedImage: true,
  indexAxis: 'x',
  stacked: false,
  labels: ['2021', '2022', '2023', '2024', '2025E'],
  series: [
    {
      name: '渗透率',
      values: [23.5, 34.9, 47.3, 57.3, 66.0],
      points: [
        { fillColor: '4A7C9B', fillAlpha: 1, borderColor: '4A7C9B', borderAlpha: 0, borderWidthPt: 0, radiusPt: 0 },
        { fillColor: '4AA8D8', fillAlpha: 1, borderColor: '4AA8D8', borderAlpha: 0, borderWidthPt: 0, radiusPt: 0 },
        { fillColor: '38BDF8', fillAlpha: 1, borderColor: '38BDF8', borderAlpha: 0, borderWidthPt: 0, radiusPt: 0 },
        { fillColor: '22D3EE', fillAlpha: 1, borderColor: '22D3EE', borderAlpha: 0, borderWidthPt: 0, radiusPt: 0 },
        { fillColor: '11384B', fillAlpha: 1, borderColor: '22D3EE', borderAlpha: 1, borderWidthPt: 1.5, radiusPt: 0 }
      ],
      numberFormat: '0.0"%"',
      lineColor: '000000',
      lineAlpha: 0,
      lineWidthPt: 0,
      stack: ''
    }
  ],
  axes: [
    {
      id: 'x',
      axis: 'x',
      type: 'category',
      min: 0,
      max: 4,
      stepSize: null,
      display: true,
      gridVisible: false,
      gridColor: '000000',
      gridAlpha: 0,
      gridWidthPt: 0,
      tickColor: 'E2E8F0',
      tickAlpha: 1,
      tickFont: { family: 'SmartDriveSans', sizePt: 12, bold: true, italic: false },
      numberFormat: 'General',
      tickLabels: ['2021', '2022', '2023', '2024', '2025E']
    },
    {
      id: 'y',
      axis: 'y',
      type: 'linear',
      min: 0,
      max: 80,
      stepSize: 10,
      display: true,
      gridVisible: true,
      gridColor: '29445F',
      gridAlpha: 0.65,
      gridWidthPt: 0.75,
      tickColor: '94A3B8',
      tickAlpha: 1,
      tickFont: { family: 'SmartDriveSans', sizePt: 11, bold: false, italic: false },
      numberFormat: '0"%"',
      tickLabels: ['0', '10', '20', '30', '40', '50', '60', '70', '80']
    }
  ],
  legend: {
    display: false,
    position: 'top',
    color: 'CBD5E1',
    alpha: 1,
    font: { family: 'SmartDriveSans', sizePt: 11, bold: false, italic: false }
  },
  dataLabels: {
    display: false,
    position: 'bestFit',
    color: '000000',
    font: { family: 'SmartDriveSans', sizePt: 11, bold: false, italic: false },
    numberFormat: 'General'
  },
  fontFamilies: ['SmartDriveSans'],
  pluginIds: [],
  localPluginIds: [],
  globalPluginIds: [],
  unsupportedFeatures: [],
  cutoutPercent: 0,
  rotationDeg: 0,
  ...overrides
})

const createMinimalPptxWithChartPic = (pptxPath: string, chart: ChartSnapshot): void => {
  const x = Math.round(chart.bounds.x * 914400)
  const y = Math.round(chart.bounds.y * 914400)
  const cx = Math.round(chart.bounds.w * 914400)
  const cy = Math.round(chart.bounds.h * 914400)

  const contentTypes =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
    '<Default Extension="xml" ContentType="application/xml"/>' +
    '<Default Extension="png" ContentType="image/png"/>' +
    '<Override PartName="/ppt/slides/slide1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>' +
    '</Types>'

  const slideXml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">' +
    '<p:cSld><p:spTree>' +
    '<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>' +
    '<p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>' +
    '<p:pic><p:nvPicPr><p:cNvPr id="2" name="Image 2"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="rId1"/><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="12192000" cy="6858000"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>' +
    `<p:pic><p:nvPicPr><p:cNvPr id="15" name="Image 15"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="rId2"/><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr><a:xfrm><a:off x="${x}" y="${y}"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>` +
    '<p:sp><p:nvSpPr><p:cNvPr id="16" name="TextBox 16"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="100" y="100"/><a:ext cx="500" cy="200"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr><p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:t>Title</a:t></a:r></a:p></p:txBody></p:sp>' +
    '</p:spTree></p:cSld></p:sld>'

  const slideRels =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/image1.png"/>' +
    '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/image2.png"/>' +
    '</Relationships>'

  const pngStub = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  fs.writeFileSync(
    pptxPath,
    zipSync({
      '[Content_Types].xml': strToU8(contentTypes),
      'ppt/slides/slide1.xml': strToU8(slideXml),
      'ppt/slides/_rels/slide1.xml.rels': strToU8(slideRels),
      'ppt/media/image1.png': [pngStub, { level: 0 }],
      'ppt/media/image2.png': [pngStub, { level: 0 }]
    })
  )
}

describe('chart-workbook, chart-fidelity, chart-ooxml & chart-ooxml-injector', () => {
  it('converts 0-based Excel column indices accurately across single, double and max columns', () => {
    expect(columnIndexToExcelName(0)).toBe('A')
    expect(columnIndexToExcelName(25)).toBe('Z')
    expect(columnIndexToExcelName(26)).toBe('AA')
    expect(columnIndexToExcelName(701)).toBe('ZZ')
    expect(columnIndexToExcelName(16383)).toBe('XFD')
    expect(() => columnIndexToExcelName(-1)).toThrow(RangeError)
    expect(() => columnIndexToExcelName(16384)).toThrow(RangeError)
  })

  it('builds a valid Office .xlsx embedded workbook with XML escaping and number formats', () => {
    const chart = makeBarChart({
      labels: ['Q1 & Q2', '2022', '2023', '2024', '2025E']
    })
    const xlsx = buildChartWorkbook(chart)
    const entries = unzipSync(xlsx)

    expect(Object.keys(entries).sort()).toEqual([
      '[Content_Types].xml',
      '_rels/.rels',
      'xl/_rels/workbook.xml.rels',
      'xl/styles.xml',
      'xl/workbook.xml',
      'xl/worksheets/sheet1.xml'
    ])
    const sheetXml = strFromU8(entries['xl/worksheets/sheet1.xml'])
    expect(sheetXml).toContain('<dimension ref="A1:B6"/>')
    expect(sheetXml).toContain('Q1 &amp; Q2')
    expect(sheetXml).toContain('<v>23.5</v>')
    expect(sheetXml).toContain('<v>66</v>')

    const stylesXml = strFromU8(entries['xl/styles.xml'])
    expect(stylesXml).toContain('formatCode="0.0&quot;%&quot;"')
  })

  it('enforces strict Fidelity Gate: default preserve keeps image, P03 custom plugins stay raster, clean standard charts upgrade', () => {
    const standardBar = makeBarChart()
    expect(decideChartFidelity(standardBar, 'preserve')).toEqual({
      action: 'preserve',
      reason: 'mode-preserve'
    })
    expect(decideChartFidelity(standardBar, 'editable').action).toBe('native')

    const p03Custom = makeBarChart({
      sourceId: 'sd03-penetration-chart',
      pluginIds: ['sd03MajorityThreshold', 'sd03BarValueLabels'],
      localPluginIds: ['sd03MajorityThreshold', 'sd03BarValueLabels'],
      unsupportedFeatures: ['plugin:sd03MajorityThreshold', 'plugin:sd03BarValueLabels']
    })
    expect(decideChartFidelity(p03Custom, 'editable')).toEqual({
      action: 'preserve',
      reason: 'custom-plugins:sd03MajorityThreshold,sd03BarValueLabels'
    })

    const roundedBar = makeBarChart({
      unsupportedFeatures: ['borderRadius']
    })
    expect(decideChartFidelity(roundedBar, 'editable')).toEqual({
      action: 'preserve',
      reason: 'unsupported-features:borderRadius'
    })

    const backgroundCanvas = makeBarChart({ canReplaceExtractedImage: false })
    expect(decideChartFidelity(backgroundCanvas, 'editable')).toEqual({
      action: 'preserve',
      reason: 'image-not-replaceable'
    })
  })

  it('generates ECMA-376 valid XML for bar, line, pie and doughnut charts with per-point styles and embedded font', () => {
    const barXml = buildChartXml(makeBarChart())
    expect(barXml).toContain('<c:barChart><c:barDir val="col"/><c:grouping val="clustered"/>')
    expect(barXml).toContain('<c:dPt><c:idx val="4"/><c:spPr><a:solidFill><a:srgbClr val="11384B">')
    expect(barXml).toContain('<a:srgbClr val="22D3EE"><a:alpha val="100000"/>')
    expect(barXml).toContain('<a:latin typeface="SmartDriveSans"/><a:ea typeface="SmartDriveSans"/>')
    expect(barXml).toContain('<c:externalData r:id="rId1"><c:autoUpdate val="0"/></c:externalData>')
    // ECMA-376 CT_Scaling mandates max before min
    expect(barXml.indexOf('<c:max val="80"/>')).toBeLessThan(barXml.indexOf('<c:min val="0"/>'))

    const lineChart = makeBarChart({
      type: 'line',
      series: [
        {
          name: 'Trend',
          values: [10, 20, 30, 40, 50],
          points: Array.from({ length: 5 }, () => ({
            fillColor: '22D3EE',
            fillAlpha: 1,
            borderColor: 'F8FAFC',
            borderAlpha: 1,
            borderWidthPt: 1.5,
            radiusPt: 3
          })),
          numberFormat: '0',
          lineColor: '22D3EE',
          lineAlpha: 1,
          lineWidthPt: 2.25,
          stack: ''
        }
      ]
    })
    const lineXml = buildChartXml(lineChart)
    expect(lineXml).toContain('<c:lineChart><c:grouping val="standard"/>')
    expect(lineXml).toContain('<c:symbol val="circle"/><c:size val="6"/>')

    const doughnutChart = makeBarChart({
      type: 'doughnut',
      axes: [],
      cutoutPercent: 60,
      legend: {
        display: true,
        position: 'right',
        color: 'CBD5E1',
        alpha: 1,
        font: { family: 'SmartDriveSans', sizePt: 11, bold: false, italic: false }
      }
    })
    const doughnutXml = buildChartXml(doughnutChart)
    expect(doughnutXml).toContain('<c:doughnutChart><c:varyColors val="1"/>')
    expect(doughnutXml).toContain('<c:holeSize val="60"/>')
    expect(doughnutXml).toContain('<c:legendPos val="r"/>')

    const relsXml = buildChartRelsXml('../embeddings/chart1.xlsx')
    expect(relsXml).toContain('Target="../embeddings/chart1.xlsx"')
  })

  it('atomically upgrades eligible chart pictures in-place while leaving preserve mode and custom charts untouched', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'amy-native-chart-'))
    tempDirs.push(dir)
    const pptxPath = path.join(dir, 'deck.pptx')
    const chart = makeBarChart()
    createMinimalPptxWithChartPic(pptxPath, chart)

    const sidecars: SlideChartSidecar[] = [{ pageId: 'p01', charts: [chart] }]

    // 1. Preserve mode performs zero writes (byte-for-byte identical)
    const beforeBytes = fs.readFileSync(pptxPath)
    const preserveSummary = injectNativeChartsIntoPptx(pptxPath, sidecars, { mode: 'preserve' })
    expect(preserveSummary.upgraded).toBe(0)
    expect(preserveSummary.preserved).toBe(1)
    expect(fs.readFileSync(pptxPath)).toEqual(beforeBytes)

    // 2. Editable mode replaces matched <p:pic id="15"> with <p:graphicFrame> preserving z-order & geometry
    const summary = injectNativeChartsIntoPptx(pptxPath, sidecars, { mode: 'editable' })
    expect(summary).toEqual({ upgraded: 1, preserved: 0, reasons: [] })

    const updated = unzipSync(new Uint8Array(fs.readFileSync(pptxPath)))
    expect(updated['ppt/charts/chart1.xml']).toBeDefined()
    expect(updated['ppt/charts/_rels/chart1.xml.rels']).toBeDefined()
    expect(updated['ppt/embeddings/chart1.xlsx']).toBeDefined()

    const updatedSlide = strFromU8(updated['ppt/slides/slide1.xml'])
    expect(updatedSlide).toContain('<p:graphicFrame')
    expect(updatedSlide).toContain('<c:chart r:id="rId3"/>')
    // Background image id="2" stays first, graphicFrame replaces pic id="15" before TextBox id="16"
    expect(updatedSlide.indexOf('name="Image 2"')).toBeLessThan(updatedSlide.indexOf('<p:graphicFrame'))
    expect(updatedSlide.indexOf('<p:graphicFrame')).toBeLessThan(updatedSlide.indexOf('name="TextBox 16"'))
    expect(updatedSlide).not.toContain('name="Image 15"')

    const updatedRels = strFromU8(updated['ppt/slides/_rels/slide1.xml.rels'])
    expect(updatedRels).toContain('Id="rId3"')
    expect(updatedRels).toContain('Target="../charts/chart1.xml"')

    const updatedTypes = strFromU8(updated['[Content_Types].xml'])
    expect(updatedTypes).toContain('Extension="xlsx"')
    expect(updatedTypes).toContain('PartName="/ppt/charts/chart1.xml"')

    // Embedded workbook inside PPTX is itself a valid XLSX ZIP
    const embeddedWb = unzipSync(updated['ppt/embeddings/chart1.xlsx'])
    expect(strFromU8(embeddedWb['xl/worksheets/sheet1.xml'])).toContain('<v>57.3</v>')
  })

  it('builds a syntactically valid browser chart extraction script', () => {
    const script = buildExtractPptxChartsScript({
      captureWidthPx: 1600,
      captureHeightPx: 900,
      slideWidthIn: 13.3333333333,
      slideHeightIn: 7.5
    })
    expect(() => new Function(script)).not.toThrow()
  })
})

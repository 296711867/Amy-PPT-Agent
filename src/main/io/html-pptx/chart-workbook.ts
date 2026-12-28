import { strToU8, zipSync, type Zippable } from 'fflate'
import type { ChartNumberFormat, ChartSnapshot } from './chart-types'

const XML_HEADER = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
const NS_MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
const NS_DOC_REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const NS_PKG_REL = 'http://schemas.openxmlformats.org/package/2006/relationships'

const SUPPORTED_NUMBER_FORMATS: readonly ChartNumberFormat[] = [
  'General',
  '0',
  '0.0',
  '0.00',
  '0%',
  '0.0%',
  '0.00%',
  '0"%"',
  '0.0"%"',
  '0.00"%"'
]

/**
 * Convert a 0-based column index (0..16383) to its Excel A1 column name (`A`..`XFD`).
 */
export function columnIndexToExcelName(index: number): string {
  if (!Number.isInteger(index) || index < 0 || index >= 16_384) {
    throw new RangeError('Excel column index must be an integer in 0..16383')
  }
  let n = index + 1
  let result = ''
  while (n > 0) {
    n -= 1
    result = String.fromCharCode(65 + (n % 26)) + result
    n = Math.floor(n / 26)
  }
  return result
}

const escapeSpreadsheetXml = (value: string): string =>
  value
    .replace(/_x(?=[0-9a-f]{4}_)/gi, '_x005F_x')
    .replace(
      /[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]|[\ud800-\udfff]/gu,
      (ch) => `_x${ch.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0')}_`
    )
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
    .replace(/\r/g, '&#13;')

const buildInlineStringCell = (cellRef: string, value: string): string => {
  if (value.length > 32_767) {
    throw new RangeError('Excel cell text exceeds 32767 characters')
  }
  return `<c r="${cellRef}" t="inlineStr"><is><t xml:space="preserve">${escapeSpreadsheetXml(value)}</t></is></c>`
}

/**
 * Build a minimal, Office-compliant embedded `.xlsx` workbook backing a native
 * DrawingML chart (`Sheet1` with Column A = Category labels, Columns B.. = Series values).
 */
export function buildChartWorkbook(chart: ChartSnapshot): Uint8Array {
  const { labels, series } = chart
  if (
    labels.length === 0 ||
    series.length === 0 ||
    labels.length > 1_048_575 ||
    series.length > 16_383 ||
    series.some((s) => s.values.length !== labels.length)
  ) {
    throw new RangeError('Invalid Excel chart dimensions')
  }

  const seriesColumns = series.map((_, index) => columnIndexToExcelName(index + 1))
  const styleIndices = series.map((s) => {
    const idx = SUPPORTED_NUMBER_FORMATS.indexOf(s.numberFormat)
    if (idx < 0) {
      throw new RangeError(`Unsupported Excel number format: ${s.numberFormat}`)
    }
    return idx
  })

  const rows: string[] = [
    `<row r="1">${buildInlineStringCell('A1', 'Category')}${series
      .map((s, j) => buildInlineStringCell(`${seriesColumns[j]}1`, s.name))
      .join('')}</row>`
  ]

  labels.forEach((label, rowIdx) => {
    const rowNum = rowIdx + 2
    const cells: string[] = [buildInlineStringCell(`A${rowNum}`, label)]
    series.forEach((s, colIdx) => {
      const value = s.values[rowIdx]
      if (value === null) return
      if (!Number.isFinite(value)) {
        throw new RangeError(`Non-finite chart value at row ${rowNum}, series "${s.name}"`)
      }
      cells.push(`<c r="${seriesColumns[colIdx]}${rowNum}" s="${styleIndices[colIdx]}" t="n"><v>${value}</v></c>`)
    })
    rows.push(`<row r="${rowNum}">${cells.join('')}</row>`)
  })

  const files: Zippable = {}
  const putXml = (entryPath: string, body: string): void => {
    files[entryPath] = strToU8(XML_HEADER + body)
  }

  putXml(
    '[Content_Types].xml',
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
      '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>' +
      '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
      '</Types>'
  )

  putXml(
    '_rels/.rels',
    `<Relationships xmlns="${NS_PKG_REL}">` +
      `<Relationship Id="rId1" Type="${NS_DOC_REL}/officeDocument" Target="xl/workbook.xml"/>` +
      '</Relationships>'
  )

  putXml(
    'xl/workbook.xml',
    `<workbook xmlns="${NS_MAIN}" xmlns:r="${NS_DOC_REL}">` +
      '<bookViews><workbookView activeTab="0"/></bookViews>' +
      '<sheets><sheet name="Sheet1" sheetId="1" r:id="rId1"/></sheets>' +
      '</workbook>'
  )

  putXml(
    'xl/_rels/workbook.xml.rels',
    `<Relationships xmlns="${NS_PKG_REL}">` +
      `<Relationship Id="rId1" Type="${NS_DOC_REL}/worksheet" Target="worksheets/sheet1.xml"/>` +
      `<Relationship Id="rId2" Type="${NS_DOC_REL}/styles" Target="styles.xml"/>` +
      '</Relationships>'
  )

  const customNumFmts = SUPPORTED_NUMBER_FORMATS.slice(1)
    .map((fmt, idx) => `<numFmt numFmtId="${164 + idx}" formatCode="${escapeSpreadsheetXml(fmt)}"/>`)
    .join('')
  const cellXfs = SUPPORTED_NUMBER_FORMATS.map(
    (_, idx) =>
      `<xf numFmtId="${idx > 0 ? 163 + idx : 0}" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>`
  ).join('')

  putXml(
    'xl/styles.xml',
    `<styleSheet xmlns="${NS_MAIN}">` +
      `<numFmts count="${SUPPORTED_NUMBER_FORMATS.length - 1}">${customNumFmts}</numFmts>` +
      '<fonts count="1"><font><sz val="11"/><name val="Calibri"/><family val="2"/></font></fonts>' +
      '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>' +
      '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' +
      '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
      `<cellXfs count="${SUPPORTED_NUMBER_FORMATS.length}">${cellXfs}</cellXfs>` +
      '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>' +
      '</styleSheet>'
  )

  const lastCol = seriesColumns[seriesColumns.length - 1]
  putXml(
    'xl/worksheets/sheet1.xml',
    `<worksheet xmlns="${NS_MAIN}">` +
      `<dimension ref="A1:${lastCol}${labels.length + 1}"/>` +
      '<sheetViews><sheetView workbookViewId="0"/></sheetViews>' +
      '<sheetFormatPr defaultRowHeight="15"/>' +
      `<sheetData>${rows.join('')}</sheetData>` +
      '</worksheet>'
  )

  return zipSync(files, { level: 6 })
}

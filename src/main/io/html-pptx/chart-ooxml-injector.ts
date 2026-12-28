import fs from 'fs'
import path from 'path'
import { randomUUID } from 'crypto'
import { load, type CheerioAPI } from 'cheerio'
import {
  strFromU8,
  strToU8,
  unzipSync,
  zipSync,
  type Zippable
} from 'fflate'

import type {
  ChartSnapshot,
  ChartUpgradeSummary,
  NativeChartMode,
  SlideChartSidecar
} from './chart-types'

import { decideChartFidelity } from './chart-fidelity'
import { buildChartXml, buildChartRelsXml } from './chart-ooxml'
import { buildChartWorkbook } from './chart-workbook'

const XML_HEADER = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'

const NS_PRESENTATION =
  'http://schemas.openxmlformats.org/presentationml/2006/main'

const NS_DRAWING =
  'http://schemas.openxmlformats.org/drawingml/2006/main'

const NS_CHART =
  'http://schemas.openxmlformats.org/drawingml/2006/chart'

const NS_REL =
  'http://schemas.openxmlformats.org/officeDocument/2006/relationships'

const NS_PACKAGE_REL =
  'http://schemas.openxmlformats.org/package/2006/relationships'

const NS_CONTENT_TYPES =
  'http://schemas.openxmlformats.org/package/2006/content-types'

const REL_CHART = `${NS_REL}/chart`
const REL_IMAGE = `${NS_REL}/image`
const REL_PACKAGE = `${NS_REL}/package`

const CONTENT_TYPE_CHART =
  'application/vnd.openxmlformats-officedocument.drawingml.chart+xml'

const CONTENT_TYPE_XLSX =
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'

const CONTENT_TYPES_PATH = '[Content_Types].xml'

const EMU_PER_INCH = 914400
const PICTURE_MATCH_TOLERANCE_EMU = 36000

const MAX_DRAWING_ID = 4294967295

type ArchiveEntries = Record<string, Uint8Array>

interface PptxGeometry {
  x: number
  y: number
  cx: number
  cy: number
}

interface PictureCandidate {
  start: number
  end: number
  shapeId: number
  imageRelId: string
  geometry: PptxGeometry
  safeToReplace: boolean
}

interface NativeChartCandidate {
  pageId: string
  slideNumber: number
  chart: ChartSnapshot
}

interface PreparedReplacement {
  candidate: NativeChartCandidate
  picture: PictureCandidate
}

interface ChartPartNames {
  number: number
  chartPath: string
  chartRelsPath: string
  workbookPath: string
  slideTarget: string
  workbookTarget: string
}

interface CommittedChart {
  candidate: NativeChartCandidate
  partNames: ChartPartNames
  frameId: number
  slideRelId: string
  geometry: PptxGeometry
}

interface SlideMutation {
  slidePath: string
  slideRelsPath: string
  slideXml: string
  slideRelsXml: string
  charts: CommittedChart[]
}

interface XmlReplacement {
  start: number
  end: number
  xml: string
}

interface PackageRelationship {
  id: string
  type: string
  target: string
  external: boolean
}

export interface InjectNativeChartsOptions {
  mode: NativeChartMode
}

const createSummary = (): ChartUpgradeSummary => ({
  upgraded: 0,
  preserved: 0,
  reasons: []
})

const recordPreserved = (
  summary: ChartUpgradeSummary,
  candidate: NativeChartCandidate,
  reason: string
): void => {
  summary.preserved += 1

  summary.reasons.push({
    pageId: candidate.pageId,
    sourceId: candidate.chart.sourceId,
    reason
  })
}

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

const isZipArchive = (bytes: Uint8Array): boolean =>
  bytes.byteLength >= 4 &&
  bytes[0] === 0x50 &&
  bytes[1] === 0x4b &&
  bytes[2] === 0x03 &&
  bytes[3] === 0x04

const getSlidePath = (slideNumber: number): string =>
  `ppt/slides/slide${slideNumber}.xml`

const getSlideRelsPath = (slideNumber: number): string =>
  `ppt/slides/_rels/slide${slideNumber}.xml.rels`

const readXmlPart = (
  entries: ArchiveEntries,
  partName: string
): string => {
  const bytes = entries[partName]

  if (!bytes || bytes.length === 0) {
    throw new Error(`Missing OOXML part: ${partName}`)
  }

  return strFromU8(bytes)
}

const parseInteger = (value: string | undefined): number | null => {
  if (value === undefined || !/^-?\d+$/.test(value)) {
    return null
  }

  const number = Number(value)

  return Number.isSafeInteger(number) ? number : null
}

const parsePositiveInteger = (
  value: string | undefined
): number | null => {
  const number = parseInteger(value)

  return number !== null && number > 0 ? number : null
}

/**
 * Cheerio is already a project dependency.
 *
 * XML mode preserves OOXML case and namespace prefixes.
 * Source offsets are required for surgical replacement of picture nodes.
 */
const parseXml = (xml: string): CheerioAPI =>
  load(
    xml,
    {
      xml: {
        xmlMode: true,
        decodeEntities: true,
        withStartIndices: true,
        withEndIndices: true,
        lowerCaseTags: false,
        lowerCaseAttributeNames: false,
        recognizeSelfClosing: true
      }
    },
    false
  )

/**
 * Checks XML token nesting before processing an OOXML part.
 *
 * The HTML-compatible tree builder alone is insufficient because it may
 * recover from malformed input.
 */
const assertBalancedXml = (
  xml: string,
  expectedRoot: string,
  partName: string
): void => {
  const stack: string[] = []

  let index = 0
  let rootCount = 0
  let rootName = ''

  const fail = (message: string): never => {
    throw new Error(`Invalid XML in ${partName}: ${message}`)
  }

  while (index < xml.length) {
    const opening = xml.indexOf('<', index)

    if (opening < 0) {
      if (stack.length === 0 && xml.slice(index).trim()) {
        fail('Unexpected trailing content')
      }

      break
    }

    if (
      stack.length === 0 &&
      xml.slice(index, opening).replace(/^\uFEFF/, '').trim()
    ) {
      fail('Unexpected text outside the document element')
    }

    if (xml.startsWith('<!--', opening)) {
      const end = xml.indexOf('-->', opening + 4)

      if (end < 0) fail('Unterminated comment')

      index = end + 3
      continue
    }

    if (xml.startsWith('<?', opening)) {
      const end = xml.indexOf('?>', opening + 2)

      if (end < 0) fail('Unterminated processing instruction')

      index = end + 2
      continue
    }

    if (xml.startsWith('<![CDATA[', opening)) {
      if (stack.length === 0) {
        fail('CDATA outside the document element')
      }

      const end = xml.indexOf(']]>', opening + 9)

      if (end < 0) fail('Unterminated CDATA section')

      index = end + 3
      continue
    }

    if (xml.startsWith('<!', opening)) {
      fail('Unsupported declaration')
    }

    let cursor = opening + 1
    let quote = ''

    while (cursor < xml.length) {
      const char = xml[cursor]

      if (quote) {
        if (char === quote) quote = ''
      } else if (char === '"' || char === "'") {
        quote = char
      } else if (char === '>') {
        break
      } else if (char === '<') {
        fail('Unexpected opening bracket')
      }

      cursor += 1
    }

    if (cursor >= xml.length || quote) {
      fail('Unterminated tag')
    }

    const token = xml.slice(opening + 1, cursor).trim()

    if (token.startsWith('/')) {
      const name = token.slice(1).trim()

      if (!/^[A-Za-z_][\w:.-]*$/.test(name)) {
        fail('Invalid closing tag')
      }

      if (stack.pop() !== name) {
        fail(`Mismatched closing tag ${name}`)
      }
    } else {
      const match = /^([A-Za-z_][\w:.-]*)(?:\s|\/|$)/.exec(token)

      if (!match) {
        throw new Error(`Invalid opening tag in ${partName}`)
      }

      const name = match[1]

      if (stack.length === 0) {
        rootCount += 1
        rootName = name
      }

      if (!token.endsWith('/')) {
        stack.push(name)
      }
    }

    index = cursor + 1
  }

  if (stack.length !== 0) {
    fail(`Unclosed element ${stack[stack.length - 1]}`)
  }

  if (rootCount !== 1 || rootName !== expectedRoot) {
    fail(`Expected root ${expectedRoot}`)
  }
}

const parseCheckedXml = (
  xml: string,
  expectedRoot: string,
  partName: string
): CheerioAPI => {
  assertBalancedXml(xml, expectedRoot, partName)

  const $ = parseXml(xml)
  const roots = $.root().children()

  if (
    roots.length !== 1 ||
    roots.get(0)?.name !== expectedRoot
  ) {
    throw new Error(`Unexpected document root in ${partName}`)
  }

  return $
}

/**
 * Appends a child without reserializing the remaining document.
 * Supports both ordinary and self-closing package roots.
 */
const appendRootChild = (
  xml: string,
  rootName: string,
  childXml: string
): string => {
  const closingTag = `</${rootName}>`
  const closingIndex = xml.lastIndexOf(closingTag)

  if (closingIndex >= 0) {
    return (
      xml.slice(0, closingIndex) +
      childXml +
      xml.slice(closingIndex)
    )
  }

  const $ = parseCheckedXml(xml, rootName, rootName)
  const root = $.root().children().get(0)

  if (
    !root ||
    root.startIndex === null ||
    root.startIndex === undefined ||
    root.endIndex === null ||
    root.endIndex === undefined
  ) {
    throw new Error(`Cannot locate ${rootName} root offsets`)
  }

  const start = root.startIndex
  const end = root.endIndex + 1
  const originalRoot = xml.slice(start, end)

  if (!/\/\s*>$/.test(originalRoot)) {
    throw new Error(`Cannot append child to ${rootName}`)
  }

  const openingTag = originalRoot.replace(/\/\s*>$/, '>')

  return [
    xml.slice(0, start),
    openingTag,
    childXml,
    closingTag,
    xml.slice(end)
  ].join('')
}

const resolveRelationshipTarget = (
  ownerPart: string,
  target: string
): string => {
  if (
    !target ||
    /[\u0000-\u001f\\?#]/u.test(target) ||
    /^[A-Za-z][A-Za-z0-9+.-]*:/u.test(target)
  ) {
    throw new Error(`Invalid relationship target: ${target}`)
  }

  const resolved = target.startsWith('/')
    ? path.posix.normalize(target.slice(1))
    : path.posix.normalize(
        path.posix.join(path.posix.dirname(ownerPart), target)
      )

  if (
    resolved === '..' ||
    resolved.startsWith('../') ||
    resolved.startsWith('/')
  ) {
    throw new Error(`Relationship escapes the OOXML package: ${target}`)
  }

  return resolved
}

const parseRelationships = (
  xml: string,
  partName: string
): Map<string, PackageRelationship> => {
  const $ = parseCheckedXml(xml, 'Relationships', partName)
  const root = $.root().children().first()

  if (root.attr('xmlns') !== NS_PACKAGE_REL) {
    throw new Error(`Invalid relationship namespace in ${partName}`)
  }

  const relationships = new Map<string, PackageRelationship>()

  root.children('Relationship').each((_index, element) => {
    const node = $(element)
    const id = node.attr('Id')
    const type = node.attr('Type')
    const target = node.attr('Target')

    if (!id || !type || !target) {
      throw new Error(`Incomplete relationship in ${partName}`)
    }

    if (relationships.has(id)) {
      throw new Error(`Duplicate relationship ${id} in ${partName}`)
    }

    relationships.set(id, {
      id,
      type,
      target,
      external: node.attr('TargetMode') === 'External'
    })
  })

  return relationships
}

const relationshipExists = (
  entries: ArchiveEntries,
  ownerPart: string,
  relationship: PackageRelationship
): boolean => {
  if (relationship.external) return false

  const partName = resolveRelationshipTarget(
    ownerPart,
    relationship.target
  )

  return Boolean(entries[partName]?.length)
}

const collectShapeIds = ($: CheerioAPI): Set<number> => {
  const ids = new Set<number>()

  $('p\\:cNvPr').each((_index, element) => {
    const id = parsePositiveInteger($(element).attr('id'))

    if (id === null || id > MAX_DRAWING_ID || ids.has(id)) {
      throw new Error('Invalid or duplicate slide drawing ID')
    }

    ids.add(id)
  })

  return ids
}

const allocateShapeId = (used: Set<number>): number => {
  let candidate = 1

  for (const id of used) {
    candidate = Math.max(candidate, id + 1)
  }

  if (candidate > MAX_DRAWING_ID) {
    candidate = 1

    while (used.has(candidate) && candidate <= MAX_DRAWING_ID) {
      candidate += 1
    }
  }

  if (candidate > MAX_DRAWING_ID) {
    throw new Error('No drawing IDs available on slide')
  }

  used.add(candidate)

  return candidate
}

const allocateRelationshipId = (used: Set<string>): string => {
  let number = 1

  while (used.has(`rId${number}`)) {
    number += 1
  }

  const id = `rId${number}`

  used.add(id)

  return id
}

const createPartAllocator = (
  entries: ArchiveEntries,
  contentTypesXml: string
): (() => ChartPartNames) => {
  const used = new Set<number>()

  const register = (partName: string): void => {
    const normalized = partName.replace(/^\//, '')

    const match =
      /^ppt\/(?:charts\/(?:_rels\/)?chart(\d+)\.xml(?:\.rels)?|embeddings\/chart(\d+)\.xlsx)$/i.exec(
        normalized
      )

    if (!match) return

    const number = Number(match[1] ?? match[2])

    if (Number.isSafeInteger(number) && number > 0) {
      used.add(number)
    }
  }

  Object.keys(entries).forEach(register)

  const $ = parseCheckedXml(
    contentTypesXml,
    'Types',
    CONTENT_TYPES_PATH
  )

  $('Override').each((_index, element) => {
    const partName = $(element).attr('PartName')

    if (partName) register(partName)
  })

  let next = 1

  return (): ChartPartNames => {
    while (used.has(next)) {
      next += 1
    }

    const number = next

    used.add(number)
    next += 1

    return {
      number,
      chartPath: `ppt/charts/chart${number}.xml`,
      chartRelsPath: `ppt/charts/_rels/chart${number}.xml.rels`,
      workbookPath: `ppt/embeddings/chart${number}.xlsx`,
      slideTarget: `../charts/chart${number}.xml`,
      workbookTarget: `../embeddings/chart${number}.xlsx`
    }
  }
}

const chartBoundsToGeometry = (
  chart: ChartSnapshot
): PptxGeometry => ({
  x: Math.round(chart.bounds.x * EMU_PER_INCH),
  y: Math.round(chart.bounds.y * EMU_PER_INCH),
  cx: Math.round(chart.bounds.w * EMU_PER_INCH),
  cy: Math.round(chart.bounds.h * EMU_PER_INCH)
})

const geometryMatches = (
  left: PptxGeometry,
  right: PptxGeometry
): boolean =>
  Math.abs(left.x - right.x) <= PICTURE_MATCH_TOLERANCE_EMU &&
  Math.abs(left.y - right.y) <= PICTURE_MATCH_TOLERANCE_EMU &&
  Math.abs(left.cx - right.cx) <= PICTURE_MATCH_TOLERANCE_EMU &&
  Math.abs(left.cy - right.cy) <= PICTURE_MATCH_TOLERANCE_EMU

const geometryEqual = (
  left: PptxGeometry,
  right: PptxGeometry
): boolean =>
  left.x === right.x &&
  left.y === right.y &&
  left.cx === right.cx &&
  left.cy === right.cy

const hasGeometryTransform = (
  rotation: string | undefined,
  flipH: string | undefined,
  flipV: string | undefined
): boolean => {
  const isEnabled = (value: string | undefined): boolean =>
    value === '1' || value === 'true'

  return (
    (rotation !== undefined && Number(rotation) !== 0) ||
    isEnabled(flipH) ||
    isEnabled(flipV)
  )
}

const collectPictures = (
  $: CheerioAPI,
  slideXml: string
): PictureCandidate[] => {
  const pictures: PictureCandidate[] = []

  $('p\\:pic').each((_index, element) => {
    const picture = $(element)

    // A grouped picture has local coordinates. Slide-absolute matching
    // requires a separate group-transform implementation.
    if (!picture.parent().is('p\\:spTree')) {
      return
    }

    const nonVisual = picture
      .children('p\\:nvPicPr')
      .children('p\\:cNvPr')

    const transform = picture
      .children('p\\:spPr')
      .children('a\\:xfrm')

    const blipFill = picture.children('p\\:blipFill')
    const blip = blipFill.children('a\\:blip')

    if (
      nonVisual.length !== 1 ||
      transform.length !== 1 ||
      blip.length !== 1
    ) {
      return
    }

    const offset = transform.children('a\\:off')
    const extent = transform.children('a\\:ext')

    if (offset.length !== 1 || extent.length !== 1) {
      return
    }

    const x = parseInteger(offset.attr('x'))
    const y = parseInteger(offset.attr('y'))
    const cx = parsePositiveInteger(extent.attr('cx'))
    const cy = parsePositiveInteger(extent.attr('cy'))
    const shapeId = parsePositiveInteger(nonVisual.attr('id'))
    const imageRelId = blip.attr('r:embed')

    if (
      x === null ||
      y === null ||
      cx === null ||
      cy === null ||
      shapeId === null ||
      !imageRelId
    ) {
      return
    }

    const start = element.startIndex
    const lastCharacter = element.endIndex

    if (
      start === null ||
      start === undefined ||
      lastCharacter === null ||
      lastCharacter === undefined
    ) {
      throw new Error('Picture node has no source offsets')
    }

    const end = lastCharacter + 1
    const originalXml = slideXml.slice(start, end)

    if (
      !/^<p:pic(?:\s|>)/.test(originalXml) ||
      !/<\/p:pic\s*>$/.test(originalXml)
    ) {
      throw new Error('Picture source offset verification failed')
    }

    const crop = blipFill.children('a\\:srcRect')

    const hasCrop =
      crop.length > 0 &&
      ['l', 't', 'r', 'b'].some((key) => {
        const value = crop.attr(key)
        return value !== undefined && Number(value) !== 0
      })

    const hasTransform = hasGeometryTransform(
      transform.attr('rot'),
      transform.attr('flipH'),
      transform.attr('flipV')
    )

    const hasEffects =
      picture.find('a\\:effectLst').children().length > 0 ||
      picture.find('a\\:effectDag').length > 0 ||
      picture.find('a\\:scene3d').length > 0 ||
      picture.find('a\\:sp3d').length > 0 ||
      picture.find('a\\:alphaModFix').length > 0 ||
      picture.find('a\\:duotone').length > 0 ||
      picture.find('a\\:grayscl').length > 0 ||
      picture.find('a\\:clrChange').length > 0

    const hasInteractiveProperties =
      picture.find('a\\:hlinkClick').length > 0 ||
      picture.find('a\\:hlinkHover').length > 0

    const hidden =
      nonVisual.attr('hidden') === '1' ||
      nonVisual.attr('hidden') === 'true'

    const hasExternalImage = Boolean(blip.attr('r:link'))

    const hasTile = blipFill.children('a\\:tile').length > 0

    const presetGeometry = picture
      .children('p\\:spPr')
      .children('a\\:prstGeom')
      .attr('prst')

    const nonRectangular =
      picture.find('a\\:custGeom').length > 0 ||
      (presetGeometry !== undefined && presetGeometry !== 'rect')

    const safeToReplace =
      !hasCrop &&
      !hasTransform &&
      !hasEffects &&
      !hasInteractiveProperties &&
      !hidden &&
      !hasExternalImage &&
      !hasTile &&
      !nonRectangular

    pictures.push({
      start,
      end,
      shapeId,
      imageRelId,
      geometry: { x, y, cx, cy },
      safeToReplace
    })
  })

  return pictures
}

const isShapeReferenced = (
  $: CheerioAPI,
  shapeId: number
): boolean => {
  const id = String(shapeId)

  let referenced = false

  $('[spid], a\\:stCxn, a\\:endCxn').each((_index, element) => {
    const node = $(element)

    if (
      node.attr('spid') === id ||
      (
        (element.name === 'a:stCxn' || element.name === 'a:endCxn') &&
        node.attr('id') === id
      )
    ) {
      referenced = true
      return false
    }

    return undefined
  })

  return referenced
}

const buildGraphicFrame = (
  chart: ChartSnapshot,
  geometry: PptxGeometry,
  drawingId: number,
  relationshipId: string
): string => {
  const name = escapeXml(`Chart ${drawingId}`)
  const description = escapeXml(chart.sourceId)

  return [
    `<p:graphicFrame xmlns:p="${NS_PRESENTATION}"`,
    ` xmlns:a="${NS_DRAWING}"`,
    ` xmlns:c="${NS_CHART}"`,
    ` xmlns:r="${NS_REL}">`,
    '<p:nvGraphicFramePr>',
    `<p:cNvPr id="${drawingId}" name="${name}" descr="${description}"/>`,
    '<p:cNvGraphicFramePr>',
    '<a:graphicFrameLocks noGrp="1"/>',
    '</p:cNvGraphicFramePr>',
    '<p:nvPr/>',
    '</p:nvGraphicFramePr>',
    '<p:xfrm>',
    `<a:off x="${geometry.x}" y="${geometry.y}"/>`,
    `<a:ext cx="${geometry.cx}" cy="${geometry.cy}"/>`,
    '</p:xfrm>',
    '<a:graphic>',
    `<a:graphicData uri="${NS_CHART}">`,
    `<c:chart r:id="${escapeXml(relationshipId)}"/>`,
    '</a:graphicData>',
    '</a:graphic>',
    '</p:graphicFrame>'
  ].join('')
}

const buildChartRelationship = (
  relationshipId: string,
  target: string
): string =>
  [
    `<Relationship Id="${escapeXml(relationshipId)}"`,
    ` Type="${REL_CHART}"`,
    ` Target="${escapeXml(target)}"/>`
  ].join('')

const applyXmlReplacements = (
  originalXml: string,
  replacements: readonly XmlReplacement[]
): string => {
  const ordered = replacements
    .slice()
    .sort((left, right) => right.start - left.start)

  let previousStart = originalXml.length
  let xml = originalXml

  for (const replacement of ordered) {
    if (
      replacement.start < 0 ||
      replacement.end > previousStart ||
      replacement.start >= replacement.end
    ) {
      throw new Error('Invalid or overlapping XML replacements')
    }

    xml =
      xml.slice(0, replacement.start) +
      replacement.xml +
      xml.slice(replacement.end)

    previousStart = replacement.start
  }

  return xml
}

const ensureWorkbookContentType = (xml: string): string => {
  const $ = parseCheckedXml(xml, 'Types', CONTENT_TYPES_PATH)
  const root = $.root().children().first()

  if (root.attr('xmlns') !== NS_CONTENT_TYPES) {
    throw new Error('Invalid content-types namespace')
  }

  const defaults = root.children('Default').filter((_index, element) => {
    return $(element).attr('Extension')?.toLowerCase() === 'xlsx'
  })

  if (defaults.length > 1) {
    throw new Error('Duplicate XLSX content-type defaults')
  }

  if (defaults.length === 1) {
    if (defaults.first().attr('ContentType') !== CONTENT_TYPE_XLSX) {
      throw new Error('Conflicting XLSX content-type default')
    }

    return xml
  }

  const defaultXml =
    `<Default Extension="xlsx" ContentType="${CONTENT_TYPE_XLSX}"/>`

  // Retain the conventional ordering of Default before Override.
  const firstOverride = root.children('Override').get(0)

  if (
    firstOverride &&
    firstOverride.startIndex !== null &&
    firstOverride.startIndex !== undefined
  ) {
    const index = firstOverride.startIndex

    return xml.slice(0, index) + defaultXml + xml.slice(index)
  }

  return appendRootChild(xml, 'Types', defaultXml)
}

const ensureChartContentType = (
  xml: string,
  chartPath: string
): string => {
  const partName = `/${chartPath}`
  const $ = parseCheckedXml(xml, 'Types', CONTENT_TYPES_PATH)

  const overrides = $('Override').filter((_index, element) => {
    return $(element).attr('PartName') === partName
  })

  if (overrides.length > 1) {
    throw new Error(`Duplicate chart content type: ${partName}`)
  }

  if (overrides.length === 1) {
    if (overrides.first().attr('ContentType') !== CONTENT_TYPE_CHART) {
      throw new Error(`Conflicting chart content type: ${partName}`)
    }

    return xml
  }

  return appendRootChild(
    xml,
    'Types',
    `<Override PartName="${escapeXml(partName)}" ContentType="${CONTENT_TYPE_CHART}"/>`
  )
}

const validateEmbeddedWorkbook = (
  bytes: Uint8Array,
  chart: ChartSnapshot
): void => {
  if (!isZipArchive(bytes)) {
    throw new Error('Embedded workbook is not a ZIP package')
  }

  const workbook = unzipSync(bytes)

  const requiredParts: ReadonlyArray<readonly [string, string]> = [
    ['[Content_Types].xml', 'Types'],
    ['_rels/.rels', 'Relationships'],
    ['xl/workbook.xml', 'workbook'],
    ['xl/_rels/workbook.xml.rels', 'Relationships'],
    ['xl/styles.xml', 'styleSheet'],
    ['xl/worksheets/sheet1.xml', 'worksheet']
  ]

  for (const [name, root] of requiredParts) {
    const xml = readXmlPart(workbook, name)
    assertBalancedXml(xml, root, name)
  }

  const workbookXml = readXmlPart(workbook, 'xl/workbook.xml')
  const $workbook = parseCheckedXml(
    workbookXml,
    'workbook',
    'xl/workbook.xml'
  )

  const sheet = $workbook('sheets').children('sheet')

  if (
    sheet.length !== 1 ||
    sheet.attr('name') !== 'Sheet1'
  ) {
    throw new Error('Embedded workbook must contain Sheet1')
  }

  const sheetRelId = sheet.attr('r:id')

  if (!sheetRelId) {
    throw new Error('Embedded workbook Sheet1 relationship is missing')
  }

  const workbookRels = parseRelationships(
    readXmlPart(workbook, 'xl/_rels/workbook.xml.rels'),
    'xl/_rels/workbook.xml.rels'
  )

  const worksheetRel = workbookRels.get(sheetRelId)

  if (
    !worksheetRel ||
    worksheetRel.type !== `${NS_REL}/worksheet` ||
    worksheetRel.external ||
    resolveRelationshipTarget('xl/workbook.xml', worksheetRel.target) !==
      'xl/worksheets/sheet1.xml'
  ) {
    throw new Error('Invalid embedded worksheet relationship')
  }

  const rootRels = parseRelationships(
    readXmlPart(workbook, '_rels/.rels'),
    '_rels/.rels'
  )

  const officeDocument = Array.from(rootRels.values()).find(
    (relationship) => relationship.type === `${NS_REL}/officeDocument`
  )

  if (
    !officeDocument ||
    officeDocument.external ||
    resolveRelationshipTarget('root.xml', officeDocument.target) !==
      'xl/workbook.xml'
  ) {
    throw new Error('Invalid embedded workbook root relationship')
  }

  const worksheetXml = readXmlPart(
    workbook,
    'xl/worksheets/sheet1.xml'
  )

  const $worksheet = parseCheckedXml(
    worksheetXml,
    'worksheet',
    'xl/worksheets/sheet1.xml'
  )

  const rows = $worksheet('sheetData').children('row')

  if (rows.length !== chart.labels.length + 1) {
    throw new Error('Embedded workbook row count mismatch')
  }

  if (rows.first().children('c').length !== chart.series.length + 1) {
    throw new Error('Embedded workbook series count mismatch')
  }
}

const validateChartPart = (
  entries: ArchiveEntries,
  committed: CommittedChart
): void => {
  const { partNames, candidate } = committed
  const chart = candidate.chart

  const chartXml = readXmlPart(entries, partNames.chartPath)

  const $chart = parseCheckedXml(
    chartXml,
    'c:chartSpace',
    partNames.chartPath
  )

  const root = $chart.root().children().first()

  if (
    root.attr('xmlns:c') !== NS_CHART ||
    root.attr('xmlns:a') !== NS_DRAWING ||
    root.attr('xmlns:r') !== NS_REL
  ) {
    throw new Error(`Invalid chart namespaces: ${partNames.chartPath}`)
  }

  const externalData = $chart('c\\:externalData')

  if (externalData.length !== 1) {
    throw new Error(`Missing chart externalData: ${partNames.chartPath}`)
  }

  const workbookRelId = externalData.attr('r:id')

  if (!workbookRelId) {
    throw new Error('Chart externalData has no relationship ID')
  }

  const chartRelationships = parseRelationships(
    readXmlPart(entries, partNames.chartRelsPath),
    partNames.chartRelsPath
  )

  const workbookRel = chartRelationships.get(workbookRelId)

  if (
    !workbookRel ||
    workbookRel.type !== REL_PACKAGE ||
    workbookRel.external
  ) {
    throw new Error('Invalid chart workbook relationship')
  }

  const workbookPath = resolveRelationshipTarget(
    partNames.chartPath,
    workbookRel.target
  )

  if (
    workbookPath !== partNames.workbookPath ||
    !entries[workbookPath]?.length
  ) {
    throw new Error(`Embedded workbook missing: ${workbookPath}`)
  }

  const plotArea = $chart('c\\:plotArea')

  if (plotArea.length !== 1) {
    throw new Error('Invalid chart plot area')
  }

  const typeElements: Readonly<Record<string, string>> = {
    bar: 'c\\:barChart',
    line: 'c\\:lineChart',
    pie: 'c\\:pieChart',
    doughnut: 'c\\:doughnutChart'
  }

  const typeSelector = typeElements[chart.type]

  if (!typeSelector || plotArea.children(typeSelector).length !== 1) {
    throw new Error(`Chart type verification failed: ${chart.type}`)
  }

  const seriesNodes = plotArea
    .children(typeSelector)
    .children('c\\:ser')

  if (seriesNodes.length !== chart.series.length) {
    throw new Error('Chart series count verification failed')
  }

  seriesNodes.each((index, element) => {
    const series = $chart(element)
    const expectedSeries = chart.series[index]

    const idx = parseInteger(
      series.children('c\\:idx').attr('val')
    )

    const order = parseInteger(
      series.children('c\\:order').attr('val')
    )

    if (idx !== index || order !== index) {
      throw new Error('Chart series order verification failed')
    }

    const categoryCount = parseInteger(
      series
        .children('c\\:cat')
        .find('c\\:strCache')
        .children('c\\:ptCount')
        .attr('val')
    )

    const numericCount = parseInteger(
      series
        .children('c\\:val')
        .find('c\\:numCache')
        .children('c\\:ptCount')
        .attr('val')
    )

    if (
      categoryCount !== chart.labels.length ||
      numericCount !== expectedSeries.values.length
    ) {
      throw new Error('Chart cache length verification failed')
    }

    const valuePoints = series
      .children('c\\:val')
      .find('c\\:numCache')
      .children('c\\:pt')

    const expectedPointCount = expectedSeries.values.filter(
      (value) => value !== null
    ).length

    if (valuePoints.length !== expectedPointCount) {
      throw new Error('Chart numeric cache point count mismatch')
    }

    valuePoints.each((_pointIndex, pointElement) => {
      const point = $chart(pointElement)
      const valueIndex = parseInteger(point.attr('idx'))

      if (
        valueIndex === null ||
        valueIndex < 0 ||
        valueIndex >= expectedSeries.values.length
      ) {
        throw new Error('Invalid numeric cache point index')
      }

      const expectedValue = expectedSeries.values[valueIndex]
      const actualValue = Number(point.children('c\\:v').text())

      if (
        expectedValue === null ||
        !Number.isFinite(actualValue) ||
        actualValue !== expectedValue
      ) {
        throw new Error('Chart numeric cache value mismatch')
      }
    })

    const formulas = series.find('c\\:f')

    if (formulas.length !== 3) {
      throw new Error('Expected series name, category and value formulas')
    }

    formulas.each((_formulaIndex, formulaElement) => {
      const formula = $chart(formulaElement).text()

      if (!/^Sheet1!\$[A-Z]+\$\d+(?::\$[A-Z]+\$\d+)?$/.test(formula)) {
        throw new Error(`Unexpected chart formula: ${formula}`)
      }
    })
  })

  validateEmbeddedWorkbook(entries[workbookPath], chart)
}

const validateContentTypes = (
  entries: ArchiveEntries,
  mutations: readonly SlideMutation[]
): void => {
  const xml = readXmlPart(entries, CONTENT_TYPES_PATH)
  const $ = parseCheckedXml(xml, 'Types', CONTENT_TYPES_PATH)

  const workbookDefaults = $('Default').filter((_index, element) => {
    return $(element).attr('Extension')?.toLowerCase() === 'xlsx'
  })

  if (
    workbookDefaults.length !== 1 ||
    workbookDefaults.attr('ContentType') !== CONTENT_TYPE_XLSX
  ) {
    throw new Error('Invalid XLSX content type')
  }

  for (const mutation of mutations) {
    for (const committed of mutation.charts) {
      const chartPartName = `/${committed.partNames.chartPath}`

      const overrides = $('Override').filter((_index, element) => {
        return $(element).attr('PartName') === chartPartName
      })

      if (
        overrides.length !== 1 ||
        overrides.attr('ContentType') !== CONTENT_TYPE_CHART
      ) {
        throw new Error(`Invalid chart content type: ${chartPartName}`)
      }
    }
  }
}

const validateSlideMutation = (
  entries: ArchiveEntries,
  mutation: SlideMutation
): void => {
  const slideXml = readXmlPart(entries, mutation.slidePath)

  const $ = parseCheckedXml(
    slideXml,
    'p:sld',
    mutation.slidePath
  )

  const relationships = parseRelationships(
    readXmlPart(entries, mutation.slideRelsPath),
    mutation.slideRelsPath
  )

  collectShapeIds($)

  for (const committed of mutation.charts) {
    const relationship = relationships.get(committed.slideRelId)

    if (
      !relationship ||
      relationship.type !== REL_CHART ||
      relationship.external
    ) {
      throw new Error(`Missing slide chart relationship: ${committed.slideRelId}`)
    }

    const resolvedTarget = resolveRelationshipTarget(
      mutation.slidePath,
      relationship.target
    )

    if (
      resolvedTarget !== committed.partNames.chartPath ||
      !entries[resolvedTarget]?.length
    ) {
      throw new Error(`Missing slide chart target: ${resolvedTarget}`)
    }

    const frame = $('p\\:graphicFrame').filter((_index, element) => {
      const id = $(element)
        .children('p\\:nvGraphicFramePr')
        .children('p\\:cNvPr')
        .attr('id')

      return id === String(committed.frameId)
    })

    if (frame.length !== 1) {
      throw new Error(`Graphic frame verification failed: ${committed.frameId}`)
    }

    const chartReference = frame
      .children('a\\:graphic')
      .children('a\\:graphicData')
      .children('c\\:chart')

    if (
      chartReference.length !== 1 ||
      chartReference.attr('r:id') !== committed.slideRelId
    ) {
      throw new Error('Graphic frame chart reference mismatch')
    }

    const transform = frame.children('p\\:xfrm')
    const offset = transform.children('a\\:off')
    const extent = transform.children('a\\:ext')

    const x = parseInteger(offset.attr('x'))
    const y = parseInteger(offset.attr('y'))
    const cx = parsePositiveInteger(extent.attr('cx'))
    const cy = parsePositiveInteger(extent.attr('cy'))

    if (x === null || y === null || cx === null || cy === null) {
      throw new Error('Invalid graphic frame geometry')
    }

    if (!geometryEqual({ x, y, cx, cy }, committed.geometry)) {
      throw new Error('Graphic frame geometry differs from original picture')
    }

    validateChartPart(entries, committed)
  }

  // Existing image relationships remain in place. They are still valid
  // package relationships even when no drawing currently references them.
  $('a\\:blip').each((_index, element) => {
    const imageId = $(element).attr('r:embed')

    if (!imageId) return

    const relationship = relationships.get(imageId)

    if (
      !relationship ||
      relationship.type !== REL_IMAGE ||
      !relationshipExists(entries, mutation.slidePath, relationship)
    ) {
      throw new Error(`Unresolved image relationship: ${imageId}`)
    }
  })
}

const validatePackageChanges = (
  entries: ArchiveEntries,
  mutations: readonly SlideMutation[]
): void => {
  validateContentTypes(entries, mutations)

  for (const mutation of mutations) {
    validateSlideMutation(entries, mutation)
  }
}

const buildZipPayload = (entries: ArchiveEntries): Zippable => {
  const payload: Zippable = {}

  for (const [name, bytes] of Object.entries(entries)) {
    if (
      name.startsWith('ppt/media/') ||
      name.toLowerCase().endsWith('.xlsx')
    ) {
      payload[name] = [bytes, { level: 0 }]
    } else {
      payload[name] = bytes
    }
  }

  return payload
}

/**
 * Writes a sibling temporary file and atomically replaces the destination.
 *
 * A failed rename leaves the original destination in place.
 * No delete-then-rename fallback is used.
 */
const atomicReplacePptx = (
  pptxPath: string,
  bytes: Uint8Array
): void => {
  const directory = path.dirname(pptxPath)
  const name = path.basename(pptxPath)
  const temporaryPath = path.join(
    directory,
    `.${name}.${randomUUID()}.native-chart.tmp`
  )

  const mode = fs.statSync(pptxPath).mode

  let descriptor: number | undefined
  let created = false
  let committed = false

  try {
    descriptor = fs.openSync(temporaryPath, 'wx', mode)
    created = true

    fs.writeFileSync(descriptor, bytes)
    fs.fsyncSync(descriptor)
    fs.closeSync(descriptor)
    descriptor = undefined

    fs.renameSync(temporaryPath, pptxPath)
    committed = true
  } finally {
    if (descriptor !== undefined) {
      fs.closeSync(descriptor)
    }

    if (created && !committed && fs.existsSync(temporaryPath)) {
      fs.unlinkSync(temporaryPath)
    }
  }
}

const collectCandidates = (
  sidecars: readonly SlideChartSidecar[],
  mode: NativeChartMode,
  summary: ChartUpgradeSummary
): NativeChartCandidate[] => {
  const candidates: NativeChartCandidate[] = []

  sidecars.forEach((sidecar, slideIndex) => {
    for (const chart of sidecar.charts) {
      const candidate: NativeChartCandidate = {
        pageId: sidecar.pageId,
        slideNumber: slideIndex + 1,
        chart
      }

      const decision = decideChartFidelity(chart, mode)

      if (decision.action === 'preserve') {
        recordPreserved(summary, candidate, decision.reason)
        continue
      }

      // These cases are deliberately excluded until a dedicated
      // fidelity implementation is available.
      if (chart.type === 'line' && chart.stacked) {
        recordPreserved(summary, candidate, 'stacked-line-unsupported')
        continue
      }

      if (chart.type === 'line' && chart.indexAxis !== 'x') {
        recordPreserved(summary, candidate, 'horizontal-line-unsupported')
        continue
      }

      if (chart.dataLabels.display) {
        recordPreserved(summary, candidate, 'data-labels-unsupported')
        continue
      }

      if (chart.rotationDeg !== 0) {
        recordPreserved(summary, candidate, 'chart-rotation-unsupported')
        continue
      }

      if (
        chart.legend.display &&
        !['top', 'bottom', 'left', 'right'].includes(chart.legend.position)
      ) {
        recordPreserved(summary, candidate, 'legend-position-unsupported')
        continue
      }

      candidates.push(candidate)
    }
  })

  return candidates
}

const prepareSlideReplacements = (
  candidates: readonly NativeChartCandidate[],
  pictures: readonly PictureCandidate[],
  $: CheerioAPI,
  relationships: ReadonlyMap<string, PackageRelationship>,
  entries: ArchiveEntries,
  slidePath: string,
  summary: ChartUpgradeSummary
): PreparedReplacement[] => {
  const provisional: PreparedReplacement[] = []
  const pictureUseCount = new Map<number, number>()

  for (const candidate of candidates) {
    const chartGeometry = chartBoundsToGeometry(candidate.chart)

    const matchingPictures = pictures.filter((picture) =>
      geometryMatches(picture.geometry, chartGeometry)
    )

    if (matchingPictures.length !== 1) {
      recordPreserved(
        summary,
        candidate,
        'pic-match-ambiguous-or-missing'
      )
      continue
    }

    const picture = matchingPictures[0]

    if (!picture.safeToReplace) {
      recordPreserved(summary, candidate, 'picture-has-unsupported-effects')
      continue
    }

    if (isShapeReferenced($, picture.shapeId)) {
      recordPreserved(summary, candidate, 'picture-has-shape-references')
      continue
    }

    const imageRelationship = relationships.get(picture.imageRelId)

    if (
      !imageRelationship ||
      imageRelationship.type !== REL_IMAGE ||
      !relationshipExists(entries, slidePath, imageRelationship)
    ) {
      recordPreserved(summary, candidate, 'picture-relationship-invalid')
      continue
    }

    provisional.push({ candidate, picture })

    pictureUseCount.set(
      picture.start,
      (pictureUseCount.get(picture.start) ?? 0) + 1
    )
  }

  const accepted: PreparedReplacement[] = []

  for (const replacement of provisional) {
    if ((pictureUseCount.get(replacement.picture.start) ?? 0) !== 1) {
      recordPreserved(
        summary,
        replacement.candidate,
        'pic-match-ambiguous-or-missing'
      )
      continue
    }

    accepted.push(replacement)
  }

  return accepted
}

const prepareSlideMutation = (
  entries: ArchiveEntries,
  candidates: readonly NativeChartCandidate[],
  allocateParts: () => ChartPartNames,
  summary: ChartUpgradeSummary
): SlideMutation | null => {
  if (candidates.length === 0) return null

  const slideNumber = candidates[0].slideNumber
  const slidePath = getSlidePath(slideNumber)
  const slideRelsPath = getSlideRelsPath(slideNumber)

  if (!entries[slidePath]?.length || !entries[slideRelsPath]?.length) {
    for (const candidate of candidates) {
      recordPreserved(summary, candidate, 'slide-or-relationships-missing')
    }

    return null
  }

  const originalSlideXml = readXmlPart(entries, slidePath)
  const originalRelsXml = readXmlPart(entries, slideRelsPath)

  const $ = parseCheckedXml(originalSlideXml, 'p:sld', slidePath)

  const relationships = parseRelationships(
    originalRelsXml,
    slideRelsPath
  )

  const pictures = collectPictures($, originalSlideXml)

  const prepared = prepareSlideReplacements(
    candidates,
    pictures,
    $,
    relationships,
    entries,
    slidePath,
    summary
  )

  if (prepared.length === 0) return null

  const usedDrawingIds = collectShapeIds($)
  const usedRelationshipIds = new Set(relationships.keys())

  const replacements: XmlReplacement[] = []
  const committedCharts: CommittedChart[] = []

  let slideRelsXml = originalRelsXml

  for (const item of prepared) {
    const { candidate, picture } = item
    const { chart } = candidate

    const frameId = allocateShapeId(usedDrawingIds)
    const slideRelId = allocateRelationshipId(usedRelationshipIds)
    const partNames = allocateParts()

    if (
      entries[partNames.chartPath] ||
      entries[partNames.chartRelsPath] ||
      entries[partNames.workbookPath]
    ) {
      throw new Error(`Native chart part collision: ${partNames.number}`)
    }

    const chartXml = buildChartXml(chart, {
      workbookRelId: 'rId1'
    })

    const chartRelsXml = buildChartRelsXml(
      partNames.workbookTarget
    )

    const workbookBytes = buildChartWorkbook(chart)

    assertBalancedXml(
      chartXml,
      'c:chartSpace',
      partNames.chartPath
    )

    assertBalancedXml(
      chartRelsXml,
      'Relationships',
      partNames.chartRelsPath
    )

    const frameXml = buildGraphicFrame(
      chart,
      picture.geometry,
      frameId,
      slideRelId
    )

    assertBalancedXml(
      frameXml,
      'p:graphicFrame',
      `${slidePath}#${frameId}`
    )

    replacements.push({
      start: picture.start,
      end: picture.end,
      xml: frameXml
    })

    slideRelsXml = appendRootChild(
      slideRelsXml,
      'Relationships',
      buildChartRelationship(slideRelId, partNames.slideTarget)
    )

    entries[partNames.chartPath] = strToU8(chartXml)
    entries[partNames.chartRelsPath] = strToU8(chartRelsXml)
    entries[partNames.workbookPath] = workbookBytes

    committedCharts.push({
      candidate,
      partNames,
      frameId,
      slideRelId,
      geometry: picture.geometry
    })
  }

  const slideXml = applyXmlReplacements(
    originalSlideXml,
    replacements
  )

  assertBalancedXml(slideXml, 'p:sld', slidePath)

  assertBalancedXml(
    slideRelsXml,
    'Relationships',
    slideRelsPath
  )

  entries[slidePath] = strToU8(slideXml)
  entries[slideRelsPath] = strToU8(slideRelsXml)

  return {
    slidePath,
    slideRelsPath,
    slideXml,
    slideRelsXml,
    charts: committedCharts
  }
}

const groupCandidatesBySlide = (
  candidates: readonly NativeChartCandidate[]
): Map<number, NativeChartCandidate[]> => {
  const groups = new Map<number, NativeChartCandidate[]>()

  for (const candidate of candidates) {
    const current = groups.get(candidate.slideNumber)

    if (current) {
      current.push(candidate)
    } else {
      groups.set(candidate.slideNumber, [candidate])
    }
  }

  return groups
}

const errorMessage = (error: unknown): string =>
  error instanceof Error ? error.message : String(error)

/**
 * Upgrades eligible Chart.js pictures in an existing PPTX package.
 *
 * Preconditions:
 * - sidecars are aligned with exported slide order.
 * - Every exported slide has a sidecar, including slides without charts.
 * - The upstream PPTX writer has completed successfully.
 * - The caller has not committed its export output transaction yet.
 *
 * Guarantees:
 * - Preserve mode performs no filesystem access.
 * - An export without eligible charts performs no filesystem access.
 * - Ambiguous picture matches leave the corresponding original picture intact.
 * - Original media and image relationships are retained.
 * - Slide picture replacement preserves the original geometry and z-order.
 * - Package mutation occurs in memory before the atomic destination rename.
 */
export function injectNativeChartsIntoPptx(
  pptxPath: string,
  sidecars: readonly SlideChartSidecar[],
  options: InjectNativeChartsOptions
): ChartUpgradeSummary {
  const summary = createSummary()

  const candidates = collectCandidates(
    sidecars,
    options.mode,
    summary
  )

  if (options.mode !== 'editable' || candidates.length === 0) {
    return summary
  }

  const originalBytes = fs.readFileSync(pptxPath)

  if (!isZipArchive(originalBytes)) {
    for (const candidate of candidates) {
      recordPreserved(summary, candidate, 'not-a-zip-package')
    }

    return summary
  }

  const skippedBeforeMutation = new Set<NativeChartCandidate>()
  const candidateByIdentity = new Map<
    string,
    NativeChartCandidate[]
  >()

  for (const candidate of candidates) {
    const identity = JSON.stringify([
      candidate.pageId,
      candidate.chart.sourceId
    ])

    const existing = candidateByIdentity.get(identity)

    if (existing) {
      existing.push(candidate)
    } else {
      candidateByIdentity.set(identity, [candidate])
    }
  }

  const originalReasonCount = summary.reasons.length

  let rewrittenBytes: Uint8Array
  let upgradedCount = 0

  try {
    const entries: ArchiveEntries = unzipSync(
      new Uint8Array(originalBytes)
    )

    const initialContentTypes = readXmlPart(
      entries,
      CONTENT_TYPES_PATH
    )

    const allocateParts = createPartAllocator(
      entries,
      initialContentTypes
    )

    const slideGroups = groupCandidatesBySlide(candidates)
    const mutations: SlideMutation[] = []

    for (const slideCandidates of slideGroups.values()) {
      const mutation = prepareSlideMutation(
        entries,
        slideCandidates,
        allocateParts,
        summary
      )

      if (mutation) {
        mutations.push(mutation)
      }
    }

    if (mutations.length === 0) {
      return summary
    }

    let contentTypesXml = ensureWorkbookContentType(
      initialContentTypes
    )

    for (const mutation of mutations) {
      for (const committed of mutation.charts) {
        contentTypesXml = ensureChartContentType(
          contentTypesXml,
          committed.partNames.chartPath
        )

        upgradedCount += 1
      }
    }

    entries[CONTENT_TYPES_PATH] = strToU8(contentTypesXml)

    // Validate the generated XML, relationships, geometry, chart caches
    // and embedded workbook packages before creating the output archive.
    validatePackageChanges(entries, mutations)

    rewrittenBytes = zipSync(
      buildZipPayload(entries),
      { level: 6 }
    )

    if (!isZipArchive(rewrittenBytes)) {
      throw new Error('Generated PPTX does not have a ZIP header')
    }

    // Validate the actual serialized package, including stored XLSX parts.
    const verifiedEntries: ArchiveEntries = unzipSync(rewrittenBytes)

    validatePackageChanges(verifiedEntries, mutations)

    if (Object.keys(verifiedEntries).length !== Object.keys(entries).length) {
      throw new Error('PPTX entry count changed during ZIP serialization')
    }

    for (const name of Object.keys(entries)) {
      const expected = entries[name]
      const actual = verifiedEntries[name]

      if (!actual || actual.byteLength !== expected.byteLength) {
        throw new Error(`PPTX part size mismatch after serialization: ${name}`)
      }

      if (!Buffer.from(actual).equals(Buffer.from(expected))) {
        throw new Error(`PPTX part content mismatch after serialization: ${name}`)
      }
    }
  } catch (error) {
    // All changes are still in memory. The original file is untouched.
    // Preserve individual rejection reasons already collected.
    for (
      let index = originalReasonCount;
      index < summary.reasons.length;
      index += 1
    ) {
      const reason = summary.reasons[index]

      const identity = JSON.stringify([
        reason.pageId,
        reason.sourceId
      ])

      const matching = candidateByIdentity.get(identity)

      if (!matching) continue

      const skipped = matching.find(
        (candidate) => !skippedBeforeMutation.has(candidate)
      )

      if (skipped) {
        skippedBeforeMutation.add(skipped)
      }
    }

    const reason = `package-rollback: ${errorMessage(error)}`

    for (const candidate of candidates) {
      if (!skippedBeforeMutation.has(candidate)) {
        recordPreserved(summary, candidate, reason)
      }
    }

    summary.upgraded = 0

    return summary
  }

  // Filesystem failures propagate to the existing export transaction.
  // The destination is never explicitly deleted.
  atomicReplacePptx(pptxPath, rewrittenBytes)

  summary.upgraded = upgradedCount

  return summary
}

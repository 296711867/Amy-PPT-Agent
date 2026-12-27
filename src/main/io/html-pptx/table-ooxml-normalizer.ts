import fs from 'fs'
import { strFromU8, strToU8, unzipSync, zipSync, type Zippable } from 'fflate'

/**
 * ECMA-376 Part 1, §21.1.3.17 CT_TableCellProperties (<a:tcPr>) child sequence order.
 *
 * Upstream @arcsin1/html2pptx@0.2.1 emits <a:solidFill> before <a:lnL/R/T/B> inside <a:tcPr>.
 * Microsoft PowerPoint strictly validates the CT_TableCellProperties sequence, silently drops
 * out-of-order <a:ln*> border elements, and falls back to default solid black cell borders.
 */
const TCPR_CHILD_ORDER: Readonly<Record<string, number>> = {
  'a:lnL': 1,
  'a:lnR': 2,
  'a:lnT': 3,
  'a:lnB': 4,
  'a:lnTlToBr': 5,
  'a:lnBlToTr': 6,
  'a:cell3D': 7,
  'a:noFill': 8,
  'a:solidFill': 8,
  'a:gradFill': 8,
  'a:blipFill': 8,
  'a:pattFill': 8,
  'a:grpFill': 8,
  'a:headers': 9,
  'a:extLst': 10
}

type TopLevelChild = {
  tagName: string
  rank: number
  originalIndex: number
  raw: string
}

/**
 * Split the direct child elements of an XML container without disturbing nested elements
 * (for example, <a:solidFill> nested inside <a:lnL> stays bound to <a:lnL>).
 * Returns null if the inner XML is malformed or contains unexpected text nodes so the
 * caller can safely leave the original fragment untouched.
 */
function splitDirectXmlChildren(innerXml: string): TopLevelChild[] | null {
  const children: TopLevelChild[] = []
  const len = innerXml.length
  let pos = 0

  while (pos < len) {
    while (pos < len && /\s/.test(innerXml[pos])) pos += 1
    if (pos >= len) break
    if (innerXml[pos] !== '<') return null

    // Ignore XML comments safely by bailing out to preserve original bytes
    if (innerXml.startsWith('<!--', pos) || innerXml.startsWith('<?', pos)) {
      return null
    }

    const start = pos
    const openEnd = innerXml.indexOf('>', pos)
    if (openEnd === -1) return null

    const openTag = innerXml.slice(pos, openEnd + 1)
    const nameMatch = /^<([A-Za-z_][\w:.-]*)(?:[\s/>])/.exec(openTag)
    if (!nameMatch) return null
    const tagName = nameMatch[1]

    if (openTag.endsWith('/>')) {
      children.push({
        tagName,
        rank: TCPR_CHILD_ORDER[tagName] ?? 99,
        originalIndex: children.length,
        raw: innerXml.slice(start, openEnd + 1)
      })
      pos = openEnd + 1
      continue
    }

    let depth = 1
    let scan = openEnd + 1
    while (scan < len && depth > 0) {
      const nextLt = innerXml.indexOf('<', scan)
      if (nextLt === -1) return null
      const nextGt = innerXml.indexOf('>', nextLt)
      if (nextGt === -1) return null

      const token = innerXml.slice(nextLt, nextGt + 1)
      if (token.startsWith('</')) {
        depth -= 1
      } else if (!token.endsWith('/>') && !token.startsWith('<!--') && !token.startsWith('<?')) {
        depth += 1
      }
      scan = nextGt + 1
    }

    if (depth !== 0) return null

    children.push({
      tagName,
      rank: TCPR_CHILD_ORDER[tagName] ?? 99,
      originalIndex: children.length,
      raw: innerXml.slice(start, scan)
    })
    pos = scan
  }

  return children
}

function normalizeTcPrBlock(fullMatch: string, attrs: string, innerXml: string): {
  xml: string
  changed: boolean
} {
  if (!innerXml.trim()) return { xml: fullMatch, changed: false }

  const children = splitDirectXmlChildren(innerXml)
  if (!children || children.length < 2) {
    return { xml: fullMatch, changed: false }
  }

  let alreadyOrdered = true
  for (let i = 1; i < children.length; i += 1) {
    if (children[i].rank < children[i - 1].rank) {
      alreadyOrdered = false
      break
    }
  }
  if (alreadyOrdered) {
    return { xml: fullMatch, changed: false }
  }

  const sorted = [...children].sort((a, b) => a.rank - b.rank || a.originalIndex - b.originalIndex)
  return {
    xml: `<a:tcPr${attrs}>${sorted.map((child) => child.raw).join('')}</a:tcPr>`,
    changed: true
  }
}

export interface TableSlideNormalizationResult {
  xml: string
  normalizedCells: number
}

/**
 * Reorder <a:tcPr> children inside every <a:tbl> block of a slide XML so that border elements
 * (<a:lnL/R/T/B/TlToBr/BlToTr>) precede fill elements (<a:solidFill>/<a:noFill>/<a:gradFill>)
 * in strict compliance with ECMA-376 CT_TableCellProperties.
 */
export function normalizeSlideTableXml(slideXml: string): TableSlideNormalizationResult {
  if (!slideXml.includes('<a:tbl')) {
    return { xml: slideXml, normalizedCells: 0 }
  }

  let normalizedCells = 0
  const xml = slideXml.replace(/<a:tbl\b[^>]*>[\s\S]*?<\/a:tbl>/g, (tableBlock) =>
    tableBlock.replace(/<a:tcPr\b([^/>]*)>([\s\S]*?)<\/a:tcPr>/g, (match, attrs: string, inner: string) => {
      const normalized = normalizeTcPrBlock(match, attrs, inner)
      if (normalized.changed) {
        normalizedCells += 1
      }
      return normalized.xml
    })
  )

  return { xml, normalizedCells }
}

export interface PptxTableNormalizationResult {
  slidesUpdated: number
  normalizedCells: number
}

/**
 * Post-process a generated PPTX archive in place so native DrawingML table cells satisfy
 * ECMA-376 <a:tcPr> child ordering. Leaves the file untouched if no slides need normalization.
 */
export function normalizePptxTableCells(pptxPath: string): PptxTableNormalizationResult {
  const archiveBytes = fs.readFileSync(pptxPath)
  // Guard against non-ZIP payloads (e.g., mocked writers in unit tests)
  if (
    archiveBytes.byteLength < 4 ||
    archiveBytes[0] !== 0x50 ||
    archiveBytes[1] !== 0x4b ||
    archiveBytes[2] !== 0x03 ||
    archiveBytes[3] !== 0x04
  ) {
    return { slidesUpdated: 0, normalizedCells: 0 }
  }
  const entries = unzipSync(new Uint8Array(archiveBytes))

  let slidesUpdated = 0
  let normalizedCells = 0

  for (const [entryName, entryData] of Object.entries(entries)) {
    if (!/^ppt\/slides\/slide\d+\.xml$/i.test(entryName)) continue
    const xml = strFromU8(entryData)
    const result = normalizeSlideTableXml(xml)
    if (result.normalizedCells > 0) {
      entries[entryName] = strToU8(result.xml)
      slidesUpdated += 1
      normalizedCells += result.normalizedCells
    }
  }

  if (slidesUpdated === 0) {
    return { slidesUpdated: 0, normalizedCells: 0 }
  }

  const zipPayload: Zippable = {}
  for (const [entryName, entryData] of Object.entries(entries)) {
    if (entryName.startsWith('ppt/media/')) {
      zipPayload[entryName] = [entryData, { level: 0 }]
    } else {
      zipPayload[entryName] = entryData
    }
  }

  const rewritten = zipSync(zipPayload, { level: 6 })
  fs.writeFileSync(pptxPath, rewritten)
  return { slidesUpdated, normalizedCells }
}

import fs from 'fs'
import { load } from 'cheerio'
import { strFromU8, strToU8, unzipSync, zipSync, type Zippable } from 'fflate'
import type {
  GeometryNormalizationReason,
  GeometryNormalizationSummary,
  GeometrySpec,
  PptxGeometryEmu,
  SlideGeometrySidecar
} from './geometry-types'
import { buildDrawingMlGeometryXml } from './rounded-geometry'

const STRICT_TOL_EMU = 1500 // ~0.2 px at 1600x900
const RELAXED_TOL_EMU = 8000 // ~1.05 px at 1600x900

interface XmlCandidate {
  kind: 'picture' | 'shape'
  bounds: PptxGeometryEmu
  fillHex?: string
  geomStartIndex: number
  geomEndIndex: number
  currentGeomXml: string
  hasCustomGeom: boolean
  hasRotationOrFlip: boolean
  hasNonZeroSrcRect: boolean
}

interface OffsetPatch {
  start: number
  end: number
  replacement: string
}

const parseIntAttr = (raw: string | undefined): number | null => {
  if (raw === undefined) return null
  const n = Number.parseInt(raw, 10)
  return Number.isFinite(n) ? n : null
}

const boundsMatch = (a: PptxGeometryEmu, b: PptxGeometryEmu, tol: number): boolean =>
  Math.abs(a.x - b.x) <= tol &&
  Math.abs(a.y - b.y) <= tol &&
  Math.abs(a.cx - b.cx) <= tol &&
  Math.abs(a.cy - b.cy) <= tol &&
  Math.abs(a.x + a.cx - (b.x + b.cx)) <= tol &&
  Math.abs(a.y + a.cy - (b.y + b.cy)) <= tol

const boundsDistance = (a: PptxGeometryEmu, b: PptxGeometryEmu): number =>
  Math.abs(a.x - b.x) + Math.abs(a.y - b.y) + Math.abs(a.cx - b.cx) + Math.abs(a.cy - b.cy)

function collectTopLevelCandidates(slideXml: string): XmlCandidate[] {
  const $ = load(slideXml, {
    xml: {
      withStartIndices: true,
      withEndIndices: true
    }
  })

  const spTree = $('p\\:sld > p\\:cSld > p\\:spTree').first()
  if (spTree.length === 0) return []

  const candidates: XmlCandidate[] = []

  spTree.children().each((_idx, el) => {
    const tagName = (el as { name?: string }).name
    if (tagName !== 'p:pic' && tagName !== 'p:sp') return
    const node = $(el)

    // Skip text-bearing shapes so we never alter text boxes
    if (tagName === 'p:sp') {
      const hasText = node.find('a\\:t').toArray().some((t) => $(t).text().trim().length > 0)
      if (hasText) return
    }

    const spPr = node.children('p\\:spPr').first()
    if (spPr.length === 0) return

    const xfrm = spPr.children('a\\:xfrm').first()
    if (xfrm.length === 0) return
    const off = xfrm.children('a\\:off').first()
    const ext = xfrm.children('a\\:ext').first()
    const x = parseIntAttr(off.attr('x'))
    const y = parseIntAttr(off.attr('y'))
    const cx = parseIntAttr(ext.attr('cx'))
    const cy = parseIntAttr(ext.attr('cy'))
    if (x === null || y === null || cx === null || cy === null || cx <= 0 || cy <= 0) return

    const flipH = xfrm.attr('flipH')
    const flipV = xfrm.attr('flipV')
    const hasRotationOrFlip = Boolean(
      (xfrm.attr('rot') && Number.parseInt(xfrm.attr('rot') || '0', 10) !== 0) ||
        flipH === '1' ||
        flipH === 'true' ||
        flipV === '1' ||
        flipV === 'true'
    )

    let hasNonZeroSrcRect = false
    if (tagName === 'p:pic') {
      const srcRect = node.children('p\\:blipFill').first().children('a\\:srcRect').first()
      if (srcRect.length > 0) {
        hasNonZeroSrcRect = ['l', 't', 'r', 'b'].some((attr) => {
          const v = Number.parseInt(srcRect.attr(attr) || '0', 10)
          return Number.isFinite(v) && v !== 0
        })
      }
    }

    const prstGeom = spPr.children('a\\:prstGeom').first()
    const custGeom = spPr.children('a\\:custGeom').first()
    const geomNode = prstGeom.length > 0 ? prstGeom : custGeom
    if (geomNode.length === 0) return

    const rawEl = geomNode[0] as unknown as { startIndex?: number | null; endIndex?: number | null }
    if (
      typeof rawEl.startIndex !== 'number' ||
      typeof rawEl.endIndex !== 'number' ||
      rawEl.endIndex < rawEl.startIndex
    ) {
      return
    }

    let fillHex: string | undefined
    if (tagName === 'p:sp') {
      const srgb = spPr.children('a\\:solidFill').first().children('a\\:srgbClr').first()
      const val = srgb.attr('val')
      if (val && /^[0-9a-f]{6}$/i.test(val)) {
        fillHex = val.toUpperCase()
      }
    }

    candidates.push({
      kind: tagName === 'p:pic' ? 'picture' : 'shape',
      bounds: { x, y, cx, cy },
      fillHex,
      geomStartIndex: rawEl.startIndex,
      geomEndIndex: rawEl.endIndex + 1,
      currentGeomXml: slideXml.slice(rawEl.startIndex, rawEl.endIndex + 1),
      hasCustomGeom: custGeom.length > 0,
      hasRotationOrFlip,
      hasNonZeroSrcRect
    })
  })

  return candidates
}

export interface SlideGeometryNormalizationResult {
  xml: string
  picturesUpdated: number
  shapesUpdated: number
  unchanged: number
  skipped: number
  reasons: GeometryNormalizationReason[]
}

/**
 * Upgrade matched <p:pic> and <p:sp> <a:prstGeom> nodes inside a slide XML to their exact
 * DrawingML rounded geometry (<a:prstGeom prst="roundRect|ellipse|round2SameRect"> or <a:custGeom>).
 *
 * Uses bidirectional matching and exact source-offset splicing so all other XML (relationships,
 * blipFill, xfrm, shadows, borders, animations, Z-order) remains untouched byte-for-byte.
 */
export function normalizeSlideGeometryXml(
  slideXml: string,
  pageId: string,
  specs: readonly GeometrySpec[]
): SlideGeometryNormalizationResult {
  if (specs.length === 0) {
    return {
      xml: slideXml,
      picturesUpdated: 0,
      shapesUpdated: 0,
      unchanged: 0,
      skipped: 0,
      reasons: []
    }
  }

  const candidates = collectTopLevelCandidates(slideXml)
  const reasons: GeometryNormalizationReason[] = []
  const patches: OffsetPatch[] = []
  let picturesUpdated = 0
  let shapesUpdated = 0
  let unchanged = 0
  let skipped = 0

  const matchSpecToCandidates = (spec: GeometrySpec): number[] => {
    const filterByTol = (tol: number): number[] => {
      const hits: number[] = []
      for (let i = 0; i < candidates.length; i += 1) {
        const c = candidates[i]
        if (c.kind !== spec.target) continue
        if (!boundsMatch(c.bounds, spec.bounds, tol)) continue
        // Never allow fill-color conflict when both sides declare a known fillHex
        if (
          spec.target === 'shape' &&
          spec.fillHex &&
          c.fillHex &&
          c.fillHex !== spec.fillHex.toUpperCase()
        ) {
          continue
        }
        hits.push(i)
      }
      return hits
    }

    for (const tol of [STRICT_TOL_EMU, RELAXED_TOL_EMU]) {
      const hits = filterByTol(tol)
      if (hits.length > 0) return hits
    }
    return []
  }

  // Build bidirectional match maps to detect ambiguity cleanly
  const specToCands = new Map<number, number[]>()
  const candToSpecs = new Map<number, number[]>()

  for (let sIdx = 0; sIdx < specs.length; sIdx += 1) {
    const hits = matchSpecToCandidates(specs[sIdx])
    specToCands.set(sIdx, hits)
    for (const cIdx of hits) {
      const list = candToSpecs.get(cIdx) || []
      list.push(sIdx)
      candToSpecs.set(cIdx, list)
    }
  }

  const claimedCandidates = new Set<number>()

  for (let sIdx = 0; sIdx < specs.length; sIdx += 1) {
    const spec = specs[sIdx]
    const hits = (specToCands.get(sIdx) || []).filter((cIdx) => !claimedCandidates.has(cIdx))
    if (hits.length === 0) {
      skipped += 1
      reasons.push({ pageId, sourceId: spec.sourceId, reason: 'no-matching-ooxml-node' })
      continue
    }

    // Pick unique closest candidate if strictly better; refuse true ties
    hits.sort((a, b) => boundsDistance(candidates[a].bounds, spec.bounds) - boundsDistance(candidates[b].bounds, spec.bounds))
    if (
      hits.length > 1 &&
      boundsDistance(candidates[hits[0]].bounds, spec.bounds) ===
        boundsDistance(candidates[hits[1]].bounds, spec.bounds)
    ) {
      skipped += 1
      reasons.push({ pageId, sourceId: spec.sourceId, reason: 'ambiguous-geometry-match' })
      continue
    }

    const chosenIdx = hits[0]
    const reverseSpecs = candToSpecs.get(chosenIdx) || []
    if (reverseSpecs.length > 1) {
      const chosenDist = boundsDistance(candidates[chosenIdx].bounds, spec.bounds)
      const tiedOther = reverseSpecs.some(
        (otherIdx) =>
          otherIdx !== sIdx &&
          boundsDistance(candidates[chosenIdx].bounds, specs[otherIdx].bounds) <= chosenDist
      )
      if (tiedOther) {
        skipped += 1
        reasons.push({ pageId, sourceId: spec.sourceId, reason: 'ambiguous-geometry-match' })
        continue
      }
    }

    const cand = candidates[chosenIdx]
    if (cand.hasRotationOrFlip) {
      skipped += 1
      reasons.push({ pageId, sourceId: spec.sourceId, reason: 'unsupported-rotation-or-flip' })
      continue
    }
    if (cand.hasNonZeroSrcRect) {
      skipped += 1
      reasons.push({ pageId, sourceId: spec.sourceId, reason: 'unsupported-nonzero-srcrect' })
      continue
    }

    const targetGeomXml = buildDrawingMlGeometryXml(
      spec.plan,
      spec.sourceRect.w,
      spec.sourceRect.h
    )

    if (cand.currentGeomXml === targetGeomXml) {
      claimedCandidates.add(chosenIdx)
      unchanged += 1
      continue
    }

    // Preserve unmanaged pre-existing custom geometries
    if (cand.hasCustomGeom) {
      skipped += 1
      reasons.push({ pageId, sourceId: spec.sourceId, reason: 'existing-custom-geometry' })
      continue
    }

    claimedCandidates.add(chosenIdx)
    patches.push({
      start: cand.geomStartIndex,
      end: cand.geomEndIndex,
      replacement: targetGeomXml
    })
    if (spec.target === 'picture') {
      picturesUpdated += 1
    } else {
      shapesUpdated += 1
    }
  }

  if (patches.length === 0) {
    return {
      xml: slideXml,
      picturesUpdated,
      shapesUpdated,
      unchanged,
      skipped,
      reasons
    }
  }

  // Apply patches from back to front so earlier offsets stay valid
  patches.sort((a, b) => b.start - a.start)
  let updatedXml = slideXml
  for (const patch of patches) {
    updatedXml = updatedXml.slice(0, patch.start) + patch.replacement + updatedXml.slice(patch.end)
  }

  return {
    xml: updatedXml,
    picturesUpdated,
    shapesUpdated,
    unchanged,
    skipped,
    reasons
  }
}

/**
 * Post-process a generated PPTX archive in place to apply native DrawingML rounded geometries
 * to matched <p:pic> and <p:sp> elements. Leaves the archive untouched if nothing changes.
 *
 * Run AFTER normalizePptxTableCells and injectNativeChartsIntoPptx so native Excel charts
 * have already converted their placeholder <p:pic> into <p:graphicFrame>.
 */
export function normalizePptxGeometries(
  pptxPath: string,
  sidecars: readonly SlideGeometrySidecar[]
): GeometryNormalizationSummary {
  const summary: GeometryNormalizationSummary = {
    slidesUpdated: 0,
    picturesUpdated: 0,
    shapesUpdated: 0,
    unchanged: 0,
    skipped: 0,
    reasons: []
  }

  if (!sidecars.some((sc) => sc.geometries.length > 0)) {
    return summary
  }

  const archiveBytes = fs.readFileSync(pptxPath)
  if (
    archiveBytes.byteLength < 4 ||
    archiveBytes[0] !== 0x50 ||
    archiveBytes[1] !== 0x4b ||
    archiveBytes[2] !== 0x03 ||
    archiveBytes[3] !== 0x04
  ) {
    return summary
  }

  const entries = unzipSync(new Uint8Array(archiveBytes))

  for (let i = 0; i < sidecars.length; i += 1) {
    const sidecar = sidecars[i]
    if (!sidecar || sidecar.geometries.length === 0) continue
    const slideEntry = `ppt/slides/slide${i + 1}.xml`
    const entryBytes = entries[slideEntry]
    if (!entryBytes) continue

    const xml = strFromU8(entryBytes)
    const result = normalizeSlideGeometryXml(xml, sidecar.pageId, sidecar.geometries)
    summary.picturesUpdated += result.picturesUpdated
    summary.shapesUpdated += result.shapesUpdated
    summary.unchanged += result.unchanged
    summary.skipped += result.skipped
    summary.reasons.push(...result.reasons)

    if (result.picturesUpdated > 0 || result.shapesUpdated > 0) {
      entries[slideEntry] = strToU8(result.xml)
      summary.slidesUpdated += 1
    }
  }

  if (summary.slidesUpdated === 0) {
    return summary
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
  const tmpPath = `${pptxPath}.${process.pid}.${Date.now()}.geom.tmp`
  try {
    fs.writeFileSync(tmpPath, rewritten)
    fs.renameSync(tmpPath, pptxPath)
  } finally {
    if (fs.existsSync(tmpPath)) {
      try {
        fs.unlinkSync(tmpPath)
      } catch {
        // Ignore cleanup errors on already-renamed temp files
      }
    }
  }
  return summary
}

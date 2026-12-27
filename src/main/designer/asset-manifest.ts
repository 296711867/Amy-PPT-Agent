/**
 * 模块 B · 受管图片资产登记器
 *
 * 使用仓库已有的 pngjs 解码入口和 Chromium 渲染器，不依赖 Python。
 * PNG 逐像素计算 alpha 边界，普通 JPEG 直接解析 SOF。
 * 带 EXIF 的 JPEG、WebP 和 SVG 使用隔离的 Chromium 页面解码。
 *
 * SVG 登记为静态 PNG，避免将可执行 SVG 内容复制到会话资源目录。
 * sha256 始终对应实际受管文件的字节。
 *
 * official-web 和 generated 资产接收已下载的本地文件或字节。
 * URL 下载与来源授权由上游已有图片获取入口负责。
 *
 * workDir、sessionDir 应由主进程从受信任的工作目录和会话记录解析。
 */

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createHash, randomUUID } from 'node:crypto'
import { decodePngToRgba, readPngDimensions } from '@server/renderer/png-utils'
import { assertSafeId, validateDesignAssetRecord } from '@shared/designer/schema'
import type { Box, DesignAssetRecord } from '@shared/designer/types'

export type RegisterDesignAssetInput = Pick<
  DesignAssetRecord,
  'role' | 'source' | 'sourceUrl' | 'faceBox'
> & {
  id?: string
  rightsStatus?: DesignAssetRecord['rightsStatus']
  sessionKey?: string
  workDir?: string
  sessionDir?: string
} & (
    | { localPath: string; buffer?: never }
    | { buffer: Uint8Array; localPath?: never }
  )

interface AssetEntry {
  asset: DesignAssetRecord
  sessionKey?: string
}

interface ImageInfo {
  width: number
  height: number
  alpha: boolean
  contentBox: Box
}

interface InspectedImage extends ImageInfo {
  bytes: Buffer
  ext: 'png' | 'jpg' | 'webp'
}

const DEFAULT_ASSET_ROOT = path.join(os.tmpdir(), 'amy-ppt-designer-assets')
const MAX_ASSET_BYTES = 15 * 1024 * 1024
const MIN_IMAGE_DIMENSION = 16
const MAX_IMAGE_DIMENSION = 8192

const ASSET_ID_PATTERN = /^[a-z0-9][a-z0-9_-]{0,63}$/i

const memory = new Map<string, AssetEntry>()

function sha256(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex')
}

function assertAssetSize(size: number): void {
  if (!Number.isSafeInteger(size) || size <= 0 || size > MAX_ASSET_BYTES) {
    throw new Error('Asset must be a non-empty file no larger than 15 MiB')
  }
}

function assertDimensions(width: number, height: number): void {
  if (
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    Math.min(width, height) < MIN_IMAGE_DIMENSION ||
    Math.max(width, height) > MAX_IMAGE_DIMENSION
  ) {
    throw new Error(`Invalid image dimensions: ${width} × ${height}`)
  }
}

/**
 * 检查路径的每一级，拒绝符号链接、目录联接和非常规父目录。
 * createDirectories 仅用于受管目录及会话目录。
 */
function checkedPath(value: string, createDirectories = false): string {
  if (!value || value.includes('\0')) {
    throw new Error('Invalid asset path')
  }

  const full = path.resolve(value)
  let current = path.parse(full).root
  const parts = full.slice(current.length).split(path.sep).filter(Boolean)

  for (const part of parts) {
    current = path.join(current, part)

    if (createDirectories && !fs.existsSync(current)) {
      fs.mkdirSync(current, { mode: 0o700 })
    }

    const stat = fs.lstatSync(current)

    if (
      stat.isSymbolicLink() ||
      ((createDirectories || current !== full) && !stat.isDirectory())
    ) {
      throw new Error(`Unsafe asset path: ${current}`)
    }
  }

  return full
}

/**
 * 从同一个文件描述符读取并校验尺寸，避免路径检查和读取指向不同文件。
 */
function readRegularFile(file: string): Buffer {
  const target = checkedPath(file)
  const initial = fs.lstatSync(target)

  if (!initial.isFile() || initial.isSymbolicLink()) {
    throw new Error(`Asset must be a regular non-symlink file: ${target}`)
  }

  assertAssetSize(initial.size)

  const flags = fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0)
  const fd = fs.openSync(target, flags)

  try {
    const opened = fs.fstatSync(fd)

    if (
      !opened.isFile() ||
      opened.dev !== initial.dev ||
      opened.ino !== initial.ino
    ) {
      throw new Error(`Asset changed during open: ${target}`)
    }

    assertAssetSize(opened.size)

    const bytes = Buffer.alloc(opened.size)
    let offset = 0

    while (offset < bytes.length) {
      const count = fs.readSync(fd, bytes, offset, bytes.length - offset, offset)

      if (count === 0) {
        throw new Error(`Asset was truncated while reading: ${target}`)
      }

      offset += count
    }

    if (fs.fstatSync(fd).size !== offset) {
      throw new Error(`Asset size changed while reading: ${target}`)
    }

    return bytes
  } finally {
    fs.closeSync(fd)
  }
}

function measureContentBox(
  pixels: Buffer,
  width: number,
  height: number
): Box {
  let minX = width
  let minY = height
  let maxX = -1
  let maxY = -1

  for (let y = 0, offset = 3; y < height; y++) {
    for (let x = 0; x < width; x++, offset += 4) {
      if (pixels[offset] === 0) continue

      minX = Math.min(minX, x)
      maxX = Math.max(maxX, x)
      minY = Math.min(minY, y)
      maxY = y
    }
  }

  if (maxX < 0 || maxY < 0) {
    throw new Error('Fully transparent images cannot be registered as design assets')
  }

  return [minX, minY, maxX - minX + 1, maxY - minY + 1]
}

function pngInfo(bytes: Buffer): ImageInfo {
  const header = readPngDimensions(bytes)

  if (!header) {
    throw new Error('Invalid PNG signature or IHDR')
  }

  assertDimensions(header.width, header.height)

  if (bytes.length < 33) {
    throw new Error('Truncated PNG header')
  }

  // PNG color type 4 和 6 带显式 alpha 通道。
  // 调色板或灰度 PNG 还可能通过 tRNS 提供透明度。
  let alpha = bytes[25] === 4 || bytes[25] === 6

  for (let offset = 8; offset + 12 <= bytes.length; ) {
    const length = bytes.readUInt32BE(offset)
    const tag = bytes.toString('latin1', offset + 4, offset + 8)
    const next = offset + 12 + length

    if (next > bytes.length) {
      throw new Error('Invalid PNG chunk length')
    }

    if (tag === 'acTL') {
      throw new Error('Animated PNG cannot be registered as a static design asset')
    }

    if (tag === 'tRNS') alpha = true
    if (tag === 'IDAT') break

    offset = next
  }

  const decoded = decodePngToRgba(bytes)

  if (
    decoded.width !== header.width ||
    decoded.height !== header.height ||
    decoded.data.length !== decoded.width * decoded.height * 4
  ) {
    throw new Error('PNG decoded dimensions do not match its header')
  }

  return {
    width: decoded.width,
    height: decoded.height,
    alpha,
    contentBox: measureContentBox(decoded.data, decoded.width, decoded.height)
  }
}

function jpegInfo(bytes: Buffer): ImageInfo {
  if (
    bytes.length < 12 ||
    bytes[0] !== 0xff ||
    bytes[1] !== 0xd8 ||
    bytes[2] !== 0xff
  ) {
    throw new Error('Invalid JPEG signature')
  }

  for (let offset = 2; offset + 9 < bytes.length && bytes[offset] === 0xff; ) {
    while (offset < bytes.length && bytes[offset] === 0xff) offset++

    if (offset + 3 > bytes.length) break

    const marker = bytes[offset++]

    if (marker === 0xd9 || marker === 0xda) break

    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      continue
    }

    const length = bytes.readUInt16BE(offset)

    if (length < 2 || offset + length > bytes.length) break

    const isSof =
      (marker >= 0xc0 && marker <= 0xc3) ||
      (marker >= 0xc5 && marker <= 0xc7) ||
      (marker >= 0xc9 && marker <= 0xcb) ||
      (marker >= 0xcd && marker <= 0xcf)

    if (isSof && length >= 8) {
      const height = bytes.readUInt16BE(offset + 3)
      const width = bytes.readUInt16BE(offset + 5)

      assertDimensions(width, height)

      const scan = bytes.indexOf(Buffer.from([0xff, 0xda]), offset + length)
      const end = bytes.lastIndexOf(Buffer.from([0xff, 0xd9]))

      if (scan < 0 || end <= scan) {
        throw new Error('JPEG image data is missing or truncated')
      }

      return {
        width,
        height,
        alpha: false,
        contentBox: [0, 0, width, height]
      }
    }

    offset += length
  }

  throw new Error('JPEG SOF marker not found')
}

function isWebp(bytes: Buffer): boolean {
  return (
    bytes.length >= 20 &&
    bytes.toString('latin1', 0, 4) === 'RIFF' &&
    bytes.toString('latin1', 8, 12) === 'WEBP'
  )
}

function webpHasAlpha(bytes: Buffer): boolean {
  const tag = bytes.toString('latin1', 12, 16)

  if (tag === 'VP8X') {
    return (bytes[20] & 0x10) !== 0
  }

  if (tag === 'VP8L') {
    return (bytes[24] & 0x10) !== 0
  }

  return false
}

function validateWebpHeader(bytes: Buffer): void {
  if (bytes.length < 25 || bytes.readUInt32LE(4) + 8 !== bytes.length) {
    throw new Error('Invalid WebP container length')
  }

  const tag = bytes.toString('latin1', 12, 16)

  if (!['VP8X', 'VP8L', 'VP8 '].includes(tag)) {
    throw new Error('Invalid WebP chunk signature')
  }

  if (tag === 'VP8X') {
    if (bytes.length < 30) {
      throw new Error('Truncated extended WebP header')
    }

    if ((bytes[20] & 0x02) !== 0) {
      throw new Error('Animated WebP cannot be registered as a static design asset')
    }

    const width = bytes.readUIntLE(24, 3) + 1
    const height = bytes.readUIntLE(27, 3) + 1

    assertDimensions(width, height)
  }

  if (tag === 'VP8L') {
    if (bytes[20] !== 0x2f) {
      throw new Error('Invalid lossless WebP signature')
    }

    const packed = bytes.readUInt32LE(21)

    assertDimensions((packed & 0x3fff) + 1, ((packed >>> 14) & 0x3fff) + 1)
  }

  if (tag === 'VP8 ') {
    if (
      bytes.length < 30 ||
      bytes[23] !== 0x9d ||
      bytes[24] !== 0x01 ||
      bytes[25] !== 0x2a
    ) {
      throw new Error('Invalid lossy WebP signature')
    }

    assertDimensions(
      bytes.readUInt16LE(26) & 0x3fff,
      bytes.readUInt16LE(28) & 0x3fff
    )
  }
}

function validateSvgSource(bytes: Buffer): void {
  const xml = bytes.toString('utf8').replace(/^\uFEFF/, '').trimStart()

  const svgRoot = /^(?:<\?xml[^>]*>\s*)?(?:<!--[\s\S]*?-->\s*)*<svg(?:\s|>)/i

  if (!svgRoot.test(xml)) {
    throw new Error('Unsupported image signature. Expected PNG, JPEG, WebP or SVG')
  }

  if (
    /<!DOCTYPE|<!ENTITY|<script\b|<foreignObject\b|\0/i.test(xml) ||
    /\son[a-z]+\s*=/i.test(xml) ||
    /(?:href|xlink:href)\s*=\s*["']\s*(?!#)[^"']+/i.test(xml) ||
    /@import\b|javascript\s*:|expression\s*\(/i.test(xml) ||
    /<animate(?:Motion|Transform)?\b|<set\b/i.test(xml)
  ) {
    throw new Error('SVG contains active or external content')
  }
}

/**
 * 使用全新、无导航的隔离页面进行图片解码。
 * 图片通过 data URL 传入，页面不直接加载来源文件或来源网址。
 */
async function rasterizeImage(
  bytes: Buffer,
  mime: 'image/jpeg' | 'image/webp' | 'image/svg+xml'
): Promise<Buffer> {
  const { withRenderPage } = await import('@server/renderer/chromium')

  const dataUrl = `data:${mime};base64,${bytes.toString('base64')}`

  const raster = await withRenderPage(
    {
      width: 32,
      height: 32,
      deviceScaleFactor: 1,
      timeoutMs: 15_000
    },
    async (page) => {
      await page.route('**/*', (route) => route.abort())

      return page.evaluate(async (src: string) => {
        const image = new Image()
        image.src = src

        await image.decode()

        const width = image.naturalWidth
        const height = image.naturalHeight

        if (
          !Number.isInteger(width) ||
          !Number.isInteger(height) ||
          Math.min(width, height) < 16 ||
          Math.max(width, height) > 8192
        ) {
          throw new Error('Decoded image dimensions are outside the asset contract')
        }

        const canvas = document.createElement('canvas')
        canvas.width = width
        canvas.height = height

        const context = canvas.getContext('2d')

        if (!context) {
          throw new Error('Unable to create the image analysis canvas')
        }

        context.drawImage(image, 0, 0, width, height)

        const encoded = canvas.toDataURL('image/png')

        if (!encoded.startsWith('data:image/png;base64,')) {
          throw new Error('Chromium failed to encode the decoded image')
        }

        return encoded.slice('data:image/png;base64,'.length)
      }, dataUrl)
    }
  )

  return Buffer.from(raster, 'base64')
}

async function inspectImage(bytes: Buffer): Promise<InspectedImage> {
  assertAssetSize(bytes.length)

  if (readPngDimensions(bytes)) {
    return {
      bytes,
      ext: 'png',
      ...pngInfo(bytes)
    }
  }

  const jpeg =
    bytes.length >= 3 &&
    bytes[0] === 0xff &&
    bytes[1] === 0xd8 &&
    bytes[2] === 0xff

  if (jpeg) {
    const info = jpegInfo(bytes)

    if (!bytes.includes('Exif\0\0')) {
      return {
        bytes,
        ext: 'jpg',
        ...info
      }
    }

    // Chromium 的实际显示尺寸已应用 EXIF 方向。
    const raster = await rasterizeImage(bytes, 'image/jpeg')
    const oriented = pngInfo(raster)

    return {
      bytes,
      ext: 'jpg',
      width: oriented.width,
      height: oriented.height,
      alpha: false,
      contentBox: [0, 0, oriented.width, oriented.height]
    }
  }

  if (isWebp(bytes)) {
    validateWebpHeader(bytes)

    const raster = await rasterizeImage(bytes, 'image/webp')
    const info = pngInfo(raster)

    return {
      ...info,
      bytes,
      ext: 'webp',
      alpha: webpHasAlpha(bytes)
    }
  }

  validateSvgSource(bytes)

  const raster = await rasterizeImage(bytes, 'image/svg+xml')

  assertAssetSize(raster.length)

  return {
    bytes: raster,
    ext: 'png',
    ...pngInfo(raster)
  }
}

/**
 * 在目标目录内发布完整文件。
 * 临时文件使用独占创建，硬链接发布避免覆盖已有文件或符号链接。
 */
function publishFile(directory: string, fileName: string, bytes: Buffer): string {
  if (
    !fileName ||
    fileName.includes('\0') ||
    fileName.includes('..') ||
    fileName.includes('/') ||
    fileName.includes('\\') ||
    path.basename(fileName) !== fileName
  ) {
    throw new Error(`Unsafe managed file name: ${fileName}`)
  }

  const root = checkedPath(directory, true)
  const target = path.join(root, fileName)
  const temporary = path.join(root, `.${randomUUID()}.tmp`)

  fs.writeFileSync(temporary, bytes, {
    flag: 'wx',
    mode: 0o600
  })

  try {
    if (fs.existsSync(target)) {
      const existing = readRegularFile(target)

      if (!existing.equals(bytes)) {
        throw new Error(`Managed asset name conflict: ${fileName}`)
      }
    } else {
      fs.linkSync(temporary, target)
    }
  } finally {
    fs.unlinkSync(temporary)
  }

  return target
}

function publishIndexFile(directory: string, fileName: string, bytes: Buffer): string {
  if (
    !fileName ||
    fileName.includes('\0') ||
    fileName.includes('..') ||
    fileName.includes('/') ||
    fileName.includes('\\') ||
    path.basename(fileName) !== fileName
  ) {
    throw new Error(`Unsafe managed file name: ${fileName}`)
  }

  const root = checkedPath(directory, true)
  const target = path.join(root, fileName)

  if (fs.existsSync(target)) {
    const stat = fs.lstatSync(target)
    if (stat.isSymbolicLink() || !stat.isFile()) {
      throw new Error(`Managed index target is not a regular file: ${fileName}`)
    }
  }

  const temporary = path.join(root, `.${randomUUID()}.tmp`)
  fs.writeFileSync(temporary, bytes, { flag: 'wx', mode: 0o600 })

  try {
    fs.renameSync(temporary, target)
  } catch (error) {
    fs.rmSync(temporary, { force: true })
    throw error
  }

  return target
}

function validateSessionKey(sessionKey: string | undefined): void {
  if (
    sessionKey !== undefined &&
    (!sessionKey.trim() || sessionKey.includes('\0') || sessionKey.length > 256)
  ) {
    throw new Error('Invalid designer asset session key')
  }
}

export async function registerDesignAsset(
  input: RegisterDesignAssetInput
): Promise<DesignAssetRecord> {
  const {
    sessionKey,
    workDir = DEFAULT_ASSET_ROOT,
    sessionDir,
    sourceUrl,
    faceBox
  } = input

  validateSessionKey(sessionKey)

  if (input.buffer !== undefined) {
    assertAssetSize(input.buffer.byteLength)
  }

  if (sourceUrl !== undefined) {
    const url = new URL(sourceUrl)

    if (
      !['https:', 'http:'].includes(url.protocol) ||
      url.username ||
      url.password
    ) {
      throw new Error('Invalid design asset source URL')
    }
  }

  const original =
    input.buffer !== undefined
      ? Buffer.from(input.buffer)
      : readRegularFile(input.localPath)

  const inspected = await inspectImage(original)
  const { bytes, ext, width, height, alpha, contentBox } = inspected

  assertAssetSize(bytes.length)

  const root = path.resolve(workDir)
  const digest = sha256(bytes)
  const id =
    input.id !== undefined ? assertSafeId(input.id, 'assetId') : randomUUID()

  if (!ASSET_ID_PATTERN.test(id)) {
    throw new Error(`Invalid design asset ID: ${id}`)
  }

  // 若覆盖已有语义 ID，校验既有索引的 sessionKey 属主，防止跨会话资产劫持。
  if (input.id !== undefined) {
    const existingIndexPath = path.join(root, `${id}.json`)
    if (fs.existsSync(existingIndexPath)) {
      const existingEntry = readAssetEntry(existingIndexPath)
      if (existingEntry.sessionKey !== sessionKey) {
        throw new Error(`Asset ID belongs to a different session: ${id}`)
      }
    }
  }

  const fileName =
    input.id !== undefined ? `${id}-${digest.slice(0, 12)}.${ext}` : `${id}.${ext}`

  const asset = validateDesignAssetRecord({
    id,
    role: input.role,
    source: input.source,
    fileName,
    localPath: path.join(root, fileName),
    ...(sourceUrl ? { sourceUrl } : {}),
    sha256: digest,
    width,
    height,
    alpha,
    contentBox,
    ...(faceBox ? { faceBox } : {}),
    rightsStatus: input.rightsStatus ?? 'unverified'
  })

  publishFile(root, fileName, bytes)

  if (sessionDir !== undefined) {
    publishFile(path.join(sessionDir, 'assets', 'images'), fileName, bytes)
  }

  const entry: AssetEntry = {
    asset,
    ...(sessionKey !== undefined ? { sessionKey } : {})
  }

  const indexPath = publishIndexFile(
    root,
    `${id}.json`,
    Buffer.from(JSON.stringify(entry), 'utf8')
  )

  memory.set(indexPath, entry)

  return structuredClone(asset)
}

function readAssetEntry(indexPath: string): AssetEntry {
  const cached = memory.get(indexPath)

  if (cached) return cached

  const raw: unknown = JSON.parse(readRegularFile(indexPath).toString('utf8'))

  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error(`Invalid asset manifest: ${indexPath}`)
  }

  const record = raw as Record<string, unknown>
  const asset = validateDesignAssetRecord(record.asset)

  const shortHash = asset.sha256.slice(0, 12)
  if (
    !ASSET_ID_PATTERN.test(asset.id) ||
    `${asset.id}.json` !== path.basename(indexPath) ||
    !['jpg', 'png', 'webp'].some(
      (ext) =>
        asset.fileName === `${asset.id}.${ext}` ||
        asset.fileName === `${asset.id}-${shortHash}.${ext}`
    )
  ) {
    throw new Error(`Asset manifest identity mismatch: ${indexPath}`)
  }

  const sessionKey = record.sessionKey

  if (sessionKey !== undefined && typeof sessionKey !== 'string') {
    throw new Error(`Invalid session key in asset manifest: ${indexPath}`)
  }

  validateSessionKey(sessionKey)

  // localPath 始终从受管目录重新构造，不信任磁盘 JSON 中的绝对路径。
  asset.localPath = path.join(path.dirname(indexPath), asset.fileName)

  const entry: AssetEntry = {
    asset,
    ...(sessionKey !== undefined ? { sessionKey } : {})
  }

  memory.set(indexPath, entry)

  return entry
}

function readVerifiedAssetBytes(asset: DesignAssetRecord): Buffer {
  if (!asset.localPath) {
    throw new Error(`Managed asset has no local path: ${asset.id}`)
  }

  const bytes = readRegularFile(asset.localPath)

  if (sha256(bytes) !== asset.sha256) {
    throw new Error(`Managed asset SHA-256 mismatch: ${asset.id}`)
  }

  return bytes
}

export function getRegisteredAsset(
  id: string,
  workDir?: string,
  sessionKey?: string
): DesignAssetRecord | undefined {
  validateSessionKey(sessionKey)
  const key = assertSafeId(id, 'assetId')

  if (!ASSET_ID_PATTERN.test(key)) return undefined

  const indexPath = path.resolve(workDir ?? DEFAULT_ASSET_ROOT, `${key}.json`)

  let entry: AssetEntry | undefined

  if (fs.existsSync(indexPath)) {
    entry = readAssetEntry(indexPath)
  } else if (workDir === undefined) {
    for (const [file, candidate] of memory) {
      if (
        candidate.asset.id === key &&
        (sessionKey === undefined || candidate.sessionKey === sessionKey) &&
        fs.existsSync(file)
      ) {
        entry = candidate
        break
      }
    }
  }

  if (!entry) return undefined
  if (sessionKey !== undefined && entry.sessionKey !== sessionKey) {
    return undefined
  }

  readVerifiedAssetBytes(entry.asset)

  return structuredClone(entry.asset)
}

export function listRegisteredAssets(
  sessionKey?: string,
  workDir?: string
): DesignAssetRecord[] {
  validateSessionKey(sessionKey)

  const root = path.resolve(workDir ?? DEFAULT_ASSET_ROOT)
  const entries = new Map<string, AssetEntry>()

  if (workDir === undefined) {
    for (const [file, entry] of memory) {
      if (path.dirname(file) !== root && fs.existsSync(file)) {
        entries.set(file, entry)
      }
    }
  }

  if (fs.existsSync(root)) {
    const files = fs.readdirSync(checkedPath(root)).sort()

    for (const name of files) {
      if (!name.endsWith('.json')) continue

      const id = name.slice(0, -5)

      if (!ASSET_ID_PATTERN.test(id)) continue

      const file = path.join(root, name)

      entries.set(file, readAssetEntry(file))
    }
  }

  return Array.from(entries.values())
    .filter((entry) => sessionKey === undefined || sessionKey === entry.sessionKey)
    .map((entry) => structuredClone(entry.asset))
}

export function copyDesignAssetToSession(
  id: string,
  sessionDir: string,
  workDir?: string
): string {
  const asset = getRegisteredAsset(id, workDir)

  if (!asset) {
    throw new Error(`Unknown registered design asset: ${id}`)
  }

  const bytes = readVerifiedAssetBytes(asset)

  return publishFile(
    path.join(sessionDir, 'assets', 'images'),
    asset.fileName,
    bytes
  )
}

export function clearDesignAssetMemoryCache(): void {
  memory.clear()
}

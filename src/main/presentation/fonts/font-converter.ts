import { execFile } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { promisify } from 'node:util'
import { compress as woff2Compress } from 'woff2-encoder'
import { getResourcesRoot } from '@server/env'
import { isPathInsideDir } from '@shared/path-safety'
import { normalizeFontFileFormat } from '@shared/font-file'
import { getUserFontsRoot, type FontFileEntry, type FontRole, type FontScript } from './font-registry'

const execFileAsync = promisify(execFile)

export type FontOptimizationMode = 'auto' | 'woff2' | 'unicode-split' | 'raw'

export interface FontConverterCapabilities {
  woff2Available: boolean
  unicodeSplitAvailable: boolean
  pythonBin: string | null
  fontToolsVersion: string | null
  brotliVersion: string | null
  cjkAutoSplitThresholdBytes: number
}

export interface FontConversionResult {
  strategy: 'raw' | 'woff2' | 'unicode-split'
  outlineType: 'truetype' | 'cff' | 'woff2' | 'unknown'
  isCjk: boolean
  isVariableInstantiated: boolean
  restrictedEmbedding: boolean
  noSubsetting: boolean
  originalSize: number
  optimizedSize: number
  savingsPercent: number
  chunkCount: number
  avgChunkSize: number
  sourceSha256: string
  notice?: string
  files: FontFileEntry[]
}

export interface ScannedSystemFont {
  /** Opaque server-generated token for safe import (client never passes raw filesystem paths) */
  id: string
  fileName: string
  family: string
  weight: number
  style: 'normal' | 'italic'
  ext: '.ttf' | '.otf' | '.woff2' | '.ttc'
  size: number
  sourceScope: 'windows-system' | 'windows-user' | 'os-system' | 'os-user'
  scripts: FontScript[]
  category: string
  role: FontRole[]
  importable: boolean
  alreadyImported: boolean
  recommendedMode: FontOptimizationMode
  licenseTier: 'open-source' | 'system-local'
  licenseHint: string
}

interface InternalSystemFontRecord extends ScannedSystemFont {
  realPath: string
}

const DEFAULT_CJK_SPLIT_THRESHOLD_BYTES = 1_500_000
const PYTHON_TIMEOUT_MS = 120_000
const PYTHON_MAX_BUFFER = 8 * 1024 * 1024
const CONVERTER_CACHE_VERSION = 'v2'
const SESSION_TOKEN_SECRET = crypto.randomBytes(32)

const UTF8_CHILD_ENV: NodeJS.ProcessEnv = {
  ...process.env,
  PYTHONUTF8: '1',
  PYTHONIOENCODING: 'utf-8'
}

let cachedCapabilities: FontConverterCapabilities | null = null
const systemFontAllowlist = new Map<string, InternalSystemFontRecord>()
const inFlightConversions = new Map<string, Promise<FontConversionResult>>()

const getConversionCacheRoot = (): string => path.join(getUserFontsRoot(), 'convert-cache')

const makeSystemFontId = (realPath: string): string =>
  `sys_${crypto.createHmac('sha256', SESSION_TOKEN_SECRET).update(realPath.toLowerCase()).digest('hex').slice(0, 16)}`

const sha256Buffer = (buf: Buffer | Uint8Array): string =>
  crypto.createHash('sha256').update(buf).digest('hex')

const sha256File = async (filePath: string): Promise<string> => {
  const hash = crypto.createHash('sha256')
  await new Promise<void>((resolve, reject) => {
    const stream = fs.createReadStream(filePath)
    stream.on('data', (chunk) => hash.update(chunk))
    stream.on('error', reject)
    stream.on('end', () => resolve())
  })
  return hash.digest('hex')
}

export type DetectedFontFormat = 'woff2' | 'truetype' | 'opentype' | 'ttc' | 'unknown'

/**
 * Inspect first 4 magic bytes of a font file to prevent disguised/corrupt binaries.
 */
export async function detectFontMagicFormat(filePath: string): Promise<DetectedFontFormat> {
  const fh = await fs.promises.open(filePath, 'r')
  try {
    const header = Buffer.alloc(12)
    const { bytesRead } = await fh.read(header, 0, 12, 0)
    if (bytesRead < 4) return 'unknown'
    const tag = header.subarray(0, 4)
    // wOF2
    if (tag[0] === 0x77 && tag[1] === 0x4f && tag[2] === 0x46 && tag[3] === 0x32) {
      return 'woff2'
    }
    // OTTO (CFF OpenType)
    if (tag[0] === 0x4f && tag[1] === 0x54 && tag[2] === 0x54 && tag[3] === 0x4f) {
      return 'opentype'
    }
    // ttcf (TrueType Collection)
    if (tag[0] === 0x74 && tag[1] === 0x74 && tag[2] === 0x63 && tag[3] === 0x66) {
      return 'ttc'
    }
    // 00 01 00 00 or 'true' or 'typ1' (TrueType)
    if (
      (tag[0] === 0x00 && tag[1] === 0x01 && tag[2] === 0x00 && tag[3] === 0x00) ||
      (tag[0] === 0x74 && tag[1] === 0x72 && tag[2] === 0x75 && tag[3] === 0x65) ||
      (tag[0] === 0x74 && tag[1] === 0x79 && tag[2] === 0x70 && tag[3] === 0x31)
    ) {
      return 'truetype'
    }
    return 'unknown'
  } finally {
    await fh.close()
  }
}

export function getFontConvertScriptPath(): string {
  return path.join(getResourcesRoot(), 'scripts', 'font-convert.py')
}

export async function detectFontConverterCapabilities(
  forceRefresh = false
): Promise<FontConverterCapabilities> {
  if (cachedCapabilities && !forceRefresh) return cachedCapabilities

  const scriptPath = getFontConvertScriptPath()
  const scriptExists = fs.existsSync(scriptPath)
  const candidates = process.platform === 'win32' ? ['python', 'python3', 'py'] : ['python3', 'python']

  let pythonBin: string | null = null
  let fontToolsVersion: string | null = null
  let brotliVersion: string | null = null

  if (scriptExists) {
    for (const candidate of candidates) {
      try {
        const probeArgs =
          candidate === 'py'
            ? ['-3', '-c', 'import json,fontTools,fontTools.subset,brotli;print(json.dumps({"ft":fontTools.__version__,"br":brotli.__version__}))']
            : ['-c', 'import json,fontTools,fontTools.subset,brotli;print(json.dumps({"ft":fontTools.__version__,"br":brotli.__version__}))']
        const { stdout } = await execFileAsync(candidate, probeArgs, {
          shell: false,
          timeout: 8_000,
          maxBuffer: 128 * 1024,
          windowsHide: true,
          env: UTF8_CHILD_ENV
        })
        const parsed = JSON.parse(String(stdout || '').trim()) as { ft?: string; br?: string }
        if (parsed.ft && parsed.br) {
          pythonBin = candidate
          fontToolsVersion = parsed.ft
          brotliVersion = parsed.br
          break
        }
      } catch {
        // Try next candidate
      }
    }
  }

  cachedCapabilities = {
    woff2Available: true,
    unicodeSplitAvailable: Boolean(pythonBin && scriptExists),
    pythonBin,
    fontToolsVersion,
    brotliVersion,
    cjkAutoSplitThresholdBytes: DEFAULT_CJK_SPLIT_THRESHOLD_BYTES
  }
  return cachedCapabilities
}

const sanitizeBaseStem = (value: string): string => {
  const base = path.basename(value).trim() || 'font'
  const ext = path.extname(base)
  const stem = path
    .basename(base, ext)
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
  return (stem || 'font').slice(0, 48)
}

const computeSavingsPercent = (originalSize: number, optimizedSize: number): number => {
  if (originalSize <= 0) return 0
  return Math.max(0, Math.min(99, Math.round(((originalSize - optimizedSize) / originalSize) * 100)))
}

async function convertSingleFilePureNode(args: {
  inputPath: string
  outputDir: string
  baseStem: string
  weight: number
  style: 'normal' | 'italic'
  magic: DetectedFontFormat
  originalSize: number
  sourceSha256: string
  fallbackNotice?: string
}): Promise<FontConversionResult> {
  await fs.promises.mkdir(args.outputDir, { recursive: true })

  if (args.magic === 'woff2') {
    const outName = `${args.baseStem}.woff2`
    const outPath = path.join(args.outputDir, outName)
    await fs.promises.copyFile(args.inputPath, outPath)
    return {
      strategy: 'woff2',
      outlineType: 'woff2',
      isCjk: args.originalSize >= DEFAULT_CJK_SPLIT_THRESHOLD_BYTES,
      isVariableInstantiated: false,
      restrictedEmbedding: false,
      noSubsetting: false,
      originalSize: args.originalSize,
      optimizedSize: args.originalSize,
      savingsPercent: 0,
      chunkCount: 1,
      avgChunkSize: args.originalSize,
      sourceSha256: args.sourceSha256,
      notice: args.fallbackNotice,
      files: [
        {
          file: outName,
          weight: args.weight,
          style: args.style,
          format: 'woff2',
          size: args.originalSize,
          sha256: args.sourceSha256
        }
      ]
    }
  }

  const rawBuf = await fs.promises.readFile(args.inputPath)
  const compressed = await woff2Compress(rawBuf)
  const outBuf = Buffer.from(compressed)
  const outName = `${args.baseStem}.woff2`
  const outPath = path.join(args.outputDir, outName)
  await fs.promises.writeFile(outPath, outBuf)

  const optimizedSize = outBuf.byteLength
  return {
    strategy: 'woff2',
    outlineType: args.magic === 'opentype' ? 'cff' : 'truetype',
    isCjk: args.originalSize >= DEFAULT_CJK_SPLIT_THRESHOLD_BYTES,
    isVariableInstantiated: false,
    restrictedEmbedding: false,
    noSubsetting: false,
    originalSize: args.originalSize,
    optimizedSize,
    savingsPercent: computeSavingsPercent(args.originalSize, optimizedSize),
    chunkCount: 1,
    avgChunkSize: optimizedSize,
    sourceSha256: args.sourceSha256,
    notice: args.fallbackNotice,
    files: [
      {
        file: outName,
        weight: args.weight,
        style: args.style,
        format: 'woff2',
        size: optimizedSize,
        sha256: sha256Buffer(outBuf)
      }
    ]
  }
}

async function tryHydrateFromConversionCache(args: {
  cacheDir: string
  outputDir: string
  baseStem: string
}): Promise<FontConversionResult | null> {
  const manifestPath = path.join(args.cacheDir, 'manifest.json')
  try {
    const raw = await fs.promises.readFile(manifestPath, 'utf-8')
    const cached = JSON.parse(raw) as FontConversionResult
    if (!cached || !Array.isArray(cached.files) || cached.files.length === 0) return null
    await fs.promises.mkdir(args.outputDir, { recursive: true })
    const hydratedFiles: FontFileEntry[] = []
    for (let i = 0; i < cached.files.length; i += 1) {
      const entry = cached.files[i]
      const srcPath = path.join(args.cacheDir, path.basename(entry.file))
      const stat = await fs.promises.stat(srcPath)
      if (!stat.isFile()) return null
      const ext = path.extname(entry.file) || '.woff2'
      const outName =
        cached.files.length > 1
          ? `${args.baseStem}-c${String(i).padStart(3, '0')}${ext}`
          : `${args.baseStem}${ext}`
      await fs.promises.copyFile(srcPath, path.join(args.outputDir, outName))
      hydratedFiles.push({ ...entry, file: outName })
    }
    return { ...cached, files: hydratedFiles }
  } catch {
    return null
  }
}

async function saveToConversionCache(args: {
  cacheDir: string
  outputDir: string
  result: FontConversionResult
}): Promise<void> {
  const tmpCacheDir = `${args.cacheDir}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`
  try {
    await fs.promises.mkdir(tmpCacheDir, { recursive: true })
    const cachedFiles: FontFileEntry[] = []
    for (let i = 0; i < args.result.files.length; i += 1) {
      const entry = args.result.files[i]
      const ext = path.extname(entry.file) || '.woff2'
      const canonicalName =
        args.result.files.length > 1 ? `chunk-${String(i).padStart(3, '0')}${ext}` : `font${ext}`
      await fs.promises.copyFile(
        path.join(args.outputDir, entry.file),
        path.join(tmpCacheDir, canonicalName)
      )
      cachedFiles.push({ ...entry, file: canonicalName })
    }
    const manifest: FontConversionResult = { ...args.result, files: cachedFiles }
    await fs.promises.writeFile(
      path.join(tmpCacheDir, 'manifest.json'),
      `${JSON.stringify(manifest, null, 2)}\n`,
      'utf-8'
    )
    await fs.promises.mkdir(path.dirname(args.cacheDir), { recursive: true })
    try {
      await fs.promises.rename(tmpCacheDir, args.cacheDir)
    } catch {
      // Another concurrent task already populated this content-addressed cache key
      await fs.promises.rm(tmpCacheDir, { recursive: true, force: true }).catch(() => undefined)
    }
  } catch {
    await fs.promises.rm(tmpCacheDir, { recursive: true, force: true }).catch(() => undefined)
  }
}

/**
 * Convert and optionally unicode-range split a TTF / OTF / WOFF2 font file into lightweight webfont assets.
 * Automatically prefers single-process/parallel Python fontTools + brotli for large CJK / Variable Fonts,
 * caches converted artifacts by content hash, deduplicates in-flight jobs, and falls back safely to pure-Node.
 */
export async function convertAndOptimizeFontFile(args: {
  inputPath: string
  outputDir: string
  baseFileName: string
  weight: number
  style: 'normal' | 'italic'
  mode?: FontOptimizationMode
}): Promise<FontConversionResult> {
  const mode: FontOptimizationMode = args.mode || 'auto'
  const inputPath = path.resolve(args.inputPath)
  const stat = await fs.promises.stat(inputPath)
  if (!stat.isFile()) {
    throw new Error(`不是有效字体文件：${path.basename(inputPath)}`)
  }
  const magic = await detectFontMagicFormat(inputPath)
  if (magic === 'ttc') {
    throw new Error('暂不支持直接转换 TTC 字体集合，请直接使用系统字体或先拆分为 TTF/OTF')
  }
  if (magic === 'unknown') {
    throw new Error(`文件头校验失败，不是有效的 TTF / OTF / WOFF2 字体：${path.basename(inputPath)}`)
  }

  const originalSize = stat.size
  const sourceSha256 = await sha256File(inputPath)
  const baseStem = sanitizeBaseStem(args.baseFileName)
  await fs.promises.mkdir(args.outputDir, { recursive: true })

  // Raw passthrough mode
  if (mode === 'raw') {
    const ext =
      path.extname(args.baseFileName).toLowerCase() ||
      (magic === 'woff2' ? '.woff2' : magic === 'opentype' ? '.otf' : '.ttf')
    const outName = `${baseStem}${ext}`
    const outPath = path.join(args.outputDir, outName)
    await fs.promises.copyFile(inputPath, outPath)
    return {
      strategy: 'raw',
      outlineType: magic === 'woff2' ? 'woff2' : magic === 'opentype' ? 'cff' : 'truetype',
      isCjk: originalSize >= DEFAULT_CJK_SPLIT_THRESHOLD_BYTES,
      isVariableInstantiated: false,
      restrictedEmbedding: false,
      noSubsetting: false,
      originalSize,
      optimizedSize: originalSize,
      savingsPercent: 0,
      chunkCount: 1,
      avgChunkSize: originalSize,
      sourceSha256,
      files: [
        {
          file: outName,
          weight: args.weight,
          style: args.style,
          format: normalizeFontFileFormat(undefined, outName),
          size: originalSize,
          sha256: sourceSha256
        }
      ]
    }
  }

  const caps = await detectFontConverterCapabilities()
  const cacheKey = `${CONVERTER_CACHE_VERSION}_${sourceSha256.slice(0, 24)}_${mode}_${args.weight}_${args.style}_${caps.unicodeSplitAvailable ? 'py' : 'node'}`
  const cacheDir = path.join(getConversionCacheRoot(), cacheKey)

  // Fast path 1: content-addressed disk cache hit (< 50ms)
  const cachedHit = await tryHydrateFromConversionCache({
    cacheDir,
    outputDir: args.outputDir,
    baseStem
  })
  if (cachedHit) return cachedHit

  // Fast path 2: wait for identical in-flight conversion, then hydrate from cache
  const existingJob = inFlightConversions.get(cacheKey)
  if (existingJob) {
    await existingJob.catch(() => undefined)
    const afterWaitHit = await tryHydrateFromConversionCache({
      cacheDir,
      outputDir: args.outputDir,
      baseStem
    })
    if (afterWaitHit) return afterWaitHit
  }

  const runConversion = async (): Promise<FontConversionResult> => {
    const looksVariable = /(?:[-_]vf\b|variable|\[wght\]|bahnschrift)/i.test(path.basename(inputPath))
    const shouldUsePython =
      caps.unicodeSplitAvailable &&
      caps.pythonBin &&
      (mode === 'unicode-split' ||
        (mode === 'auto' && (originalSize >= caps.cjkAutoSplitThresholdBytes || looksVariable)) ||
        (mode === 'woff2' && looksVariable))

    let result: FontConversionResult
    if (shouldUsePython && caps.pythonBin) {
      const scriptPath = getFontConvertScriptPath()
      const stagingDir = path.join(
        args.outputDir,
        `.stage-${process.pid}-${crypto.randomBytes(4).toString('hex')}`
      )
      await fs.promises.mkdir(stagingDir, { recursive: true })
      const pyArgs = [
        ...(caps.pythonBin === 'py' ? ['-3'] : []),
        scriptPath,
        '--input',
        inputPath,
        '--output-dir',
        stagingDir,
        '--base-name',
        baseStem,
        '--mode',
        mode,
        '--weight',
        String(args.weight),
        '--style',
        args.style,
        '--cjk-threshold-bytes',
        String(caps.cjkAutoSplitThresholdBytes)
      ]
      try {
        const { stdout } = await execFileAsync(caps.pythonBin, pyArgs, {
          shell: false,
          timeout: PYTHON_TIMEOUT_MS,
          maxBuffer: PYTHON_MAX_BUFFER,
          windowsHide: true,
          env: UTF8_CHILD_ENV
        })
        const parsed = JSON.parse(String(stdout || '').trim()) as {
          ok?: boolean
          strategy?: 'woff2' | 'unicode-split'
          outlineType?: 'truetype' | 'cff'
          isCjk?: boolean
          isVariableInstantiated?: boolean
          restrictedEmbedding?: boolean
          noSubsetting?: boolean
          originalSize?: number
          optimizedSize?: number
          chunkCount?: number
          avgChunkSize?: number
          notice?: string
          files?: FontFileEntry[]
        }
        if (parsed.ok && Array.isArray(parsed.files) && parsed.files.length > 0) {
          for (const item of parsed.files) {
            const safeChunkName = path.basename(String(item.file))
            await fs.promises.rename(
              path.join(stagingDir, safeChunkName),
              path.join(args.outputDir, safeChunkName)
            )
          }
          await fs.promises.rm(stagingDir, { recursive: true, force: true }).catch(() => undefined)
          const optimizedSize = Number(parsed.optimizedSize) || 0
          const avgChunkSize = Number(parsed.avgChunkSize) || optimizedSize
          result = {
            strategy: parsed.strategy === 'unicode-split' ? 'unicode-split' : 'woff2',
            outlineType: parsed.outlineType === 'cff' ? 'cff' : 'truetype',
            isCjk: Boolean(parsed.isCjk),
            isVariableInstantiated: Boolean(parsed.isVariableInstantiated),
            restrictedEmbedding: Boolean(parsed.restrictedEmbedding),
            noSubsetting: Boolean(parsed.noSubsetting),
            originalSize,
            optimizedSize,
            savingsPercent: computeSavingsPercent(originalSize, optimizedSize),
            chunkCount: parsed.files.length,
            avgChunkSize,
            sourceSha256,
            notice: parsed.notice || undefined,
            files: parsed.files.map((item) => ({
              file: path.basename(String(item.file)),
              weight: Number(item.weight) || args.weight,
              style: item.style === 'italic' ? 'italic' : 'normal',
              format: 'woff2',
              size: Number(item.size) || undefined,
              sha256: typeof item.sha256 === 'string' ? item.sha256 : undefined,
              unicodeRange:
                typeof item.unicodeRange === 'string' && item.unicodeRange.trim()
                  ? item.unicodeRange.trim()
                  : undefined
            }))
          }
          await saveToConversionCache({ cacheDir, outputDir: args.outputDir, result })
          return result
        }
        await fs.promises.rm(stagingDir, { recursive: true, force: true }).catch(() => undefined)
      } catch {
        await fs.promises.rm(stagingDir, { recursive: true, force: true }).catch(() => undefined)
        result = await convertSingleFilePureNode({
          inputPath,
          outputDir: args.outputDir,
          baseStem,
          weight: args.weight,
          style: args.style,
          magic,
          originalSize,
          sourceSha256,
          fallbackNotice: '高级分片不可用或超时，已安全回退为内置 Node 单文件 WOFF2 压缩'
        })
        await saveToConversionCache({ cacheDir, outputDir: args.outputDir, result })
        return result
      }
    }

    result = await convertSingleFilePureNode({
      inputPath,
      outputDir: args.outputDir,
      baseStem,
      weight: args.weight,
      style: args.style,
      magic,
      originalSize,
      sourceSha256,
      fallbackNotice:
        mode === 'unicode-split' && !caps.unicodeSplitAvailable
          ? '未检测到 Python fontTools，已使用内置 Node 引擎转为单文件 WOFF2'
          : undefined
    })
    await saveToConversionCache({ cacheDir, outputDir: args.outputDir, result })
    return result
  }

  const jobPromise = runConversion()
  inFlightConversions.set(cacheKey, jobPromise)
  try {
    return await jobPromise
  } finally {
    if (inFlightConversions.get(cacheKey) === jobPromise) {
      inFlightConversions.delete(cacheKey)
    }
  }
}

// ─── Safe Local System Font Discovery ────────────────────────────────────────

interface FontDirCandidate {
  dir: string
  scope: ScannedSystemFont['sourceScope']
}

export function getAllowedSystemFontDirs(): FontDirCandidate[] {
  const dirs: FontDirCandidate[] = []
  if (process.platform === 'win32') {
    const winDir = process.env.WINDIR || 'C:\\Windows'
    dirs.push({ dir: path.join(winDir, 'Fonts'), scope: 'windows-system' })
    const localAppData = process.env.LOCALAPPDATA
    if (localAppData) {
      dirs.push({
        dir: path.join(localAppData, 'Microsoft', 'Windows', 'Fonts'),
        scope: 'windows-user'
      })
    }
  } else if (process.platform === 'darwin') {
    dirs.push({ dir: '/System/Library/Fonts', scope: 'os-system' })
    dirs.push({ dir: '/Library/Fonts', scope: 'os-system' })
    if (process.env.HOME) {
      dirs.push({ dir: path.join(process.env.HOME, 'Library', 'Fonts'), scope: 'os-user' })
    }
  } else {
    dirs.push({ dir: '/usr/share/fonts', scope: 'os-system' })
    if (process.env.HOME) {
      dirs.push({ dir: path.join(process.env.HOME, '.local', 'share', 'fonts'), scope: 'os-user' })
    }
  }
  return dirs.filter((entry) => {
    try {
      return fs.existsSync(entry.dir) && fs.statSync(entry.dir).isDirectory()
    } catch {
      return false
    }
  })
}

const KNOWN_FRIENDLY_FAMILY_PATTERNS: Array<{
  pattern: RegExp
  family: string
  scripts: FontScript[]
  category: string
  role: FontRole[]
  licenseTier: 'open-source' | 'system-local'
  licenseHint: string
}> = [
  {
    pattern: /^HarmonyOS[_ -]?Sans[_ -]?SC/i,
    family: 'HarmonyOS Sans SC',
    scripts: ['cjk', 'latin'],
    category: 'sans',
    role: ['title', 'subtitle', 'body'],
    licenseTier: 'open-source',
    licenseHint: '华为免费商用字体（可转轻量 WOFF2 分片）'
  },
  {
    pattern: /^(?:SourceHanSans(?:CN|SC)|思源黑体|NotoSansSC)/i,
    family: 'Source Han Sans CN',
    scripts: ['cjk', 'latin'],
    category: 'sans',
    role: ['title', 'subtitle', 'body'],
    licenseTier: 'open-source',
    licenseHint: 'SIL OFL 开源免费商用'
  },
  {
    pattern: /^(?:SourceHanSerif(?:CN|SC)|思源宋体|NotoSerifSC)/i,
    family: 'Source Han Serif CN',
    scripts: ['cjk', 'latin'],
    category: 'serif',
    role: ['title', 'subtitle', 'body'],
    licenseTier: 'open-source',
    licenseHint: 'SIL OFL 开源免费商用'
  },
  {
    pattern: /^(?:LXGWWenKai|霞鹜文楷)/i,
    family: 'LXGW WenKai',
    scripts: ['cjk', 'latin'],
    category: 'serif',
    role: ['title', 'subtitle', 'body'],
    licenseTier: 'open-source',
    licenseHint: 'SIL OFL 开源免费商用'
  },
  {
    pattern: /^(?:SmileySans|得意黑)/i,
    family: 'Smiley Sans',
    scripts: ['cjk', 'latin'],
    category: 'display',
    role: ['title', 'subtitle'],
    licenseTier: 'open-source',
    licenseHint: 'SIL OFL 开源免费商用'
  },
  {
    pattern: /^Cascadia(?:Code|Mono)/i,
    family: 'Cascadia Code',
    scripts: ['latin'],
    category: 'monospace',
    role: ['subtitle', 'body'],
    licenseTier: 'open-source',
    licenseHint: 'Microsoft SIL OFL 开源'
  },
  {
    pattern: /^Deng[bl]?$/i,
    family: 'DengXian',
    scripts: ['cjk', 'latin'],
    category: 'sans',
    role: ['title', 'subtitle', 'body'],
    licenseTier: 'system-local',
    licenseHint: 'Windows 内置等线（仅限本机个人预览，请勿分发）'
  },
  {
    pattern: /^STKAITI/i,
    family: 'STKaiti',
    scripts: ['cjk', 'latin'],
    category: 'serif',
    role: ['title', 'subtitle'],
    licenseTier: 'system-local',
    licenseHint: '本机华文楷体（仅限本机个人预览，请勿分发）'
  },
  {
    pattern: /^STFANGSO/i,
    family: 'STFangsong',
    scripts: ['cjk', 'latin'],
    category: 'serif',
    role: ['title', 'subtitle', 'body'],
    licenseTier: 'system-local',
    licenseHint: '本机华文仿宋（仅限本机个人预览，请勿分发）'
  },
  {
    pattern: /^STSONG/i,
    family: 'STSong',
    scripts: ['cjk', 'latin'],
    category: 'serif',
    role: ['title', 'subtitle', 'body'],
    licenseTier: 'system-local',
    licenseHint: '本机华文宋体（仅限本机个人预览，请勿分发）'
  },
  {
    pattern: /^STXIHEI/i,
    family: 'STXihei',
    scripts: ['cjk', 'latin'],
    category: 'sans',
    role: ['title', 'subtitle', 'body'],
    licenseTier: 'system-local',
    licenseHint: '本机华文细黑（仅限本机个人预览，请勿分发）'
  },
  {
    pattern: /^SIMHEI/i,
    family: 'SimHei',
    scripts: ['cjk', 'latin'],
    category: 'sans',
    role: ['title', 'subtitle', 'body'],
    licenseTier: 'system-local',
    licenseHint: 'Windows 内置黑体（仅限本机个人预览，请勿分发）'
  },
  {
    pattern: /^SIMKAI/i,
    family: 'KaiTi',
    scripts: ['cjk', 'latin'],
    category: 'serif',
    role: ['title', 'subtitle'],
    licenseTier: 'system-local',
    licenseHint: 'Windows 内置楷体（仅限本机个人预览，请勿分发）'
  },
  {
    pattern: /^bahnschrift/i,
    family: 'Bahnschrift',
    scripts: ['latin'],
    category: 'sans',
    role: ['title', 'subtitle', 'body'],
    licenseTier: 'system-local',
    licenseHint: 'Windows 内置工业无衬线（仅限本机个人预览）'
  }
]

const guessWeightFromFileName = (stem: string): { weight: number; style: 'normal' | 'italic' } => {
  const isItalic = /(?:italic|oblique|[-_]i$)/i.test(stem)
  if (/(?:thin|hairline)/i.test(stem)) return { weight: 100, style: isItalic ? 'italic' : 'normal' }
  if (/(?:extralight|ultralight)/i.test(stem)) return { weight: 200, style: isItalic ? 'italic' : 'normal' }
  if (/(?:light|[-_]l$|dengl$)/i.test(stem)) return { weight: 300, style: isItalic ? 'italic' : 'normal' }
  if (/(?:medium|[-_]m$)/i.test(stem)) return { weight: 500, style: isItalic ? 'italic' : 'normal' }
  if (/(?:semibold|demibold)/i.test(stem)) return { weight: 600, style: isItalic ? 'italic' : 'normal' }
  if (/(?:extrabold|ultrabold)/i.test(stem)) return { weight: 800, style: isItalic ? 'italic' : 'normal' }
  if (/(?:black|heavy|超粗)/i.test(stem)) return { weight: 900, style: isItalic ? 'italic' : 'normal' }
  if (/(?:bold|[-_]b$|dengb$|粗)/i.test(stem)) return { weight: 700, style: isItalic ? 'italic' : 'normal' }
  return { weight: 400, style: isItalic ? 'italic' : 'normal' }
}

const inferFontMetadata = (fileName: string, size: number): {
  family: string
  weight: number
  style: 'normal' | 'italic'
  scripts: FontScript[]
  category: string
  role: FontRole[]
  licenseTier: 'open-source' | 'system-local'
  licenseHint: string
} => {
  const ext = path.extname(fileName)
  const stem = path.basename(fileName, ext)
  const { weight, style } = guessWeightFromFileName(stem)

  for (const preset of KNOWN_FRIENDLY_FAMILY_PATTERNS) {
    if (preset.pattern.test(stem)) {
      return {
        family: preset.family,
        weight,
        style,
        scripts: preset.scripts,
        category: preset.category,
        role: preset.role,
        licenseTier: preset.licenseTier,
        licenseHint: preset.licenseHint
      }
    }
  }

  const hasCjkName = /[\u3400-\u9fff]/.test(stem)
  const looksCjkBySize = size >= 2_500_000
  const isCjk =
    hasCjkName ||
    looksCjkBySize ||
    /(?:^|[-_\s])(?:sc|cn|tc|hk|cjk|han|song|hei|kai|fang|yahei|simsun|simhei|simkai|deng)(?:$|[-_\s])/i.test(
      stem
    )
  const cleanedFamily = stem
    .replace(/[-_](?:regular|normal|bold|medium|light|heavy|black|semibold|thin|italic|vf)$/i, '')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()

  const looksSerif =
    /(?:(?<!sans[-_\s]?)serif|song|kai|fang|georgia|times|cambria|宋|楷|仿宋|明)/i.test(stem)
  const looksMono = /(?:mono|code|consola|courier|menlo|fira)/i.test(stem)
  const looksDisplay = /(?:display|poster|超粗|毛笔|行书|草书|手写|综艺|菱心|叶根友)/i.test(stem)

  const category = looksMono ? 'monospace' : looksDisplay ? 'display' : looksSerif ? 'serif' : 'sans'
  const role: FontRole[] = looksDisplay ? ['title', 'subtitle'] : ['title', 'subtitle', 'body']

  return {
    family: cleanedFamily || stem,
    weight,
    style,
    scripts: isCjk ? ['cjk', 'latin'] : ['latin'],
    category,
    role,
    licenseTier: 'system-local',
    licenseHint: '本机已安装字体（请确认授权范围，仅限个人/合规使用）'
  }
}

const SUPPORTED_SCAN_EXTS = new Set(['.ttf', '.otf', '.woff2', '.ttc'])

/**
 * Safely scan local OS font directories (non-recursive 1-level scan on Windows, symlink-rejected).
 * Populates an internal allowlist map so `importSystemFont` only accepts opaque server IDs.
 */
export async function scanLocalSystemFonts(args: {
  existingUserFamilies: ReadonlySet<string>
  query?: string
  onlyCjkOrOpenSource?: boolean
}): Promise<ScannedSystemFont[]> {
  const dirs = getAllowedSystemFontDirs()
  const results: ScannedSystemFont[] = []
  const nextAllowlistEntries: Array<[string, InternalSystemFontRecord]> = []
  const seenRealPaths = new Set<string>()
  const normalizedQuery = String(args.query || '').trim().toLowerCase()

  for (const { dir, scope } of dirs) {
    let realRoot: string
    try {
      realRoot = await fs.promises.realpath(dir)
    } catch {
      continue
    }
    let entries: fs.Dirent[]
    try {
      entries = await fs.promises.readdir(dir, { withFileTypes: true })
    } catch {
      continue
    }

    for (const entry of entries) {
      if (entry.isSymbolicLink() || !entry.isFile()) continue
      const ext = path.extname(entry.name).toLowerCase()
      if (!SUPPORTED_SCAN_EXTS.has(ext)) continue

      const candidatePath = path.join(dir, entry.name)
      let realPath: string
      let stat: fs.Stats
      try {
        const lstat = await fs.promises.lstat(candidatePath)
        if (lstat.isSymbolicLink() || !lstat.isFile()) continue
        realPath = await fs.promises.realpath(candidatePath)
        if (!isPathInsideDir(realPath, realRoot)) continue
        stat = lstat
      } catch {
        continue
      }

      if (seenRealPaths.has(realPath.toLowerCase())) continue
      seenRealPaths.add(realPath.toLowerCase())

      // Skip excessively huge files (> 40MB) to keep scanning & conversion responsive
      if (stat.size <= 0 || stat.size > 40 * 1024 * 1024) continue

      const meta = inferFontMetadata(entry.name, stat.size)
      const importable = ext !== '.ttc' && stat.size <= 30 * 1024 * 1024
      const id = makeSystemFontId(realPath)
      const recommendedMode: FontOptimizationMode =
        ext === '.woff2'
          ? 'woff2'
          : meta.scripts.includes('cjk') && stat.size >= DEFAULT_CJK_SPLIT_THRESHOLD_BYTES
            ? 'unicode-split'
            : 'woff2'

      const record: InternalSystemFontRecord = {
        id,
        fileName: entry.name,
        family: meta.family,
        weight: meta.weight,
        style: meta.style,
        ext: ext as ScannedSystemFont['ext'],
        size: stat.size,
        sourceScope: scope,
        scripts: meta.scripts,
        category: meta.category,
        role: meta.role,
        importable,
        alreadyImported:
          args.existingUserFamilies.has(meta.family.toLowerCase()) ||
          args.existingUserFamilies.has(`${meta.family} web`.toLowerCase()),
        recommendedMode,
        licenseTier: meta.licenseTier,
        licenseHint: meta.licenseHint,
        realPath
      }
      nextAllowlistEntries.push([id, record])

      if (args.onlyCjkOrOpenSource && !meta.scripts.includes('cjk') && meta.licenseTier !== 'open-source') {
        continue
      }
      if (
        normalizedQuery &&
        !record.family.toLowerCase().includes(normalizedQuery) &&
        !record.fileName.toLowerCase().includes(normalizedQuery) &&
        !record.licenseHint.toLowerCase().includes(normalizedQuery)
      ) {
        continue
      }
      const { realPath: _hidden, ...publicItem } = record
      results.push(publicItem)
    }
  }

  // Atomically upsert scanned entries into allowlist without clearing in-flight tokens
  for (const [id, record] of nextAllowlistEntries) {
    systemFontAllowlist.set(id, record)
  }

  // Sort: open-source first -> CJK first -> user-installed fonts -> alphabetical
  results.sort((a, b) => {
    if (a.licenseTier !== b.licenseTier) return a.licenseTier === 'open-source' ? -1 : 1
    const aCjk = a.scripts.includes('cjk') ? 0 : 1
    const bCjk = b.scripts.includes('cjk') ? 0 : 1
    if (aCjk !== bCjk) return aCjk - bCjk
    if (a.importable !== b.importable) return a.importable ? -1 : 1
    return a.family.localeCompare(b.family) || a.weight - b.weight
  })

  return results
}

/**
 * Resolve an opaque system font ID against the server-verified allowlist AND re-verify
 * realpath containment before reading (defense in depth against TOCTOU / symlink attacks).
 */
export async function resolveVerifiedSystemFontPath(
  systemFontId: string
): Promise<InternalSystemFontRecord | null> {
  const id = String(systemFontId || '').trim()
  if (!/^sys_[a-f0-9]{16}$/.test(id)) return null
  const record = systemFontAllowlist.get(id)
  if (!record || !record.importable) return null

  const allowedDirs = getAllowedSystemFontDirs()
  try {
    const lstat = await fs.promises.lstat(record.realPath)
    if (lstat.isSymbolicLink() || !lstat.isFile()) return null
    const currentReal = await fs.promises.realpath(record.realPath)
    const allowed = allowedDirs.some(({ dir }) => {
      try {
        return isPathInsideDir(currentReal, fs.realpathSync(dir))
      } catch {
        return false
      }
    })
    if (!allowed) return null
    return { ...record, realPath: currentReal }
  } catch {
    return null
  }
}

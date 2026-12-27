/**
 * Amy Designer Workflow — isolated SVG rasterization worker.
 *
 * Input:
 *   UTF-8 JSON from stdin or --batch-file.
 *
 * Output:
 *   One structured JSON object on stdout.
 *
 * The Python wrapper owns input validation, deduplication, staged output
 * publication and final PNG verification.
 */

import fs from 'node:fs/promises'
import path from 'node:path'
import process from 'node:process'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url))
const PROJECT_ROOT = path.resolve(SCRIPT_DIR, '..', '..')

const requireFromProject = createRequire(path.join(PROJECT_ROOT, 'package.json'))

const MAX_BATCH_BYTES = 96 * 1024 * 1024
const MAX_SVG_BYTES = 2 * 1024 * 1024
const MAX_JOBS = 1024
const MAX_DIMENSION = 8192
const MAX_IMAGE_PIXELS = 32 * 1024 * 1024
const MAX_BATCH_PIXELS = 256 * 1024 * 1024

const JOB_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/

const SVG_NAMESPACE = 'http://www.w3.org/2000/svg'
const XLINK_NAMESPACE = 'http://www.w3.org/1999/xlink'

const TEMP_FILE_PATTERN = /^\.amy-designer-[A-Za-z0-9_-]+\.tmp$/

const PNG_SIGNATURE = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a
])

const EXIT_OK = 0
const EXIT_FAILED = 1
const EXIT_USAGE = 2
const EXIT_INCOMPLETE = 3

class WorkerError extends Error {
  constructor(code, message, exitCode = EXIT_FAILED) {
    super(message)
    this.name = 'WorkerError'
    this.code = code
    this.exitCode = exitCode
  }
}

function usage(code, message) {
  return new WorkerError(code, message, EXIT_USAGE)
}

function unavailable(message) {
  return new WorkerError('RASTERIZER_UNAVAILABLE', message, EXIT_INCOMPLETE)
}

function emit(result) {
  process.stdout.write(`${JSON.stringify(result)}\n`)
}

function parseArguments(argv) {
  const options = {
    batchFile: undefined,
    browserPath: undefined
  }

  const seen = new Set()

  for (let index = 0; index < argv.length; index += 1) {
    const option = argv[index]

    if (option !== '--batch-file' && option !== '--browser-path') {
      throw usage('UNKNOWN_ARGUMENT', `Unknown argument: ${option}`)
    }

    if (seen.has(option)) {
      throw usage('DUPLICATE_ARGUMENT', `Repeated argument: ${option}`)
    }

    seen.add(option)

    const value = argv[index + 1]

    if (!value || value.startsWith('--') || value.includes('\0')) {
      throw usage('MISSING_ARGUMENT_VALUE', `${option} requires a valid path.`)
    }

    if (option === '--batch-file') {
      options.batchFile = value
    } else {
      options.browserPath = value
    }

    index += 1
  }

  return options
}

async function readStdin() {
  const chunks = []
  let totalBytes = 0

  for await (const chunk of process.stdin) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)

    totalBytes += buffer.length

    if (totalBytes > MAX_BATCH_BYTES) {
      throw usage('BATCH_TOO_LARGE', 'The stdin batch exceeds the size limit.')
    }

    chunks.push(buffer)
  }

  return Buffer.concat(chunks, totalBytes)
}

async function readBatch(batchFile) {
  let bytes

  if (batchFile) {
    const resolved = path.resolve(batchFile)
    const info = await fs.lstat(resolved)

    if (!info.isFile() || info.isSymbolicLink()) {
      throw usage('INVALID_BATCH_FILE', 'Expected a regular batch JSON file.')
    }

    if (info.size <= 0 || info.size > MAX_BATCH_BYTES) {
      throw usage('BATCH_TOO_LARGE', 'Invalid batch JSON file size.')
    }

    bytes = await fs.readFile(resolved)
  } else {
    bytes = await readStdin()
  }

  if (!bytes.length || bytes.length > MAX_BATCH_BYTES) {
    throw usage('INVALID_BATCH_SIZE', 'Batch JSON is empty or too large.')
  }

  let raw

  try {
    raw = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    throw usage('INVALID_BATCH_ENCODING', 'Batch JSON must be valid UTF-8.')
  }

  try {
    return JSON.parse(raw)
  } catch (error) {
    throw usage('INVALID_BATCH_JSON', `Cannot parse batch JSON: ${error.message}`)
  }
}

function positiveInteger(value, label) {
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw usage('INVALID_INTEGER', `${label} must be a positive safe integer.`)
  }

  return value
}

function decodeXmlAttribute(value) {
  return value.replace(
    /&(?:#x([0-9a-f]+)|#([0-9]+)|(amp|quot|apos|lt|gt));/gi,
    (whole, hexadecimal, decimal, named) => {
      if (named) {
        const entities = {
          amp: '&',
          quot: '"',
          apos: "'",
          lt: '<',
          gt: '>'
        }

        return entities[named.toLowerCase()]
      }

      const codepoint = hexadecimal
        ? Number.parseInt(hexadecimal, 16)
        : Number.parseInt(decimal, 10)

      if (
        !Number.isInteger(codepoint) ||
        codepoint < 0 ||
        codepoint > 0x10ffff ||
        (codepoint >= 0xd800 && codepoint <= 0xdfff)
      ) {
        throw usage('UNSAFE_SVG', 'Invalid numeric XML character reference.')
      }

      return String.fromCodePoint(codepoint)
    }
  )
}

function validateSvg(svg) {
  if (typeof svg !== 'string' || !svg.trim()) {
    throw usage('INVALID_SVG', 'SVG content must be a non-empty string.')
  }

  if (Buffer.byteLength(svg, 'utf8') > MAX_SVG_BYTES) {
    throw usage('SVG_TOO_LARGE', 'SVG exceeds the maximum size.')
  }

  if (svg.includes('\0')) {
    throw usage('UNSAFE_SVG', 'Null characters are not accepted.')
  }

  if (!/^\s*<svg(?:\s|\/?>)/.test(svg)) {
    throw usage('INVALID_SVG_ROOT', 'Expected a standalone SVG document.')
  }

  if (/<!\s*(?:DOCTYPE|ENTITY)|<\?|<!\[CDATA\[/i.test(svg)) {
    throw usage(
      'UNSAFE_SVG',
      'Declarations, processing instructions and raw CDATA are not accepted.'
    )
  }

  if (
    /<\s*(?:[\w.-]+:)?(?:script|foreignObject|iframe|object|embed|link|audio|video|canvas|handler|listener|set|discard|animation|animate[\w.-]*)\b/i.test(
      svg
    )
  ) {
    throw usage('UNSAFE_SVG', 'Active or foreign SVG content was rejected.')
  }

  if (/<\s*(?:[\w.-]+:)?(?:text|tspan|textPath)\b/i.test(svg)) {
    throw usage('SVG_CONTAINS_TEXT', 'Editable text must remain outside raster assets.')
  }

  if (/\s(?:[\w.-]+:)?on[\w.-]*\s*=/i.test(svg)) {
    throw usage('UNSAFE_SVG', 'SVG event-handler attributes are not accepted.')
  }

  if (/\s(?:xml:base|srcset|formaction|action)\s*=/i.test(svg)) {
    throw usage('UNSAFE_SVG', 'Non-local resource attributes are not accepted.')
  }

  const rootTag = svg.match(/^\s*<svg\b[^>]*>/)?.[0] || ''

  if (!/\sxmlns\s*=\s*(["'])http:\/\/www\.w3\.org\/2000\/svg\1/.test(rootTag)) {
    throw usage('INVALID_SVG_NAMESPACE', 'The canonical SVG namespace is required.')
  }

  // Namespace declarations are identifiers. Validate them separately
  // before checking the remaining document for external URLs.
  const withoutNamespaces = svg.replace(
    /\sxmlns(?::([\w.-]+))?\s*=\s*(["'])(.*?)\2/gis,
    (whole, prefix, quote, uri) => {
      const svgNamespace = !prefix && uri === SVG_NAMESPACE
      const xlinkNamespace = prefix === 'xlink' && uri === XLINK_NAMESPACE

      if (!svgNamespace && !xlinkNamespace) {
        throw usage('UNSAFE_SVG', 'Unexpected XML namespace declaration.')
      }

      return ''
    }
  )

  for (const match of withoutNamespaces.matchAll(
    /\s(?:[\w.-]+:)?(?:href|src)\s*=\s*(["'])(.*?)\1/gis
  )) {
    const value = decodeXmlAttribute(match[2])

    if (!/^#[\p{L}\p{N}\p{M}_.:-]+$/u.test(value)) {
      throw usage('UNSAFE_SVG', 'Only internal SVG fragment references are accepted.')
    }
  }

  const decoded = decodeXmlAttribute(withoutNamespaces)

  if (
    /(?:javascript|vbscript|https?|file|data)\s*:/i.test(decoded) ||
    /\/\//.test(decoded)
  ) {
    throw usage('UNSAFE_SVG', 'An external or active URL was rejected.')
  }

  if (/\\|\/\*|@/i.test(decoded)) {
    throw usage('UNSAFE_SVG', 'CSS escapes, comments and at-rules are not accepted.')
  }

  const withoutInternalPaintReferences = decoded.replace(
    /url\s*\(\s*(["']?)#[\p{L}\p{N}\p{M}_.:-]+\1\s*\)/giu,
    ''
  )

  if (
    /url\s*\(|(?:image-set|-webkit-image-set|expression|behavior|-moz-binding)\s*\(/i.test(
      withoutInternalPaintReferences
    )
  ) {
    throw usage('UNSAFE_SVG', 'Only internal CSS paint references are accepted.')
  }

  return svg
}

function validateBatch(batch) {
  if (!batch || typeof batch !== 'object' || Array.isArray(batch)) {
    throw usage('INVALID_BATCH', 'The batch must be a JSON object.')
  }

  const scale = positiveInteger(batch.scale, 'scale')

  if (!Array.isArray(batch.jobs) || !batch.jobs.length || batch.jobs.length > MAX_JOBS) {
    throw usage('INVALID_JOBS', `Expected between 1 and ${MAX_JOBS} raster jobs.`)
  }

  const seenIds = new Set()
  const seenOutputs = new Set()

  let totalPixels = 0

  const jobs = batch.jobs.map((job, index) => {
    if (!job || typeof job !== 'object' || Array.isArray(job)) {
      throw usage('INVALID_JOB', `jobs[${index}] must be an object.`)
    }

    const { id, svg, outputPath } = job

    if (typeof id !== 'string' || !JOB_ID_PATTERN.test(id)) {
      throw usage('INVALID_JOB_ID', `Invalid job ID at index ${index}.`)
    }

    const idKey = id.toLowerCase()

    if (seenIds.has(idKey)) {
      throw usage('DUPLICATE_JOB_ID', `Repeated raster job ID: ${id}`)
    }

    seenIds.add(idKey)

    const width = positiveInteger(job.width, `${id}.width`)
    const height = positiveInteger(job.height, `${id}.height`)

    const pixelWidth = width * scale
    const pixelHeight = height * scale

    if (
      !Number.isSafeInteger(pixelWidth) ||
      !Number.isSafeInteger(pixelHeight) ||
      Math.max(pixelWidth, pixelHeight) > MAX_DIMENSION ||
      pixelWidth * pixelHeight > MAX_IMAGE_PIXELS
    ) {
      throw usage('RASTER_DIMENSION_LIMIT', `${id}: invalid output dimensions.`)
    }

    totalPixels += pixelWidth * pixelHeight

    if (totalPixels > MAX_BATCH_PIXELS) {
      throw usage('BATCH_PIXEL_LIMIT', 'The batch exceeds the pixel budget.')
    }

    if (
      typeof outputPath !== 'string' ||
      !path.isAbsolute(outputPath) ||
      outputPath.includes('\0')
    ) {
      throw usage('INVALID_OUTPUT', `${id}: an absolute output path is required.`)
    }

    const resolvedOutput = path.resolve(outputPath)

    if (!TEMP_FILE_PATTERN.test(path.basename(resolvedOutput))) {
      throw usage(
        'INVALID_STAGED_OUTPUT',
        `${id}: output must be a temporary file allocated by common.py.`
      )
    }

    const outputKey = resolvedOutput.normalize('NFC').toLowerCase()

    if (seenOutputs.has(outputKey)) {
      throw usage('DUPLICATE_OUTPUT', `${id}: output path is already in use.`)
    }

    seenOutputs.add(outputKey)

    return {
      id,
      svg: validateSvg(svg),
      width,
      height,
      pixelWidth,
      pixelHeight,
      outputPath: resolvedOutput
    }
  })

  return { scale, jobs }
}

async function validateStagedOutput(outputPath) {
  const parent = path.dirname(outputPath)
  const resolvedParent = await fs.realpath(parent)

  const normalize = (value) =>
    process.platform === 'win32'
      ? path.normalize(value).toLowerCase()
      : path.normalize(value)

  if (normalize(parent) !== normalize(resolvedParent)) {
    throw usage(
      'UNSAFE_OUTPUT_DIRECTORY',
      'The output directory must not resolve through a symbolic link.'
    )
  }

  const info = await fs.lstat(outputPath)

  if (
    !info.isFile() ||
    info.isSymbolicLink() ||
    info.nlink !== 1 ||
    info.size !== 0
  ) {
    throw usage(
      'INVALID_STAGED_OUTPUT',
      'Expected an empty, regular, single-link temporary output file.'
    )
  }

  return info
}

async function writeStagedPng(outputPath, png) {
  if (
    !Buffer.isBuffer(png) ||
    png.length < PNG_SIGNATURE.length ||
    !png.subarray(0, PNG_SIGNATURE.length).equals(PNG_SIGNATURE)
  ) {
    throw new WorkerError('INVALID_PNG', 'Chromium did not return a valid PNG signature.')
  }

  const expected = await validateStagedOutput(outputPath)

  // Open without truncation. Check the identity again before writing.
  const handle = await fs.open(outputPath, 'r+')

  try {
    const actual = await handle.stat()

    if (
      !actual.isFile() ||
      actual.size !== 0 ||
      actual.nlink !== 1 ||
      actual.dev !== expected.dev ||
      actual.ino !== expected.ino
    ) {
      throw new WorkerError(
        'STAGED_OUTPUT_CHANGED',
        'The staged output changed before publication.'
      )
    }

    await handle.writeFile(png)
  } finally {
    await handle.close()
  }
}

async function loadChromium() {
  let playwright

  try {
    playwright = requireFromProject('playwright-core')
  } catch (error) {
    throw unavailable(`Cannot load the project playwright-core dependency: ${error.message}`)
  }

  if (!playwright?.chromium) {
    throw unavailable('playwright-core does not expose Chromium.')
  }

  return playwright.chromium
}

function browserCandidates() {
  const candidates = []

  for (const variable of ['AMY_CHROME_PATH', 'CHROME_PATH']) {
    const value = process.env[variable]?.trim()

    if (value) {
      candidates.push(value)
    }
  }

  if (process.platform === 'win32') {
    const roots = [
      process.env.PROGRAMFILES,
      process.env['PROGRAMFILES(X86)'],
      process.env.LOCALAPPDATA
    ].filter(Boolean)

    for (const root of roots) {
      candidates.push(
        path.join(root, 'Google', 'Chrome', 'Application', 'chrome.exe'),
        path.join(root, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
        path.join(root, 'Chromium', 'Application', 'chrome.exe')
      )
    }
  } else if (process.platform === 'darwin') {
    const applications = ['/Applications']

    if (process.env.HOME) {
      applications.push(path.join(process.env.HOME, 'Applications'))
    }

    for (const applicationDir of applications) {
      candidates.push(
        path.join(
          applicationDir,
          'Google Chrome.app',
          'Contents',
          'MacOS',
          'Google Chrome'
        ),
        path.join(
          applicationDir,
          'Microsoft Edge.app',
          'Contents',
          'MacOS',
          'Microsoft Edge'
        ),
        path.join(
          applicationDir,
          'Chromium.app',
          'Contents',
          'MacOS',
          'Chromium'
        )
      )
    }
  } else {
    candidates.push(
      '/usr/bin/google-chrome',
      '/usr/bin/google-chrome-stable',
      '/usr/bin/microsoft-edge',
      '/usr/bin/microsoft-edge-stable',
      '/usr/bin/chromium',
      '/usr/bin/chromium-browser',
      '/opt/google/chrome/chrome',
      '/opt/microsoft/msedge/msedge',
      '/snap/bin/chromium'
    )
  }

  return [...new Set(candidates)]
}

async function isRegularFile(filePath) {
  try {
    const info = await fs.stat(filePath)
    return info.isFile()
  } catch (error) {
    if (error.code === 'ENOENT' || error.code === 'ENOTDIR' || error.code === 'EACCES') {
      return false
    }

    throw error
  }
}

async function resolveBrowserPath(explicitPath, chromium) {
  if (explicitPath) {
    const resolved = path.resolve(explicitPath)

    if (!(await isRegularFile(resolved))) {
      throw unavailable(`The specified Chromium executable does not exist: ${resolved}`)
    }

    return resolved
  }

  for (const candidate of browserCandidates()) {
    const resolved = path.resolve(candidate)

    if (await isRegularFile(resolved)) {
      return resolved
    }
  }

  const bundled = chromium.executablePath()

  if (bundled && (await isRegularFile(bundled))) {
    return bundled
  }

  throw unavailable(
    'No local Chrome, Edge or Playwright Chromium executable was found. ' +
      'Set --browser-path, AMY_CHROME_PATH or CHROME_PATH.'
  )
}

async function launchBrowser(chromium, executablePath) {
  try {
    return await chromium.launch({
      executablePath,
      headless: true,
      timeout: 30000,
      chromiumSandbox: true,
      args: [
        '--disable-background-networking',
        '--disable-component-update',
        '--disable-default-apps',
        '--disable-extensions',
        '--disable-sync',
        '--no-first-run',
        '--no-default-browser-check'
      ]
    })
  } catch (error) {
    const message = String(error.message || error)

    if (
      /executable doesn't exist|failed to launch.*ENOENT|spawn.*ENOENT|no such file or directory|cannot find the file|error while loading shared libraries/i.test(
        message
      )
    ) {
      throw unavailable(`Chromium is unavailable: ${message}`)
    }

    throw new WorkerError(
      'BROWSER_LAUNCH_FAILED',
      `Chromium failed to start: ${message}`
    )
  }
}

function imageDocument(svg) {
  // Keep the SVG inside an image resource. The source is never interpolated
  // into the HTML DOM as executable markup.
  const encoded = Buffer.from(svg, 'utf8').toString('base64')

  return `<!doctype html>
<html>
<head>
  <meta charset="utf-8">
  <meta
    http-equiv="Content-Security-Policy"
    content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; script-src 'none'; connect-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'"
  >
  <style>
    html, body {
      width: 100%;
      height: 100%;
      margin: 0;
      padding: 0;
      overflow: hidden;
      background: transparent;
    }

    #artwork {
      display: block;
      width: 100%;
      height: 100%;
      margin: 0;
      padding: 0;
      border: 0;
      background: transparent;
      object-fit: fill;
    }
  </style>
</head>
<body>
  <img
    id="artwork"
    alt=""
    decoding="sync"
    src="data:image/svg+xml;base64,${encoded}"
  >
</body>
</html>`
}

async function installNetworkIsolation(context, page) {
  const guard = async (route) => {
    const url = route.request().url()

    if (url === 'about:blank' || url.startsWith('data:')) {
      await route.continue()
      return
    }

    await route.abort('blockedbyclient')
  }

  // Context routing covers additional pages created through browser APIs.
  // Page routing independently applies the same policy to the render page.
  await context.route('**/*', guard)
  await page.route('**/*', guard)

  page.on('popup', async (popup) => {
    await popup.close().catch(() => {})
  })

  page.on('dialog', async (dialog) => {
    await dialog.dismiss().catch(() => {})
  })
}

async function rasterizeJob(page, job) {
  await page.setViewportSize({
    width: job.width,
    height: job.height
  })

  await page.setContent(imageDocument(job.svg), {
    waitUntil: 'load',
    timeout: 15000
  })

  const image = page.locator('#artwork')

  await image.waitFor({
    state: 'visible',
    timeout: 10000
  })

  // Playwright evaluates this inspection in its controlled automation
  // environment. Document-authored JavaScript stays disabled.
  const decoded = await image.evaluate((element) => ({
    complete: element.complete,
    naturalWidth: element.naturalWidth,
    naturalHeight: element.naturalHeight
  }))

  if (
    !decoded.complete ||
    decoded.naturalWidth <= 0 ||
    decoded.naturalHeight <= 0
  ) {
    throw new WorkerError(
      'SVG_DECODE_FAILED',
      `${job.id}: Chromium could not decode the static SVG.`
    )
  }

  const png = await page.screenshot({
    type: 'png',
    omitBackground: true,
    fullPage: false,
    scale: 'device',
    animations: 'disabled',
    caret: 'hide',
    timeout: 15000
  })

  if (
    png.length < 24 ||
    !png.subarray(0, PNG_SIGNATURE.length).equals(PNG_SIGNATURE)
  ) {
    throw new WorkerError(
      'INVALID_SCREENSHOT',
      `${job.id}: Chromium returned invalid PNG data.`
    )
  }

  const actualWidth = png.readUInt32BE(16)
  const actualHeight = png.readUInt32BE(20)

  if (actualWidth !== job.pixelWidth || actualHeight !== job.pixelHeight) {
    throw new WorkerError(
      'RASTER_DIMENSION_MISMATCH',
      `${job.id}: expected ${job.pixelWidth}x${job.pixelHeight}, ` +
        `got ${actualWidth}x${actualHeight}.`
    )
  }

  await writeStagedPng(job.outputPath, png)

  return {
    id: job.id,
    status: 'passed',
    pixelWidth: actualWidth,
    pixelHeight: actualHeight,
    bytes: png.length
  }
}

async function renderBatch(batch, browserPath) {
  const chromium = await loadChromium()
  const executablePath = await resolveBrowserPath(browserPath, chromium)

  // Reject invalid outputs before launching the browser.
  for (const job of batch.jobs) {
    await validateStagedOutput(job.outputPath)
  }

  const browser = await launchBrowser(chromium, executablePath)

  let context

  try {
    const first = batch.jobs[0]

    context = await browser.newContext({
      javaScriptEnabled: false,
      deviceScaleFactor: batch.scale,
      viewport: {
        width: first.width,
        height: first.height
      },
      serviceWorkers: 'block',
      acceptDownloads: false,
      bypassCSP: false,
      offline: true,
      reducedMotion: 'reduce',
      locale: 'en-US',
      colorScheme: 'light'
    })

    const page = await context.newPage()

    page.setDefaultTimeout(15000)
    page.setDefaultNavigationTimeout(15000)

    await installNetworkIsolation(context, page)

    const results = []

    // Sequential rendering reuses one page, one browser context and one
    // Chromium process without retaining all PNG buffers in memory.
    for (const job of batch.jobs) {
      const result = await rasterizeJob(page, job)
      results.push(result)
    }

    return {
      status: 'passed',
      browserVersion: browser.version(),
      scale: batch.scale,
      renderedCount: results.length,
      jobs: results
    }
  } finally {
    try {
      if (context) {
        await context.close()
      }
    } finally {
      await browser.close()
    }
  }
}

async function main() {
  const options = parseArguments(process.argv.slice(2))
  const rawBatch = await readBatch(options.batchFile)
  const batch = validateBatch(rawBatch)

  return renderBatch(batch, options.browserPath)
}

try {
  const result = await main()

  emit(result)
  process.exitCode = EXIT_OK
} catch (error) {
  const known = error instanceof WorkerError

  const exitCode = known ? error.exitCode : EXIT_FAILED

  const code = known
    ? error.code
    : 'RASTERIZER_FAILED'

  const message = String(error?.message || error)

  emit({
    status: exitCode === EXIT_INCOMPLETE ? 'not_run' : 'failed',
    error: {
      code,
      message
    }
  })

  process.exitCode = exitCode
}

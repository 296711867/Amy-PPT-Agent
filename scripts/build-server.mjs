import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import esbuild from 'esbuild'

const rootDir = fileURLToPath(new URL('..', import.meta.url))
const distDir = path.join(rootDir, 'dist', 'server')

/** Resolve ?raw text imports (e.g. markdown prompt templates) inside Node ESM builds. */
export const rawTextPlugin = {
  name: 'raw-text-loader',
  setup(build) {
    build.onResolve({ filter: /\?raw$/ }, (args) => {
      const cleanPath = args.path.replace(/\?raw$/, '')
      const resolved = path.resolve(args.resolveDir, cleanPath)
      return {
        path: resolved,
        namespace: 'raw-text'
      }
    })
    build.onLoad({ filter: /.*/, namespace: 'raw-text' }, async (args) => {
      const contents = await fs.promises.readFile(args.path, 'utf8')
      return {
        contents: `export default ${JSON.stringify(contents)};`,
        loader: 'js',
        watchFiles: [args.path]
      }
    })
  }
}

export const createServerBuildOptions = () => ({
  entryPoints: {
    index: path.join(rootDir, 'src', 'main', 'index.ts'),
    mcp: path.join(rootDir, 'src', 'server', 'mcp', 'stdio-entry.ts')
  },
  outdir: distDir,
  entryNames: '[name]',
  chunkNames: 'chunks/[name]-[hash]',
  outExtension: { '.js': '.mjs' },
  bundle: true,
  splitting: true,
  format: 'esm',
  platform: 'node',
  target: 'node22',
  packages: 'external',
  sourcemap: true,
  tsconfig: path.join(rootDir, 'tsconfig.node.json'),
  plugins: [rawTextPlugin],
  alias: {
    '@shared': path.join(rootDir, 'src', 'shared'),
    '@server': path.join(rootDir, 'src', 'server'),
    '@main': path.join(rootDir, 'src', 'main')
  },
  logLevel: 'info'
})

export const createPreviewBridgeBuildOptions = () => ({
  entryPoints: [path.join(rootDir, 'src', 'server', 'preview-bridge.ts')],
  outfile: path.join(distDir, 'preview-bridge.js'),
  bundle: true,
  format: 'iife',
  platform: 'browser',
  target: 'es2022',
  sourcemap: false,
  minify: true,
  tsconfig: path.join(rootDir, 'tsconfig.web.json'),
  alias: {
    '@shared': path.join(rootDir, 'src', 'shared'),
    '@server': path.join(rootDir, 'src', 'server')
  },
  logLevel: 'info'
})

export async function buildAll() {
  await fs.promises.rm(distDir, { recursive: true, force: true }).catch(() => {})
  await fs.promises.mkdir(distDir, { recursive: true })
  await Promise.all([
    esbuild.build(createServerBuildOptions()),
    esbuild.build(createPreviewBridgeBuildOptions())
  ])
}

const isDirectRun =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)

if (isDirectRun) {
  buildAll().catch((error) => {
    console.error('[build-server] failed:', error)
    process.exit(1)
  })
}

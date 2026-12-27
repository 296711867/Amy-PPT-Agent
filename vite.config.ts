import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

const rootDir = fileURLToPath(new URL('.', import.meta.url))
const apiPort = Number(process.env.AMY_PPT_PORT || process.env.PORT || 3210)
const webPort = Number(process.env.AMY_PPT_WEB_PORT || 5178)

export default defineConfig({
  root: path.resolve(rootDir, 'src/renderer'),
  publicDir: false,
  plugins: [react()],
  resolve: {
    alias: {
      '@renderer': path.resolve(rootDir, 'src/renderer/src'),
      '@shared': path.resolve(rootDir, 'src/shared')
    }
  },
  server: {
    host: '127.0.0.1',
    port: webPort,
    strictPort: false,
    proxy: {
      '/api': {
        target: `http://127.0.0.1:${apiPort}`,
        changeOrigin: false,
        ws: true
      },
      '/mcp': {
        target: `http://127.0.0.1:${apiPort}`,
        changeOrigin: false
      }
    }
  },
  preview: {
    host: '127.0.0.1',
    port: webPort
  },
  build: {
    outDir: path.resolve(rootDir, 'dist/web'),
    emptyOutDir: true,
    sourcemap: false,
    target: 'es2022',
    rollupOptions: {
      output: {
        manualChunks(id: string) {
          if (!id.includes('node_modules')) return undefined
          if (
            /[\\/]node_modules[\\/](react|react-dom|react-router|react-router-dom|scheduler)[\\/]/.test(
              id
            )
          ) {
            return 'vendor-react'
          }
          if (/[\\/]node_modules[\\/]@radix-ui[\\/]/.test(id)) {
            return 'vendor-radix'
          }
          if (/[\\/]node_modules[\\/]lucide-react[\\/]/.test(id)) {
            return 'vendor-icons'
          }
          if (/[\\/]node_modules[\\/]katex[\\/]/.test(id)) {
            return 'vendor-katex'
          }
          if (/[\\/]node_modules[\\/](slate|slate-react|slate-history)[\\/]/.test(id)) {
            return 'vendor-slate'
          }
          if (/[\\/]node_modules[\\/]chart\.js[\\/]/.test(id)) {
            return 'vendor-charts'
          }
          if (/[\\/]node_modules[\\/]@dnd-kit[\\/]/.test(id)) {
            return 'vendor-dnd'
          }
          if (
            /[\\/]node_modules[\\/](react-markdown|remark-|rehype-|unified|mdast-|micromark|hast-|vfile|unist-|property-information|comma-separated-tokens|space-separated-tokens)[\\/]/.test(
              id
            )
          ) {
            return 'vendor-markdown'
          }
          if (
            /[\\/]node_modules[\\/](@arcsin1|@uiw|turndown|@joplin|@chenglou)[\\/]/.test(id)
          ) {
            return 'vendor-editor'
          }
          return undefined
        }
      }
    }
  }
})

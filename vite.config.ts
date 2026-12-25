import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { viteSingleFile } from 'vite-plugin-singlefile'

// "preview" makes one self-contained page that runs on sample data with no server.
export default defineConfig(({ mode }) => ({
  plugins: [react(), ...(mode === 'preview' ? [viteSingleFile()] : [])],
  define: { __PREVIEW__: JSON.stringify(mode === 'preview') },
  // The demo lives in a folder on GitHub Pages, so its addresses are relative.
  base: mode === 'preview' ? './' : '/',
  build: mode === 'preview' ? { outDir: 'dist-preview', assetsInlineLimit: 1e8 } : {},
  server: { proxy: { '/api': 'http://localhost:3000' } },
}))

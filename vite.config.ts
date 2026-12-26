import { readFileSync } from 'node:fs'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    {
      name: 'font-notices',
      apply: 'build',
      generateBundle() {
        const faces = ['geist', 'noto-sans-tamil', 'noto-sans-devanagari']
        const source = faces
          .map((face) =>
            readFileSync('node_modules/@fontsource-variable/' + face + '/LICENSE', 'utf8'),
          )
          .join('\n\n')
        this.emitFile({ type: 'asset', fileName: 'font-licenses.txt', source })
      },
    },
  ],
  server: { host: '127.0.0.1', proxy: { '/api': { target: 'http://127.0.0.1:8787' } } },
  build: {
    license: { fileName: 'third-party-licenses.md' },
    assetsInlineLimit: 0,
    target: 'es2022',
    chunkSizeWarningLimit: 620,
  },
})

import fs from 'node:fs'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import downloadsPlugin from './vite-plugin-downloads.js'

const pkg = JSON.parse(fs.readFileSync(new URL('./package.json', import.meta.url), 'utf8'))

export default defineConfig({
  base: './',
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version || '1.0.0'),
  },
  plugins: [react(), tailwindcss(), downloadsPlugin()],
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes('node_modules')) return
          if (id.includes('node_modules/peerjs/')) return 'peerjs'
          if (
            id.includes('node_modules/react/') ||
            id.includes('node_modules/react-dom/') ||
            id.includes('node_modules/scheduler/')
          ) {
            return 'react-vendor'
          }
          if (id.includes('node_modules/lucide-react/')) return 'icons'
        },
      },
    },
  },
  server: {
    watch: {
      // Native build outputs change constantly during Electron/Android/iOS builds;
      // watching them triggers pointless reloads and can crash on locked files.
      ignored: [
        '**/android/**',
        '**/ios/**',
        '**/build/**',
        '**/release/**',
        '**/electron/**',
        '**/dist/**',
      ],
    },
  },
})

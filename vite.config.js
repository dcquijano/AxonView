import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import downloadsPlugin from './vite-plugin-downloads.js'

export default defineConfig({
  base: './',
  plugins: [react(), tailwindcss(), downloadsPlugin()],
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

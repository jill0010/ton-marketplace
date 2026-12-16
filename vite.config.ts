import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { resolve } from 'node:path'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  // A truly separate Mini App entry: no ordinary website auth, wallet or admin providers.
  input: { main: resolve(import.meta.dirname, 'index.html'), miniApp: resolve(import.meta.dirname, 'mini-app.html') },
  build: {
    modulePreload: { polyfill: false },
  },
})

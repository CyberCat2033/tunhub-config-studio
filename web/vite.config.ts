import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  base: './',
  plugins: [react()],
  resolve: { alias: { '@': new URL('./src', import.meta.url).pathname } },
  server: { fs: { allow: ['.', '../fixtures'] } },
  test: { environment: 'jsdom', setupFiles: ['./test/worker.js'] },
})

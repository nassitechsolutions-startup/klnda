import path from 'node:path'
import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, './src'),
    },
  },
  test: {
    environment: 'jsdom',
    globals: true,
    css: true,
    setupFiles: ['./src/test/setup.ts'],
    // Vitest's default include pattern matches anywhere in the project — without this, it also
    // picks up server/test/**, which depends on server/node_modules (a separate npm install:
    // Fastify, pg, zod, …), never installed at the repo root, and fails to resolve them.
    include: ['src/**/*.{test,spec}.{ts,tsx}'],
  },
})

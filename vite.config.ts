import path from 'node:path'
import { loadEnv } from 'vite'
import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { requireApiUrlForProduction } from './build/apiUrl.js'
import { appVersionPlugin, buildId } from './build/appVersion.js'

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  // A production build must know where the API is (build/apiUrl.ts).
  requireApiUrlForProduction(mode, process.env.VITE_API_URL ?? loadEnv(mode, process.cwd(), 'VITE_').VITE_API_URL)
  // Which build this is: written into the code and into /version.json (build/appVersion.ts).
  const build = buildId(process.env)
  return {
    plugins: [react(), tailwindcss(), appVersionPlugin(build)],
    define: { 'import.meta.env.VITE_APP_BUILD': JSON.stringify(mode === 'production' ? build : 'dev') },
    build: {
      // Fonts are never inlined as data: URLs, whatever their size. The site's CSP (public/_headers)
      // allows fonts from 'self' only, and an inlined font is refused: the default 4 KB limit inlined
      // the small subsets of the bundled families, which the browser then blocked, silently falling
      // back to system fonts on every page. Other assets keep Vite's default.
      assetsInlineLimit: (filePath: string) => (/\.(woff2?|ttf|otf)$/.test(filePath) ? false : undefined),
    },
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
      // Vitest's default include pattern matches anywhere in the project â€” without this, it also
      // picks up server/test/**, which depends on server/node_modules (a separate npm install:
      // Fastify, pg, zod, â€¦), never installed at the repo root, and fails to resolve them.
      include: ['src/**/*.{test,spec}.{ts,tsx}', 'build/**/*.test.ts'],
      // Vitest's 5s default is too tight for this suite. The component tests drive real user
      // interaction through userEvent, which types character by character with a delay between
      // keystrokes, inside a jsdom tree that renders the whole page including its Tailwind CSS.
      // A form-filling test is several seconds of genuine work, so on a loaded machine the slower
      // ones time out while behaving correctly â€” a false red that says nothing about the code.
      testTimeout: 30000,
      // Node 25+ ships its own Web Storage. Without --localstorage-file, its global `localStorage`
      // is an empty stub that shadows jsdom's working one, so every component that reads a stored
      // preference crashes on `localStorage.getItem`. Turning Node's off lets jsdom's through.
      execArgv: ['--no-webstorage'],
    },
  }
})

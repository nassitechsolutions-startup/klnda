/**
 * The API address baked into a production build of the site (src/lib/api.ts reads VITE_API_URL).
 *
 * A production build without it used to fall back, silently, to the local development server: the
 * build succeeded, the site deployed, and every page called http://localhost:8787 from the
 * visitor's browser. That happened once, on 2026-12-02. A production build now refuses to run
 * without an HTTPS address instead. Development and tests keep the local default.
 */
export function requireApiUrlForProduction(mode: string, apiUrl: string | undefined): void {
  if (mode !== 'production') return
  if (!apiUrl) {
    throw new Error('VITE_API_URL is required for a production build, e.g. VITE_API_URL=https://api.klnda.cm npm run build')
  }
  let url: URL
  try {
    url = new URL(apiUrl)
  } catch {
    throw new Error(`VITE_API_URL is not a URL: ${apiUrl}`)
  }
  if (url.protocol !== 'https:') throw new Error(`VITE_API_URL must be HTTPS in a production build, got ${url.protocol}`)
}

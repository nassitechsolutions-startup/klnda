// Whether a newer build of the site has been published since this page loaded (build/appVersion.ts).

/** This page's build, or 'dev' on the development server and in tests, where nothing is checked. */
export const CURRENT_BUILD: string = import.meta.env.VITE_APP_BUILD ?? 'dev'

/** At most one check per this interval, whatever triggers it. */
export const VERSION_CHECK_INTERVAL_MS = 60_000

/** The build published right now, or null when it cannot be read (offline, development). */
export async function fetchPublishedBuild(fetchFn: typeof fetch = fetch): Promise<string | null> {
  try {
    // no-store: the answer must be the server's current file, never a copy kept by the browser.
    const response = await fetchFn('/version.json', { cache: 'no-store' })
    if (!response.ok) return null
    const body: unknown = await response.json()
    const build = (body as { build?: unknown } | null)?.build
    return typeof build === 'string' && build.length > 0 ? build : null
  } catch {
    return null
  }
}

/** Unknown is not newer: a failed check never reloads anything. */
export function isOutdated(current: string, published: string | null): boolean {
  return current !== 'dev' && published !== null && published !== current
}

/**
 * Whether a failed load of a screen's code should reload the page: once, not in a loop. After a
 * deployment the old page asks for files that no longer exist; a reload fetches the new ones. If
 * the reload itself fails the same way within the window, the error is left to show.
 */
export function shouldReloadAfterChunkError(lastReloadAt: number | null, now: number, windowMs = 30_000): boolean {
  return lastReloadAt === null || now - lastReloadAt > windowMs
}

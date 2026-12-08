import type { Plugin } from 'vite'

/**
 * The identity of one build of the site, and the file that publishes it.
 *
 * A page left open keeps running the code it loaded. After a deployment it goes on showing the
 * old screens (seen on 2026-12-08: the admin's phone still showed a document viewer fixed hours
 * earlier) and, once it opens a screen whose code is fetched on demand, asks for files the new
 * deployment no longer has. The build writes its identity into the code and into /version.json;
 * the page compares the two from time to time (src/lib/appVersion.ts) and reloads itself at the
 * next change of page.
 */
export function buildId(env: { GITHUB_SHA?: string }, now = Date.now()): string {
  // The commit in CI, so a rebuild of the same commit is the same version; a timestamp elsewhere.
  return env.GITHUB_SHA ? env.GITHUB_SHA.slice(0, 12) : `local-${now.toString(36)}`
}

export function appVersionPlugin(id: string): Plugin {
  return {
    name: 'klnda-app-version',
    apply: 'build',
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify({ build: id }) })
    },
  }
}

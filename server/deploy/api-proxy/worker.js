// klnda api-proxy: a Cloudflare Worker on api.klnda.cm/* that forwards every request to the API on
// Cloud Run (README.md next to this file). Cloud Run cannot map a custom domain in europe-west3,
// and Cloudflare's Host header override is an Enterprise feature; this is the free way to serve
// the API under its own name while it stays in Frankfurt, next to the database.
//
// Configuration (wrangler.toml, and secrets set with `wrangler secret put`, never in a file):
//   UPSTREAM_URL         the service's https://…run.app address
//   ORIGIN_AUTH_SECRET   the API's ORIGIN_AUTH_SECRET
import { toUpstream } from './proxy.ts'

export default {
  async fetch(request, env) {
    const upstream = toUpstream(request, env)
    if (upstream instanceof Response) return upstream
    try {
      return await fetch(upstream)
    } catch (err) {
      // Cloud Run unreachable: logged without the request, answered like any gateway failure.
      console.error(JSON.stringify({ error: err instanceof Error ? err.message : String(err) }))
      return new Response('Bad gateway', { status: 502 })
    }
  },
}

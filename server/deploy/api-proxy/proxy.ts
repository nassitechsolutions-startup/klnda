// The request the api-proxy Worker sends to Cloud Run, built from the one it received. Pure, so the
// rules below are unit-tested (../../test/deploy/apiProxy.test.ts) without a Cloudflare runtime.

/** Headers a caller must never be able to set: the proxy decides them. */
const CALLER_HEADERS_DROPPED = ['x-klnda-origin-auth', 'x-forwarded-for', 'x-real-ip', 'forwarded']

/**
 * Returns the upstream Request, or a Response to send back instead when the proxy cannot forward
 * safely. Every failure is closed: no forwarding without the origin secret, the upstream address,
 * or the client address Cloudflare vouches for.
 */
export interface ProxyEnv {
  UPSTREAM_URL?: string
  ORIGIN_AUTH_SECRET?: string
}

export function toUpstream(request: Request, env: ProxyEnv): Request | Response {
  if (!env.UPSTREAM_URL || !env.ORIGIN_AUTH_SECRET) {
    return new Response('Service unavailable', { status: 503 })
  }
  // Set by Cloudflare's edge from the TCP connection, and overwritten if a caller sends it: the one
  // client address that cannot be forged.
  const clientIp = request.headers.get('cf-connecting-ip')
  if (!clientIp) return new Response('Bad request', { status: 400 })

  const incoming = new URL(request.url)
  const target = new URL(incoming.pathname + incoming.search, env.UPSTREAM_URL)

  const headers = new Headers(request.headers)
  for (const name of CALLER_HEADERS_DROPPED) headers.delete(name)
  // The API counts its trusted proxies from the right of X-Forwarded-For (TRUSTED_PROXY_HOPS).
  // Starting the chain from the verified address, rather than passing on whatever the caller
  // wrote, means no client can place a forged address where the API looks.
  headers.set('x-forwarded-for', clientIp)
  headers.set('x-forwarded-proto', 'https')
  // The origin lock: Cloud Run's own *.run.app address is public, and the API refuses any request
  // without this secret, so going around Cloudflare gets nothing.
  headers.set('x-klnda-origin-auth', env.ORIGIN_AUTH_SECRET)

  const hasBody = request.method !== 'GET' && request.method !== 'HEAD'
  // `duplex` is required by fetch for a streamed body and missing from the DOM typings.
  const init: RequestInit & { duplex?: 'half' } = {
    method: request.method,
    headers,
    body: hasBody ? request.body : undefined,
    // Redirects (Google sign-in, calendar connection) go back to the browser untouched.
    redirect: 'manual',
    ...(hasBody ? { duplex: 'half' } : {}),
  }
  return new Request(target, init)
}

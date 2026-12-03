// The answer the www-redirect Worker gives, kept pure so it is unit-tested
// (../../test/deploy/wwwRedirect.test.ts) without a Cloudflare runtime.

/** The one canonical site address. */
export const CANONICAL_ORIGIN = 'https://klnda.cm'

/**
 * A permanent redirect to the same path and query on the canonical address. Only the path and the
 * query are carried over, never the host or a port the caller chose, so the redirect cannot be
 * steered to another site.
 */
export function redirectToCanonical(requestUrl: string): Response {
  const incoming = new URL(requestUrl)
  // Concatenated onto the origin, never resolved against it: `new URL('//evil.example/x', origin)`
  // is a protocol-relative reference to another host, and a path starting with `//` is exactly what
  // a caller can send. The pathname always starts with `/`, so this stays on klnda.cm.
  const target = new URL(CANONICAL_ORIGIN + incoming.pathname + incoming.search)
  return new Response(null, {
    status: 301,
    headers: { location: target.toString(), 'cache-control': 'public, max-age=86400' },
  })
}

import { timingSafeEqual } from 'node:crypto'

/**
 * How many reverse proxies stand between the client and this process.
 *
 * The client address feeds the global rate limit, the login and reset throttles, and the audit
 * columns. Fastify derives it from X-Forwarded-For, a header anyone can send: `trustProxy: true`
 * believed the whole header, so its left-most entry — written by the caller — became the address.
 * Rotating that value on every request walked straight past every per-address control.
 *
 * Trusting a fixed number of hops instead reads the header from the right: each trusted proxy
 * appends the address it received the connection from, so the entry `hops` places in from the
 * socket is the one the outermost trusted proxy saw. Anything a client prepends sits further left
 * and is never read.
 *
 *   0 — no proxy (local development): the socket address, X-Forwarded-For ignored.
 *   1 — one proxy in front, e.g. Cloud Run alone.
 *   2 — two, e.g. Cloudflare in front of Cloud Run.
 *
 * Production must say which. Too low and every client shares a proxy's address, so the global
 * limit turns into an outage and one attacker's lockout lands on everybody; too high and a client
 * can again choose its own address. Neither is a safe default, so there is none.
 *
 * A count alone cannot tell whether a request really went through every proxy it counts. Behind
 * Cloudflare and Cloud Run, a client calling the *.run.app address directly skips Cloudflare, and
 * the entry read as its address is then one it wrote itself. So more than one hop in production
 * also requires the origin lock below, which turns such a request away before it is counted.
 */
export const MAX_TRUSTED_PROXY_HOPS = 5

export function parseTrustedProxyHops(raw: string | undefined, isProduction: boolean): number {
  if (raw === undefined || raw.trim() === '') {
    if (isProduction) {
      throw new Error(
        'TRUSTED_PROXY_HOPS is required in production — the number of reverse proxies in front of the API (see src/lib/proxyTrust.ts).',
      )
    }
    return 0
  }

  const value = Number(raw)
  if (!Number.isInteger(value) || value < 0 || value > MAX_TRUSTED_PROXY_HOPS) {
    throw new Error(`TRUSTED_PROXY_HOPS must be an integer between 0 and ${MAX_TRUSTED_PROXY_HOPS}, got ${raw}`)
  }
  return value
}

/**
 * The trustProxy setting for Fastify: trust exactly the first `hops` addresses, counting the socket
 * as the first.
 *
 * A function rather than a number because Fastify ignores a bare hop count on purpose (it cannot
 * check the peer); the count is safe here only together with the origin lock, which is what this
 * module enforces. `false` for zero, so forwarded host and protocol headers are not believed either.
 */
export function trustFirstHops(hops: number): false | ((address: string, hop: number) => boolean) {
  if (hops === 0) return false
  return (_address, hop) => hop < hops
}

/**
 * The origin lock: a secret the outermost proxy adds to every request it forwards.
 *
 * Cloudflare injects it with a request header transform rule; a request without it did not come
 * through Cloudflare and is refused. Cloudflare is configured to set the header, overwriting any
 * value a client sent, so a client cannot supply it.
 */
export const ORIGIN_AUTH_HEADER = 'x-klnda-origin-auth'

/** Shortest accepted secret: 32 bytes of entropy, as base64url. */
export const MIN_ORIGIN_AUTH_SECRET_LENGTH = 43

export function parseOriginAuthSecret(raw: string | undefined, hops: number, isProduction: boolean): string | undefined {
  const secret = raw && raw.trim() !== '' ? raw.trim() : undefined

  if (secret !== undefined && secret.length < MIN_ORIGIN_AUTH_SECRET_LENGTH) {
    throw new Error(`ORIGIN_AUTH_SECRET must be at least ${MIN_ORIGIN_AUTH_SECRET_LENGTH} characters (32 random bytes, base64url).`)
  }
  // See the note on the hop count: beyond the first proxy, an unlocked origin lets a client pick
  // its own address by calling the platform URL directly.
  if (isProduction && hops > 1 && secret === undefined) {
    throw new Error(
      'ORIGIN_AUTH_SECRET is required in production when TRUSTED_PROXY_HOPS is above 1 — without it a client can bypass the outer proxy and choose its own address.',
    )
  }
  return secret
}

/** Constant-time comparison, so the refusal does not reveal how much of a guess was right. */
export function hasValidOriginAuth(headerValue: string | string[] | undefined, secret: string): boolean {
  if (typeof headerValue !== 'string') return false
  const received = Buffer.from(headerValue)
  const expected = Buffer.from(secret)
  if (received.length !== expected.length) {
    // Still compare, against itself, so a wrong length costs the same as a wrong value.
    timingSafeEqual(expected, expected)
    return false
  }
  return timingSafeEqual(received, expected)
}

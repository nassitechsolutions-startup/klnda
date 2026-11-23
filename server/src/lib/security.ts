/**
 * Security headers and rate limiting for the API (CONTRIBUTING.md's ASVS L3 baseline, chapters V3 and
 * V13).
 *
 * The configuration lives here as data rather than inline in app.ts so each choice can carry its
 * reason and be read on its own.
 */

/**
 * Content-Security-Policy for the API.
 *
 * This is a JSON API: it serves no HTML, no scripts and no styles, so the honest policy is to
 * forbid everything. `default-src 'none'` means a response that somehow rendered as a document —
 * a reflected error page, a misconfigured proxy, a content-type confusion — can load nothing at
 * all.
 *
 * The frontend is served separately and needs its own, looser policy at its own origin. This one
 * deliberately does not try to cover it: a policy that had to suit both would be as permissive as
 * the looser of the two.
 */
export const API_CSP_DIRECTIVES = {
  'default-src': ["'none'"],
  'frame-ancestors': ["'none'"],
  'base-uri': ["'none'"],
  'form-action': ["'none'"],
} as const

/**
 * HSTS: a year, including subdomains.
 *
 * Deliberately without `preload`. Preloading is effectively irreversible — removal takes months
 * to propagate — and committing every future subdomain of the domain to HTTPS before the domain
 * even exists is a decision to take knowingly, not a default to inherit.
 */
export const HSTS_MAX_AGE_SECONDS = 31_536_000

/**
 * Global rate limit.
 *
 * A ceiling, not a security control in itself: the real protections are per-action and already in
 * place where they matter (the OTP resend lock and hourly cap of §6.3.1, the contact form's
 * per-IP ceiling). This exists so a single client cannot exhaust the connection pool and take the
 * API down for everyone, which is the failure the per-action limits do not cover.
 *
 * Generous on purpose. A professional working through a morning of appointments makes a lot of
 * requests, and a limit that interrupted them would be a worse bug than the one it prevents.
 */
export const GLOBAL_RATE_LIMIT = {
  max: 300,
  timeWindow: '1 minute',
} as const

/**
 * Paths the global limit does not apply to: the payment and messaging callbacks, by exact path.
 *
 * They come from a provider's infrastructure, not a user: a burst of payment callbacks after an
 * outage is exactly when they must all arrive, and rate-limiting them would silently drop money
 * notifications. They carry a signature instead, the right control for a caller that
 * authenticates itself.
 *
 * Deliberately NOT every /api/webhooks/ path. The Google Calendar push (§8.5) costs a database
 * lookup per request and loses nothing when limited (the 15-minute pass re-reads the calendar
 * anyway), so it stays under the limit like any other public route. A prefix rule exempted it
 * without anyone deciding to, and would exempt the next webhook too.
 */
const RATE_LIMIT_EXEMPT_PATHS = new Set(['/api/webhooks/mobile-money', '/api/webhooks/whatsapp'])

export function isRateLimitExempt(url: string): boolean {
  return RATE_LIMIT_EXEMPT_PATHS.has(url.split('?')[0] ?? url)
}

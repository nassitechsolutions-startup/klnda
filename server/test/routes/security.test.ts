import { describe, expect, it } from 'vitest'
import { MIN_ORIGIN_AUTH_SECRET_LENGTH, ORIGIN_AUTH_HEADER } from '../../src/lib/proxyTrust.js'
import { GLOBAL_RATE_LIMIT, isRateLimitExempt } from '../../src/lib/security.js'
import { buildTestApp } from '../helpers/testApp.js'

describe('security headers (ASVS L3 V3)', () => {
  it('sets them on a successful response', async () => {
    const { app } = buildTestApp()

    const response = await app.inject({ method: 'GET', url: '/health' })

    expect(response.statusCode).toBe(200)
    expect(response.headers['content-security-policy']).toContain("default-src 'none'")
    expect(response.headers['strict-transport-security']).toContain('max-age=31536000')
    expect(response.headers['strict-transport-security']).toContain('includeSubDomains')
    expect(response.headers['x-content-type-options']).toBe('nosniff')
    expect(response.headers['referrer-policy']).toBe('no-referrer')
  })

  // Registered before anything that can answer, so a response the application never intended
  // still carries them. A reflected error page is exactly the response most worth constraining.
  it('sets them on a 404 too', async () => {
    const { app } = buildTestApp()

    const response = await app.inject({ method: 'GET', url: '/api/does-not-exist' })

    expect(response.statusCode).toBe(404)
    expect(response.headers['content-security-policy']).toContain("default-src 'none'")
  })

  // This is a JSON API: it serves no HTML, no scripts and no styles, so the honest policy is to
  // forbid everything. A response that somehow rendered as a document can then load nothing.
  it.each(['frame-ancestors', 'base-uri', 'form-action'])('forbids %s outright', async (directive) => {
    const { app } = buildTestApp()

    const response = await app.inject({ method: 'GET', url: '/health' })

    expect(response.headers['content-security-policy']).toContain(`${directive} 'none'`)
  })

  // Preloading is effectively irreversible, and committing every future subdomain to HTTPS
  // before the domain exists is a decision to take knowingly.
  it('does not ask to be preloaded', async () => {
    const { app } = buildTestApp()

    const response = await app.inject({ method: 'GET', url: '/health' })

    expect(response.headers['strict-transport-security']).not.toContain('preload')
  })

  // Helmet's defaults are written for a site that serves documents, and would add script-src
  // 'self', style-src 'unsafe-inline' and img-src on top of the policy above — re-allowing the
  // very things default-src 'none' is there to forbid. useDefaults: false is what keeps the
  // header saying only what lib/security.ts says.
  it.each(['script-src', 'style-src', 'img-src', 'font-src', 'unsafe-inline'])(
    'does not carry a permissive %s from the defaults',
    async (token) => {
      const { app } = buildTestApp()

      const response = await app.inject({ method: 'GET', url: '/health' })

      expect(response.headers['content-security-policy']).not.toContain(token)
    },
  )

  // Agrees with frame-ancestors 'none' above. Helmet's default is SAMEORIGIN, which would tell
  // two generations of browser two different things about framing.
  it('denies framing to older browsers too', async () => {
    const { app } = buildTestApp()

    const response = await app.inject({ method: 'GET', url: '/health' })

    expect(response.headers['x-frame-options']).toBe('DENY')
  })

  it('does not advertise the framework', async () => {
    const { app } = buildTestApp()

    const response = await app.inject({ method: 'GET', url: '/health' })

    expect(response.headers['x-powered-by']).toBeUndefined()
  })
})

describe('global rate limit (ASVS L3 V13)', () => {
  it('answers 429 once the ceiling is passed, and says when to retry', async () => {
    const { app } = buildTestApp()
    const headers = { 'x-forwarded-for': '198.51.100.7' }

    for (let i = 0; i < GLOBAL_RATE_LIMIT.max; i++) {
      const allowed = await app.inject({ method: 'GET', url: '/health', headers })
      expect(allowed.statusCode).toBe(200)
    }

    const refused = await app.inject({ method: 'GET', url: '/health', headers })

    expect(refused.statusCode).toBe(429)
    expect(refused.headers['retry-after']).toBeDefined()
  })

  // Keyed on the address, so one noisy client cannot lock everyone else out — which would turn a
  // protection into the outage it exists to prevent.
  it('counts per address', async () => {
    const { app } = buildTestApp()
    const noisy = { 'x-forwarded-for': '198.51.100.8' }

    for (let i = 0; i < GLOBAL_RATE_LIMIT.max + 1; i++) {
      await app.inject({ method: 'GET', url: '/health', headers: noisy })
    }

    const other = await app.inject({ method: 'GET', url: '/health', headers: { 'x-forwarded-for': '198.51.100.9' } })
    expect(other.statusCode).toBe(200)
  })
})

// The defect: trustProxy was `true`, which reads the left-most X-Forwarded-For entry — the one the
// client writes. A fresh value per request gave every request its own bucket, so neither the
// global limit nor the login and reset throttles ever counted past one.
describe('the client address cannot be chosen by the client (ASVS L3 V13)', () => {
  function spoofed(realAddress: string, attempt: number) {
    return { 'x-forwarded-for': `203.0.113.${attempt % 250}, ${realAddress}` }
  }

  it('ignores what a client prepends to X-Forwarded-For behind one proxy', async () => {
    const { app } = buildTestApp({ trustedProxyHops: 1 })
    const realAddress = '198.51.100.30'

    for (let attempt = 0; attempt < GLOBAL_RATE_LIMIT.max; attempt++) {
      const allowed = await app.inject({ method: 'GET', url: '/health', headers: spoofed(realAddress, attempt) })
      expect(allowed.statusCode).toBe(200)
    }

    const refused = await app.inject({ method: 'GET', url: '/health', headers: spoofed(realAddress, 9999) })
    expect(refused.statusCode).toBe(429)
  })

  it('ignores X-Forwarded-For entirely when no proxy is trusted', async () => {
    const { app } = buildTestApp({ trustedProxyHops: 0 })

    for (let attempt = 0; attempt < GLOBAL_RATE_LIMIT.max; attempt++) {
      await app.inject({ method: 'GET', url: '/health', headers: { 'x-forwarded-for': `203.0.113.${attempt % 250}` } })
    }

    const refused = await app.inject({ method: 'GET', url: '/health', headers: { 'x-forwarded-for': '192.0.2.1' } })
    expect(refused.statusCode).toBe(429)
  })
})

// Behind Cloudflare and Cloud Run, the *.run.app address skips Cloudflare. The lock is what keeps a
// two-hop count honest: a request that skipped the outer proxy never reaches a route.
describe('the origin lock (ASVS L3 V13)', () => {
  const secret = 'x'.repeat(MIN_ORIGIN_AUTH_SECRET_LENGTH)

  it('refuses a request without the secret, before any route runs', async () => {
    const { app } = buildTestApp({ trustedProxyHops: 2, originAuthSecret: secret })

    const response = await app.inject({ method: 'GET', url: '/api/settings/public' })

    expect(response.statusCode).toBe(403)
    expect(response.json()).toEqual({ error: { code: 'FORBIDDEN' } })
    expect(response.headers['content-security-policy']).toContain("default-src 'none'")
  })

  it('refuses a wrong secret, including one of the right length', async () => {
    const { app } = buildTestApp({ trustedProxyHops: 2, originAuthSecret: secret })

    for (const guess of ['wrong', 'y'.repeat(MIN_ORIGIN_AUTH_SECRET_LENGTH)]) {
      const response = await app.inject({ method: 'GET', url: '/api/settings/public', headers: { [ORIGIN_AUTH_HEADER]: guess } })
      expect(response.statusCode).toBe(403)
    }
  })

  it('lets a request through with the secret the proxy adds', async () => {
    const { app } = buildTestApp({ trustedProxyHops: 2, originAuthSecret: secret })

    const response = await app.inject({ method: 'GET', url: '/api/settings/public', headers: { [ORIGIN_AUTH_HEADER]: secret } })

    expect(response.statusCode).toBe(200)
  })

  // The platform's probes reach the instance directly, never through Cloudflare. Locking them out
  // would keep a healthy revision from ever being marked ready.
  it('answers the liveness check without the secret', async () => {
    const { app } = buildTestApp({ trustedProxyHops: 2, originAuthSecret: secret })

    const response = await app.inject({ method: 'GET', url: '/health' })

    expect(response.statusCode).toBe(200)
  })

  // Refused before the per-route limit, so a stranger probing the platform URL cannot spend the
  // budget of the address it pretends to have.
  it('does not count refused requests against the rate limit', async () => {
    const { app } = buildTestApp({ trustedProxyHops: 2, originAuthSecret: secret })
    const headers = { 'x-forwarded-for': '198.51.100.40, 192.0.2.10' }

    for (let attempt = 0; attempt < GLOBAL_RATE_LIMIT.max + 1; attempt++) {
      await app.inject({ method: 'GET', url: '/api/settings/public', headers })
    }

    const legitimate = await app.inject({ method: 'GET', url: '/api/settings/public', headers: { ...headers, [ORIGIN_AUTH_HEADER]: secret } })
    expect(legitimate.statusCode).toBe(200)
  })
})

// The bug this guards against: @fastify/rate-limit attaches its hook through an onRoute listener,
// so a route registered before the plugin finished loading carries no limit while everything else
// looks correctly configured. Asserting on a real API route, not only /health, is what catches it.
describe('the limit reaches the API routes', () => {
  // The effect, not the list: the limiter counts the calendar webhook and leaves the payment one.
  it('counts the Google Calendar webhook, not the payment webhook', async () => {
    const { app } = buildTestApp()

    const calendar = await app.inject({ method: 'POST', url: '/api/webhooks/google-calendar' })
    const payment = await app.inject({ method: 'POST', url: '/api/webhooks/mobile-money', payload: {} })

    expect(calendar.headers['x-ratelimit-limit']).toBe(String(GLOBAL_RATE_LIMIT.max))
    expect(payment.headers['x-ratelimit-limit']).toBeUndefined()
  })

  it('counts requests to a route behind a prefix', async () => {
    const { app } = buildTestApp()

    const response = await app.inject({ method: 'GET', url: '/api/settings/public' })

    expect(response.headers['x-ratelimit-limit']).toBe(String(GLOBAL_RATE_LIMIT.max))
  })
})

describe('isRateLimitExempt', () => {
  // Webhooks come from a provider's infrastructure, not a user. A burst of payment callbacks
  // after an outage is exactly when they must all arrive, and limiting them would silently drop
  // money notifications. They authenticate with a signature instead.
  it.each(['/api/webhooks/mobile-money', '/api/webhooks/whatsapp', '/api/webhooks/mobile-money?ref=1'])(
    'exempts %s',
    (url) => {
      expect(isRateLimitExempt(url)).toBe(true)
    },
  )

  // The Google Calendar push costs a lookup per request and loses nothing when limited; and a
  // webhook added later is not exempt until someone decides it should be.
  it.each(['/api/search', '/api/auth/login', '/api/contact-messages', '/health', '/api/webhook-not-really', '/api/webhooks/google-calendar', '/api/webhooks/anything-new'])(
    'does not exempt %s',
    (url) => {
      expect(isRateLimitExempt(url)).toBe(false)
    },
  )
})

import { describe, expect, it } from 'vitest'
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

// The bug this guards against: @fastify/rate-limit attaches its hook through an onRoute listener,
// so a route registered before the plugin finished loading carries no limit while everything else
// looks correctly configured. Asserting on a real API route, not only /health, is what catches it.
describe('the limit reaches the API routes', () => {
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
  it.each(['/api/webhooks/mobile-money', '/api/webhooks/whatsapp', '/api/webhooks/google-calendar'])(
    'exempts %s',
    (url) => {
      expect(isRateLimitExempt(url)).toBe(true)
    },
  )

  it.each(['/api/search', '/api/auth/login', '/api/contact-messages', '/health', '/api/webhook-not-really'])(
    'does not exempt %s',
    (url) => {
      expect(isRateLimitExempt(url)).toBe(false)
    },
  )
})

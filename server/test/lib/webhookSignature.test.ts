import { createHmac } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { verifyWebhookSignature } from '../../src/lib/webhookSignature.js'

const SECRET = 'a-webhook-secret'

function sign(body: string, secret = SECRET): string {
  return createHmac('sha256', secret).update(body, 'utf8').digest('hex')
}

describe('verifyWebhookSignature', () => {
  const body = JSON.stringify({ event: 'email.failed', externalId: 'abc' })

  it('accepts a correct digest', () => {
    expect(verifyWebhookSignature(body, sign(body), SECRET)).toBe(true)
  })

  // Providers differ on the prefix and it carries no secret, so both forms are accepted. Zindua
  // documents the `sha256=` form explicitly.
  it('accepts the sha256= prefix and ignores case', () => {
    expect(verifyWebhookSignature(body, `sha256=${sign(body)}`, SECRET)).toBe(true)
    expect(verifyWebhookSignature(body, sign(body).toUpperCase(), SECRET)).toBe(true)
  })

  it('rejects a digest computed with another secret', () => {
    expect(verifyWebhookSignature(body, sign(body, 'not-the-secret'), SECRET)).toBe(false)
  })

  // The signature covers the exact bytes. This is why the route keeps the raw body instead of
  // re-serialising the parsed object: the same JSON with different key order is a different string.
  it('rejects a body that changed by a single character', () => {
    expect(verifyWebhookSignature(`${body} `, sign(body), SECRET)).toBe(false)
  })

  it('rejects the same fields re-serialised in another order', () => {
    const reordered = JSON.stringify({ externalId: 'abc', event: 'email.failed' })
    expect(verifyWebhookSignature(reordered, sign(body), SECRET)).toBe(false)
  })

  // Fails closed: an unsigned request can never pass, whatever else is true of it.
  it('rejects a missing or empty header', () => {
    expect(verifyWebhookSignature(body, undefined, SECRET)).toBe(false)
    expect(verifyWebhookSignature(body, '', SECRET)).toBe(false)
  })

  // An unconfigured secret must not mean an open endpoint (ASVS L3 V13 — no insecure default).
  it('rejects everything when no secret is configured', () => {
    expect(verifyWebhookSignature(body, sign(body), '')).toBe(false)
  })

  // timingSafeEqual throws on a length mismatch, and a non-hex digest would throw in Buffer.from.
  // Both have to be refused rather than crash the route, which would be a 500 a provider retries.
  it('refuses a malformed digest instead of throwing', () => {
    expect(verifyWebhookSignature(body, 'abc123', SECRET)).toBe(false)
    expect(verifyWebhookSignature(body, 'zzzz', SECRET)).toBe(false)
    expect(verifyWebhookSignature(body, `${sign(body)}00`, SECRET)).toBe(false)
  })
})

import { describe, expect, it } from 'vitest'
import { assertKeyMatchesMode, parsePaymentsMode } from '../../src/lib/paymentsMode.js'

describe('parsePaymentsMode', () => {
  it('defaults to live and accepts test', () => {
    expect(parsePaymentsMode(undefined)).toBe('live')
    expect(parsePaymentsMode('')).toBe('live')
    expect(parsePaymentsMode(' live ')).toBe('live')
    expect(parsePaymentsMode('test')).toBe('test')
  })

  it('refuses anything else rather than guessing', () => {
    expect(() => parsePaymentsMode('sandbox')).toThrow(/PAYMENTS_MODE/)
  })
})

describe('assertKeyMatchesMode, in production', () => {
  // Real money moving while the site says "test".
  it('refuses a live key in test mode', () => {
    expect(() => assertKeyMatchesMode('sk_live_abc', 'test', true)).toThrow(/real money/)
  })

  // Sandbox payments settled as real ones.
  it('refuses a test key in live mode', () => {
    expect(() => assertKeyMatchesMode('sk_test_abc', 'live', true)).toThrow(/sandbox/)
  })

  it('refuses a key of no recognised kind, and the old provider keys', () => {
    for (const key of ['abc', 'kpay_test_abc', 'kpay_live_abc']) {
      expect(() => assertKeyMatchesMode(key, 'test', true)).toThrow()
      expect(() => assertKeyMatchesMode(key, 'live', true)).toThrow()
    }
  })

  it('accepts a matching key', () => {
    expect(() => assertKeyMatchesMode('sk_test_abc', 'test', true)).not.toThrow()
    expect(() => assertKeyMatchesMode('sk_live_abc', 'live', true)).not.toThrow()
  })

  it('accepts either kind outside production, so the sandbox stays usable', () => {
    expect(() => assertKeyMatchesMode('sk_test_abc', 'live', false)).not.toThrow()
  })
})

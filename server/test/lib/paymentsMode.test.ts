import { describe, expect, it } from 'vitest'
import { acceptsPaymentEvent, assertKeyMatchesMode, parsePaymentsMode } from '../../src/lib/paymentsMode.js'

describe('parsePaymentsMode', () => {
  it('is live unless set to test, and refuses anything else', () => {
    expect(parsePaymentsMode(undefined)).toBe('live')
    expect(parsePaymentsMode('live')).toBe('live')
    expect(parsePaymentsMode('test')).toBe('test')
    expect(() => parsePaymentsMode('sandbox')).toThrow(/PAYMENTS_MODE/)
  })
})

describe('assertKeyMatchesMode, in production', () => {
  // The control being defeated: a live key behind a "test" banner would take real money.
  it('refuses a live key in test mode', () => {
    expect(() => assertKeyMatchesMode('kpay_live_abc', 'test', true)).toThrow(/real money/)
  })

  // The reconciliation never sees isTest: a test key in live mode would settle sandbox payments.
  it('refuses a test key in live mode', () => {
    expect(() => assertKeyMatchesMode('kpay_test_abc', 'live', true)).toThrow(/sandbox/)
  })

  it('refuses a key of unknown kind in either mode', () => {
    expect(() => assertKeyMatchesMode('abc', 'test', true)).toThrow()
    expect(() => assertKeyMatchesMode('abc', 'live', true)).toThrow()
  })

  it('accepts a matching key', () => {
    expect(() => assertKeyMatchesMode('kpay_test_abc', 'test', true)).not.toThrow()
    expect(() => assertKeyMatchesMode('kpay_live_abc', 'live', true)).not.toThrow()
  })

  it('accepts either key outside production', () => {
    expect(() => assertKeyMatchesMode('kpay_test_abc', 'live', false)).not.toThrow()
  })
})

describe('acceptsPaymentEvent, in production', () => {
  it('live mode settles live events only', () => {
    expect(acceptsPaymentEvent(false, 'live', true)).toBe(true)
    expect(acceptsPaymentEvent(true, 'live', true)).toBe(false)
  })

  it('test mode settles test events only, and counts an unmarked event as live', () => {
    expect(acceptsPaymentEvent(true, 'test', true)).toBe(true)
    expect(acceptsPaymentEvent(false, 'test', true)).toBe(false)
    expect(acceptsPaymentEvent(null, 'test', true)).toBe(false)
  })

  it('accepts both outside production', () => {
    expect(acceptsPaymentEvent(true, 'live', false)).toBe(true)
  })
})

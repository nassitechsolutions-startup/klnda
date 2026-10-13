import { describe, expect, it } from 'vitest'
import { resolveMessagingDelivery } from '../../src/lib/messagingDelivery.js'

describe('resolveMessagingDelivery', () => {
  // The whole point of the default: with real keys configured, a dev run must not text a real
  // phone or spend the metered WhatsApp allowance just because it can.
  it('stays on the console outside production even when nothing is set', () => {
    expect(resolveMessagingDelivery(undefined, false)).toBe('console')
    expect(resolveMessagingDelivery('', false)).toBe('console')
  })

  it('sends for real outside production only on an explicit opt-in', () => {
    expect(resolveMessagingDelivery('live', false)).toBe('live')
  })

  // Production has no console option at all: an OTP that only reaches the server log is not a
  // second factor, and a reset link nobody receives locks every user out.
  it.each([undefined, '', 'console', 'live', 'anything'])('always sends for real in production, whatever %s says', (raw) => {
    expect(resolveMessagingDelivery(raw, true)).toBe('live')
  })

  // A typo must fail loudly rather than silently pick a mode. Silently choosing 'console' would
  // make a staging environment look healthy while delivering nothing.
  it.each(['LIVE', 'true', 'yes', 'on'])('refuses %s rather than guessing', (raw) => {
    expect(() => resolveMessagingDelivery(raw, false)).toThrow(/MESSAGING_DELIVERY/)
  })
})

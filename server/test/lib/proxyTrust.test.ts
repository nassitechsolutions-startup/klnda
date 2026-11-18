import { describe, expect, it } from 'vitest'
import {
  hasValidOriginAuth,
  MAX_TRUSTED_PROXY_HOPS,
  MIN_ORIGIN_AUTH_SECRET_LENGTH,
  parseOriginAuthSecret,
  parseTrustedProxyHops,
  trustFirstHops,
} from '../../src/lib/proxyTrust.js'

describe('parseTrustedProxyHops', () => {
  it('trusts no proxy by default outside production', () => {
    expect(parseTrustedProxyHops(undefined, false)).toBe(0)
    expect(parseTrustedProxyHops('  ', false)).toBe(0)
  })

  // Both wrong guesses are harmful — every client sharing one address, or a client choosing its
  // own — so production has to state the topology rather than inherit a default.
  it('refuses to start in production without an explicit value', () => {
    expect(() => parseTrustedProxyHops(undefined, true)).toThrow(/TRUSTED_PROXY_HOPS is required in production/)
    expect(() => parseTrustedProxyHops('', true)).toThrow(/TRUSTED_PROXY_HOPS is required in production/)
  })

  it('accepts an explicit hop count, including zero in production', () => {
    expect(parseTrustedProxyHops('0', true)).toBe(0)
    expect(parseTrustedProxyHops('2', true)).toBe(2)
    expect(parseTrustedProxyHops(String(MAX_TRUSTED_PROXY_HOPS), false)).toBe(MAX_TRUSTED_PROXY_HOPS)
  })

  // "true" is what the old configuration meant, and it is exactly the setting being removed.
  it('rejects anything that is not a small whole number', () => {
    for (const raw of ['true', '-1', '1.5', 'two', String(MAX_TRUSTED_PROXY_HOPS + 1)]) {
      expect(() => parseTrustedProxyHops(raw, false)).toThrow(/TRUSTED_PROXY_HOPS must be an integer/)
    }
  })
})

describe('trustFirstHops', () => {
  it('trusts nothing, forwarded host and protocol included, with no proxy', () => {
    expect(trustFirstHops(0)).toBe(false)
  })

  it('trusts exactly the first hops, the socket counting as the first', () => {
    const trust = trustFirstHops(2)
    if (trust === false) throw new Error('expected a trust function')
    expect(trust('10.0.0.1', 0)).toBe(true)
    expect(trust('10.0.0.2', 1)).toBe(true)
    expect(trust('203.0.113.9', 2)).toBe(false)
  })
})

describe('parseOriginAuthSecret', () => {
  const secret = 'a'.repeat(MIN_ORIGIN_AUTH_SECRET_LENGTH)

  it('is optional when at most one proxy is trusted', () => {
    expect(parseOriginAuthSecret(undefined, 1, true)).toBeUndefined()
    expect(parseOriginAuthSecret(undefined, 2, false)).toBeUndefined()
  })

  // Beyond the first proxy, an unlocked origin lets a client skip the outer one and choose its own
  // address — the defect the hop count exists to close.
  it('is required in production when more than one proxy is trusted', () => {
    expect(() => parseOriginAuthSecret(undefined, 2, true)).toThrow(/ORIGIN_AUTH_SECRET is required in production/)
    expect(parseOriginAuthSecret(secret, 2, true)).toBe(secret)
  })

  it('refuses a secret too short to resist guessing', () => {
    expect(() => parseOriginAuthSecret('short', 2, false)).toThrow(/at least/)
  })
})

describe('hasValidOriginAuth', () => {
  const secret = 'b'.repeat(MIN_ORIGIN_AUTH_SECRET_LENGTH)

  it('accepts only the exact secret', () => {
    expect(hasValidOriginAuth(secret, secret)).toBe(true)
    expect(hasValidOriginAuth(`${secret}x`, secret)).toBe(false)
    expect(hasValidOriginAuth('c'.repeat(MIN_ORIGIN_AUTH_SECRET_LENGTH), secret)).toBe(false)
  })

  it('refuses a missing or repeated header', () => {
    expect(hasValidOriginAuth(undefined, secret)).toBe(false)
    expect(hasValidOriginAuth([secret, secret], secret)).toBe(false)
  })
})

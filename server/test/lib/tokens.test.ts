import { describe, expect, it } from 'vitest'
import { generateToken, sameDigest, sha256Hex } from '../../src/lib/tokens.js'

describe('generateToken', () => {
  it('produces distinct, reasonably long random values', () => {
    const a = generateToken()
    const b = generateToken()
    expect(a).not.toBe(b)
    expect(a.length).toBeGreaterThan(32)
  })
})

describe('sha256Hex', () => {
  it('is deterministic and produces a 64-char hex digest', () => {
    const hash = sha256Hex('hello')
    expect(hash).toBe(sha256Hex('hello'))
    expect(hash).toMatch(/^[0-9a-f]{64}$/)
  })

  it('produces different digests for different inputs', () => {
    expect(sha256Hex('a')).not.toBe(sha256Hex('b'))
  })
})

describe('sameDigest', () => {
  it('matches equal digests only', () => {
    expect(sameDigest(sha256Hex('123456'), sha256Hex('123456'))).toBe(true)
    expect(sameDigest(sha256Hex('123456'), sha256Hex('123457'))).toBe(false)
  })

  it('refuses digests of different length, and empty ones', () => {
    expect(sameDigest(sha256Hex('a'), 'abcd')).toBe(false)
    expect(sameDigest('', '')).toBe(false)
  })
})

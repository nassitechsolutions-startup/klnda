import { describe, expect, it } from 'vitest'
import { generateToken, sha256Hex } from '../../src/lib/tokens.js'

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

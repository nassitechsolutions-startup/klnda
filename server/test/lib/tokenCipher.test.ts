import { randomBytes } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { AesGcmTokenCipher, parseTokenKeys, TokenCipherError } from '../../src/lib/tokenCipher.js'

const k1 = randomBytes(32).toString('base64')
const k2 = randomBytes(32).toString('base64')

describe('parseTokenKeys', () => {
  it('reads an ordered keyring', () => {
    expect([...parseTokenKeys(`new:${k2},old:${k1}`).keys()]).toEqual(['new', 'old'])
  })

  it.each([
    ['', /empty/],
    [`k:${randomBytes(16).toString('base64')}`, /32 bytes/],
    [`:${k1}`, /id:base64key/],
    [`k:${k1},k:${k2}`, /twice/],
  ])('refuses %j', (raw, message) => {
    expect(() => parseTokenKeys(raw)).toThrow(message)
  })
})

describe('AesGcmTokenCipher', () => {
  const cipher = new AesGcmTokenCipher(parseTokenKeys(`k1:${k1}`))

  it('round-trips, and never produces the same ciphertext twice', () => {
    const a = cipher.encrypt('refresh-token', 'calendar_integrations:row-1:refresh')
    const b = cipher.encrypt('refresh-token', 'calendar_integrations:row-1:refresh')
    expect(a).not.toBe(b)
    expect(a).not.toContain('refresh-token')
    expect(cipher.decrypt(a, 'calendar_integrations:row-1:refresh')).toBe('refresh-token')
  })

  // The controls, defeated.
  it('refuses a value moved to another row or another field', () => {
    const sealed = cipher.encrypt('refresh-token', 'calendar_integrations:row-1:refresh')
    expect(() => cipher.decrypt(sealed, 'calendar_integrations:row-2:refresh')).toThrow(TokenCipherError)
    expect(() => cipher.decrypt(sealed, 'calendar_integrations:row-1:access')).toThrow(TokenCipherError)
  })

  it('refuses a tampered value', () => {
    const sealed = cipher.encrypt('refresh-token', 'ctx').split(':')
    const body = Buffer.from(sealed[4] as string, 'base64url')
    body[0] = (body[0] as number) ^ 1
    sealed[4] = body.toString('base64url')
    expect(() => cipher.decrypt(sealed.join(':'), 'ctx')).toThrow(TokenCipherError)
  })

  it('refuses a value sealed with a key it does not hold', () => {
    const other = new AesGcmTokenCipher(parseTokenKeys(`k9:${k2}`))
    expect(() => cipher.decrypt(other.encrypt('x', 'ctx'), 'ctx')).toThrow(/unknown key/)
  })

  // Rotation: a new first key encrypts, the old one still decrypts until it is removed.
  it('decrypts with an older key after rotation and reports the value as stale', () => {
    const before = cipher.encrypt('refresh-token', 'ctx')
    const rotated = new AesGcmTokenCipher(parseTokenKeys(`k2:${k2},k1:${k1}`))
    expect(rotated.decrypt(before, 'ctx')).toBe('refresh-token')
    expect(rotated.isStale(before)).toBe(true)
    expect(rotated.isStale(rotated.encrypt('x', 'ctx'))).toBe(false)
  })
})

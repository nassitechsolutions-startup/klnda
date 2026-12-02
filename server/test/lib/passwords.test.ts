import { describe, expect, it } from 'vitest'
import { hashPassword, temporaryPasswordUsable, verifyPassword } from '../../src/lib/passwords.js'

describe('hashPassword / verifyPassword', () => {
  it('round-trips a correct password', async () => {
    const hash = await hashPassword('correct-horse-battery')
    expect(await verifyPassword('correct-horse-battery', hash)).toBe(true)
  })

  it('rejects a wrong password', async () => {
    const hash = await hashPassword('correct-horse-battery')
    expect(await verifyPassword('wrong-password', hash)).toBe(false)
  })

  it('never stores the password in plain text', async () => {
    const hash = await hashPassword('correct-horse-battery')
    expect(hash).not.toContain('correct-horse-battery')
  })
})

describe('temporaryPasswordUsable', () => {
  const now = new Date('2026-12-02T12:00:00Z')

  it('accepts a temporary password before its expiry', () => {
    expect(temporaryPasswordUsable('hash', '2026-12-02T12:00:01Z', now)).toBe(true)
  })

  // Failing closed: no expiry is not "never expires".
  it('refuses one that has expired, one with no expiry, and the absence of one', () => {
    expect(temporaryPasswordUsable('hash', '2026-12-02T12:00:00Z', now)).toBe(false)
    expect(temporaryPasswordUsable('hash', null, now)).toBe(false)
    expect(temporaryPasswordUsable(null, '2026-12-03T00:00:00Z', now)).toBe(false)
  })
})

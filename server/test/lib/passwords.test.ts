import { describe, expect, it } from 'vitest'
import { hashPassword, verifyPassword } from '../../src/lib/passwords.js'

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

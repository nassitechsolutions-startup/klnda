import { describe, expect, it, vi } from 'vitest'
import { unique } from '../helpers/fixtures.js'
import { buildTestApp } from '../helpers/testApp.js'
import { testDb } from '../helpers/testDb.js'

// CONTRIBUTING: "Equal answers are not enough; equal timing matters too." What makes a failed
// login slow is the bcrypt comparison, so the control is measured where it lives: every failed
// attempt performs exactly one, whatever kind of account the address belongs to, if any. Counting
// is deterministic where a stopwatch in CI would be flaky.

const verifyPassword = vi.hoisted(() => ({ calls: 0 }))
vi.mock('../../src/lib/passwords.js', async (importOriginal) => {
  const original = await importOriginal<typeof import('../../src/lib/passwords.js')>()
  return {
    ...original,
    verifyPassword: async (plain: string, hash: string) => {
      verifyPassword.calls += 1
      return original.verifyPassword(plain, hash)
    },
  }
})

async function failedLoginComparisons(email: string): Promise<number> {
  const { app } = buildTestApp()
  verifyPassword.calls = 0
  const response = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email, password: 'wrong-password-123' } })
  expect(response.statusCode).toBe(401)
  return verifyPassword.calls
}

describe('a failed login costs the same whoever the address belongs to', () => {
  it('compares once for an unknown address', async () => {
    expect(await failedLoginComparisons(`nobody-${unique()}@klnda.test`)).toBe(1)
  })

  it('compares once for a wrong password', async () => {
    const email = `pw-${unique()}@klnda.test`
    const { hashPassword } = await import('../../src/lib/passwords.js')
    await testDb().query(`INSERT INTO users (role, full_name, email, password_hash, cgu_accepted_at) VALUES ('client', 'P', $1, $2, now())`, [
      email,
      await hashPassword('the-right-password'),
    ])
    expect(await failedLoginComparisons(email)).toBe(1)
  })

  // The defect: an account created through Google has no password hash, and used to answer with
  // no comparison at all, as fast as the unknown-address path once did.
  it('compares once for an account created through Google, which has no password', async () => {
    const email = `google-${unique()}@klnda.test`
    await testDb().query(`INSERT INTO users (role, full_name, email, google_sub, cgu_accepted_at) VALUES ('client', 'G', $1, $2, now())`, [
      email,
      `sub-${unique()}`,
    ])
    expect(await failedLoginComparisons(email)).toBe(1)
  })
})

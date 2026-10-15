import { describe, expect, it } from 'vitest'
import {
  clearThrottle,
  isThrottled,
  LOGIN_MAX_ATTEMPTS_PER_EMAIL,
  LOGIN_MAX_ATTEMPTS_PER_IP,
  loginThrottleRules,
  recordFailure,
  resetThrottleRules,
  THROTTLE_WINDOW_SECONDS,
} from '../../src/lib/authThrottle.js'
import { unique } from '../helpers/fixtures.js'
import { testDb } from '../helpers/testDb.js'

function rulesFor(email = `u-${unique()}@klnda.test`, ip = `198.51.100.${Math.floor(Math.random() * 200) + 1}`) {
  return { email, ip, rules: loginThrottleRules(email, ip) }
}

async function failTimes(rules: ReturnType<typeof loginThrottleRules>, times: number) {
  for (let i = 0; i < times; i++) await recordFailure(testDb(), rules)
}

describe('auth throttle (§5.2)', () => {
  it('lets the first attempts through', async () => {
    const { rules } = rulesFor()

    expect(await isThrottled(testDb(), rules)).toBe(false)
    await failTimes(rules, 1)
    expect(await isThrottled(testDb(), rules)).toBe(false)
  })

  // The control itself: a password cannot be ground down indefinitely.
  it('locks the account key once its ceiling is reached', async () => {
    const { rules } = rulesFor()

    await failTimes(rules, LOGIN_MAX_ATTEMPTS_PER_EMAIL - 1)
    expect(await isThrottled(testDb(), rules)).toBe(false)

    await failTimes(rules, 1)
    expect(await isThrottled(testDb(), rules)).toBe(true)
  })

  // The per-account key is what a botnet defeats by coming from many addresses, so the lock has to
  // follow the account rather than the source.
  it('keeps an account locked when the attacker changes address', async () => {
    const email = `victim-${unique()}@klnda.test`
    await failTimes(loginThrottleRules(email, '198.51.100.10'), LOGIN_MAX_ATTEMPTS_PER_EMAIL)

    expect(await isThrottled(testDb(), loginThrottleRules(email, '203.0.113.99'))).toBe(true)
  })

  // And the per-address key is what the per-account key cannot see: one address spraying a single
  // password across many different accounts.
  it('locks an address spraying many accounts', async () => {
    const ip = `203.0.113.${Math.floor(Math.random() * 200) + 1}`
    for (let i = 0; i < LOGIN_MAX_ATTEMPTS_PER_IP; i++) {
      await recordFailure(testDb(), loginThrottleRules(`spray-${i}-${unique()}@klnda.test`, ip))
    }

    // A brand-new account from that address is refused even though its own counter is at zero.
    expect(await isThrottled(testDb(), loginThrottleRules(`fresh-${unique()}@klnda.test`, ip))).toBe(true)
  })

  // Addresses are compared case-insensitively at login, so the counter must be too — otherwise
  // "Aicha@" and "aicha@" each get a full quota against the same account.
  it('counts an address regardless of its case', async () => {
    const email = `Mixed-${unique()}@Klnda.test`
    await failTimes(loginThrottleRules(email, '198.51.100.11'), LOGIN_MAX_ATTEMPTS_PER_EMAIL)

    expect(await isThrottled(testDb(), loginThrottleRules(email.toLowerCase(), '198.51.100.12'))).toBe(true)
  })

  // A successful sign-in clears its own keys...
  it('clears the counters after a success', async () => {
    const { rules } = rulesFor()
    await failTimes(rules, LOGIN_MAX_ATTEMPTS_PER_EMAIL)
    expect(await isThrottled(testDb(), rules)).toBe(true)

    await clearThrottle(testDb(), rules)

    expect(await isThrottled(testDb(), rules)).toBe(false)
  })

  // ...and only its own. Otherwise an attacker with one account of their own could sign into it
  // repeatedly to wipe the counter they are accumulating against someone else's.
  it('does not let a success clear another account counter', async () => {
    const victim = loginThrottleRules(`victim-${unique()}@klnda.test`, '198.51.100.20')
    await failTimes(victim, LOGIN_MAX_ATTEMPTS_PER_EMAIL)

    await clearThrottle(testDb(), loginThrottleRules(`attacker-${unique()}@klnda.test`, '198.51.100.21'))

    expect(await isThrottled(testDb(), victim)).toBe(true)
  })

  // The window rolls forward only once it has fully elapsed. Resetting it on every attempt would
  // let an attacker hold the count at one by pacing requests just inside the window.
  it('starts a fresh window after it has elapsed', async () => {
    const { email, rules } = rulesFor()
    await failTimes(rules, LOGIN_MAX_ATTEMPTS_PER_EMAIL)
    expect(await isThrottled(testDb(), rules)).toBe(true)

    // Move both the window and the lock into the past, as waiting would.
    await testDb().query(
      `UPDATE auth_throttle
          SET window_start = now() - ($2 || ' seconds')::interval, blocked_until = now() - interval '1 second'
        WHERE key = $1`,
      [`login:${email.toLowerCase()}`, String(THROTTLE_WINDOW_SECONDS + 60)],
    )

    expect(await isThrottled(testDb(), loginThrottleRules(email, '198.51.100.30'))).toBe(false)
    // And the counter really restarted, rather than resuming one short of the ceiling.
    await recordFailure(testDb(), loginThrottleRules(email, '198.51.100.30'))
    const row = await testDb().query<{ hits: number }>('SELECT hits FROM auth_throttle WHERE key = $1', [`login:${email.toLowerCase()}`])
    expect(row.rows[0]?.hits).toBe(1)
  })

  it('counts reset requests per address', async () => {
    const ip = `192.0.2.${Math.floor(Math.random() * 200) + 1}`
    const rules = resetThrottleRules(ip)

    expect(await isThrottled(testDb(), rules)).toBe(false)
    for (let i = 0; i < 10; i++) await recordFailure(testDb(), rules)

    expect(await isThrottled(testDb(), rules)).toBe(true)
  })

  it('treats an empty rule set as unthrottled rather than failing', async () => {
    expect(await isThrottled(testDb(), [])).toBe(false)
    await expect(clearThrottle(testDb(), [])).resolves.toBeUndefined()
  })
})

/**
 * The three authentication defects an ASVS L3 audit of this codebase turned up, each tested here
 * by being defeated rather than by the happy path.
 *
 * They are kept in one file on purpose: it is the file to read when asking "is the login actually
 * protected", and the answer should not be spread across three suites.
 */
import { describe, expect, it } from 'vitest'
import { LOGIN_MAX_ATTEMPTS_PER_EMAIL } from '../../src/lib/authThrottle.js'
import { SESSION_ABSOLUTE_MAX_AGE_SECONDS, SESSION_IDLE_MAX_AGE_SECONDS } from '../../src/lib/sessions.js'
import { createVerifiedClientSession, FIXTURE_PASSWORD, unique } from '../helpers/fixtures.js'
import { buildTestApp, sessionCookieHeader } from '../helpers/testApp.js'
import { testDb } from '../helpers/testDb.js'

function login(app: ReturnType<typeof buildTestApp>['app'], email: string, password: string, ip = '198.51.100.77') {
  return app.inject({
    method: 'POST',
    url: '/api/auth/login',
    headers: { 'x-forwarded-for': ip },
    payload: { email, password },
  })
}

describe('brute-force protection on the password login (§5.2)', () => {
  // Before this, auth_throttle sat unused in the schema and the only limit was the global
  // 300 req/min — 18,000 password guesses an hour against one account.
  it('locks the account after too many wrong passwords', async () => {
    const { app } = buildTestApp()
    const { email } = await createVerifiedClientSession(app)
    const ip = `198.51.100.${Math.floor(Math.random() * 100) + 100}`

    for (let i = 0; i < LOGIN_MAX_ATTEMPTS_PER_EMAIL; i++) {
      const attempt = await login(app, email, 'definitely-not-the-password', ip)
      expect(attempt.statusCode).toBe(401)
    }

    const refused = await login(app, email, 'definitely-not-the-password', ip)
    expect(refused.statusCode).toBe(429)
    expect(refused.json()).toEqual({ error: { code: 'LOGIN_RATE_LIMITED' } })
  })

  // The lock has to hold even against the right password, or it is not a lock: an attacker who
  // guesses on the last allowed attempt must not be let in by a race.
  it('refuses the correct password while locked', async () => {
    const { app } = buildTestApp()
    const { email } = await createVerifiedClientSession(app)
    const ip = `198.51.100.${Math.floor(Math.random() * 100) + 1}`

    for (let i = 0; i <= LOGIN_MAX_ATTEMPTS_PER_EMAIL; i++) await login(app, email, 'wrong', ip)

    const refused = await login(app, email, FIXTURE_PASSWORD, ip)
    expect(refused.statusCode).toBe(429)
  })

  // A botnet defeats a per-address limit for free, so the account key must follow the account.
  it('keeps the account locked from a different address', async () => {
    const { app } = buildTestApp()
    const { email } = await createVerifiedClientSession(app)

    for (let i = 0; i < LOGIN_MAX_ATTEMPTS_PER_EMAIL; i++) await login(app, email, 'wrong', '198.51.100.5')

    const refused = await login(app, email, 'wrong', '203.0.113.5')
    expect(refused.statusCode).toBe(429)
  })

  // An unrelated account must stay reachable: a lockout that spread beyond its target would be a
  // denial of service anyone could trigger against anyone.
  it('does not lock an unrelated account', async () => {
    const { app } = buildTestApp()
    const victim = await createVerifiedClientSession(app)
    const other = await createVerifiedClientSession(app)

    for (let i = 0; i < LOGIN_MAX_ATTEMPTS_PER_EMAIL + 1; i++) await login(app, victim.email, 'wrong', '198.51.100.6')

    const allowed = await login(app, other.email, FIXTURE_PASSWORD, '198.51.100.7')
    expect(allowed.statusCode).toBe(200)
  })

  // Counting an unknown address too, or an attacker enumerates accounts for free by watching which
  // addresses get throttled and which do not.
  it('throttles attempts against an address that does not exist', async () => {
    const { app } = buildTestApp()
    const email = `ghost-${unique()}@klnda.test`
    const ip = `198.51.100.${Math.floor(Math.random() * 50) + 200}`

    for (let i = 0; i < LOGIN_MAX_ATTEMPTS_PER_EMAIL; i++) {
      expect((await login(app, email, 'wrong', ip)).statusCode).toBe(401)
    }

    expect((await login(app, email, 'wrong', ip)).statusCode).toBe(429)
  })

  // A successful sign-in clears the counter, so a person who mistyped twice is not penalised for
  // the next quarter of an hour.
  it('resets the counter after a successful sign-in', async () => {
    const { app } = buildTestApp()
    const { email } = await createVerifiedClientSession(app)
    const ip = `198.51.100.${Math.floor(Math.random() * 40) + 150}`

    for (let i = 0; i < LOGIN_MAX_ATTEMPTS_PER_EMAIL - 1; i++) await login(app, email, 'wrong', ip)
    expect((await login(app, email, FIXTURE_PASSWORD, ip)).statusCode).toBe(200)

    // The budget is whole again rather than one attempt from a lockout.
    for (let i = 0; i < LOGIN_MAX_ATTEMPTS_PER_EMAIL - 1; i++) {
      expect((await login(app, email, 'wrong', ip)).statusCode).toBe(401)
    }
  })

  // Reset is an unauthenticated write that mails someone: without a ceiling it is a harassment
  // tool and a way to burn the e-mail provider's quota.
  it('throttles password-reset requests per address', async () => {
    const { app } = buildTestApp()
    const ip = `192.0.2.${Math.floor(Math.random() * 100) + 100}`

    for (let i = 0; i < 10; i++) {
      const attempt = await app.inject({
        method: 'POST',
        url: '/api/auth/forgot-password',
        headers: { 'x-forwarded-for': ip },
        payload: { email: `someone-${unique()}@klnda.test` },
      })
      expect(attempt.statusCode).toBe(200)
    }

    const refused = await app.inject({
      method: 'POST',
      url: '/api/auth/forgot-password',
      headers: { 'x-forwarded-for': ip },
      payload: { email: `someone-${unique()}@klnda.test` },
    })
    expect(refused.statusCode).toBe(429)
  })
})

describe('server-side session expiry (ASVS L3 V7)', () => {
  /** Ages a session by moving its timestamps back, as waiting would. */
  async function ageSession(userId: string, opts: { createdSecondsAgo?: number; lastSeenSecondsAgo?: number }) {
    await testDb().query(
      `UPDATE sessions
          SET created_at = now() - (($2)::text || ' seconds')::interval,
              last_seen_at = CASE WHEN $3::text IS NULL THEN last_seen_at ELSE now() - ($3::text || ' seconds')::interval END
        WHERE user_id = $1`,
      [userId, String(opts.createdSecondsAgo ?? 0), opts.lastSeenSecondsAgo === undefined ? null : String(opts.lastSeenSecondsAgo)],
    )
  }

  it('accepts a fresh session', async () => {
    const { app } = buildTestApp()
    const { cookie } = await createVerifiedClientSession(app)

    expect((await app.inject({ method: 'GET', url: '/api/me/appointments', headers: { cookie } })).statusCode).toBe(200)
  })

  // The defect: the lookup only checked revoked_at, so an exfiltrated token was valid forever. The
  // cookie's 30-day maxAge is an instruction to a browser, and an attacker replaying a stolen
  // token does not consult it.
  it('refuses a session past its absolute lifetime', async () => {
    const { app } = buildTestApp()
    const { cookie, id } = await createVerifiedClientSession(app)
    await ageSession(id, { createdSecondsAgo: SESSION_ABSOLUTE_MAX_AGE_SECONDS + 60, lastSeenSecondsAgo: 0 })

    const response = await app.inject({ method: 'GET', url: '/api/me/appointments', headers: { cookie } })

    expect(response.statusCode).toBe(401)
  })

  it('refuses a session left idle too long', async () => {
    const { app } = buildTestApp()
    const { cookie, id } = await createVerifiedClientSession(app)
    await ageSession(id, { createdSecondsAgo: 60, lastSeenSecondsAgo: SESSION_IDLE_MAX_AGE_SECONDS + 60 })

    const response = await app.inject({ method: 'GET', url: '/api/me/appointments', headers: { cookie } })

    expect(response.statusCode).toBe(401)
  })

  // last_seen_at is null until the first request after the one that created the session, so the
  // idle clock has to fall back to created_at — or a brand-new session would read as idle forever.
  it('accepts a session that has never been seen since it was created', async () => {
    const { app } = buildTestApp()
    const { cookie, id } = await createVerifiedClientSession(app)
    await testDb().query('UPDATE sessions SET last_seen_at = NULL WHERE user_id = $1', [id])

    expect((await app.inject({ method: 'GET', url: '/api/me/appointments', headers: { cookie } })).statusCode).toBe(200)
  })

  // Activity has to actually push the idle deadline out, or the timeout becomes a second absolute
  // one and signs people out mid-use.
  it('extends the idle window on each request', async () => {
    const { app } = buildTestApp()
    const { cookie, id } = await createVerifiedClientSession(app)
    await ageSession(id, { createdSecondsAgo: 60, lastSeenSecondsAgo: SESSION_IDLE_MAX_AGE_SECONDS - 120 })

    expect((await app.inject({ method: 'GET', url: '/api/me/appointments', headers: { cookie } })).statusCode).toBe(200)
    // That request refreshed last_seen_at, so the next one is nowhere near the deadline.
    const row = await testDb().query<{ last_seen_at: Date }>('SELECT last_seen_at FROM sessions WHERE user_id = $1', [id])
    expect(Date.now() - (row.rows[0]?.last_seen_at.getTime() ?? 0)).toBeLessThan(60_000)
  })
})

describe('changing a password ends the other sessions (§6.4, ASVS L3 V7)', () => {
  // The defect: reset-password revoked every session, change-password did not. If the reason for
  // changing a password is that someone else had it, leaving their session alive defeats it.
  it('invalidates a session opened elsewhere', async () => {
    const { app } = buildTestApp()
    const { email } = await createVerifiedClientSession(app)

    // Two sessions for the same account: one the attacker holds, one the owner is about to use.
    const attacker = await login(app, email, FIXTURE_PASSWORD, '203.0.113.200')
    const attackerCookie = sessionCookieHeader(attacker)
    const owner = await login(app, email, FIXTURE_PASSWORD, '198.51.100.201')
    const ownerCookie = sessionCookieHeader(owner)

    expect((await app.inject({ method: 'GET', url: '/api/me/appointments', headers: { cookie: attackerCookie } })).statusCode).toBe(200)

    const changed = await app.inject({
      method: 'POST',
      url: '/api/auth/change-password',
      headers: { cookie: ownerCookie },
      payload: { currentPassword: FIXTURE_PASSWORD, newPassword: 'Nouveau-Passe-2026!', newPasswordConfirm: 'Nouveau-Passe-2026!' },
    })
    expect(changed.statusCode).toBe(200)

    // The attacker's session is gone.
    expect((await app.inject({ method: 'GET', url: '/api/me/appointments', headers: { cookie: attackerCookie } })).statusCode).toBe(401)
  })

  // The person who just changed their password must not be signed out of the tab they did it in —
  // otherwise the secure behaviour is the annoying one and gets removed.
  it('gives the caller a working session back', async () => {
    const { app } = buildTestApp()
    const { email } = await createVerifiedClientSession(app)
    const owner = await login(app, email, FIXTURE_PASSWORD, '198.51.100.210')

    const changed = await app.inject({
      method: 'POST',
      url: '/api/auth/change-password',
      headers: { cookie: sessionCookieHeader(owner) },
      payload: { currentPassword: FIXTURE_PASSWORD, newPassword: 'Nouveau-Passe-2026!', newPasswordConfirm: 'Nouveau-Passe-2026!' },
    })

    const fresh = sessionCookieHeader(changed)
    expect((await app.inject({ method: 'GET', url: '/api/me/appointments', headers: { cookie: fresh } })).statusCode).toBe(200)
  })
})

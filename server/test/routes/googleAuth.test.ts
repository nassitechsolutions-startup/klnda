import { describe, expect, it } from 'vitest'
import type { GoogleIdentity, GoogleOAuthClient, GoogleTokens } from '../../src/lib/google/oauth.js'
import { pkceChallenge } from '../../src/lib/google/oauth.js'
import type { GoogleSignIn } from '../../src/routes/googleAuth.js'
import { createAdminSession, unique } from '../helpers/fixtures.js'
import { buildTestApp } from '../helpers/testApp.js'
import { testDb } from '../helpers/testDb.js'

// spec §6.2 end to end, with Google replaced by a fake that records what it was asked and checks
// the PKCE verifier and the nonce the way the real one does.

class FakeGoogle implements GoogleOAuthClient {
  identity: GoogleIdentity | null = null
  expectedChallenge: string | undefined
  exchanged = 0
  failExchange = false

  async exchangeCode(code: string, codeVerifier: string): Promise<GoogleTokens> {
    this.exchanged += 1
    if (this.failExchange || code !== 'good-code') throw Object.assign(new Error('invalid_grant'), { stage: 'token_exchange' })
    // Google checks the verifier against the challenge it was given at /start.
    if (this.expectedChallenge !== pkceChallenge(codeVerifier)) throw Object.assign(new Error('pkce'), { stage: 'token_exchange' })
    return { idToken: 'id-token', accessToken: 'access', expiresInSeconds: 3600, scope: 'openid email profile' }
  }

  lastNonce: string | undefined
  async verifyIdToken(_idToken: string, expectedNonce: string): Promise<GoogleIdentity> {
    this.lastNonce = expectedNonce
    if (!this.identity) throw Object.assign(new Error('no identity'), { stage: 'id_token' })
    return this.identity
  }
}

const CONFIG = { clientId: 'cid.apps.googleusercontent.com', clientSecret: 'secret', signInRedirectUri: 'http://localhost:8787/api/auth/google/callback' }

function setup() {
  const fake = new FakeGoogle()
  const googleSignIn: GoogleSignIn = { config: CONFIG, client: fake }
  const { app } = buildTestApp({ googleSignIn })
  return { app, fake }
}

function identity(overrides: Partial<GoogleIdentity> = {}): GoogleIdentity {
  const id = unique()
  return { sub: `sub-${id}`, email: `g-${id}@gmail.com`, emailVerified: true, name: 'Aïcha Google', ...overrides }
}

type App = ReturnType<typeof setup>['app']

/** Runs /start and returns what the browser would hold: the cookie and the state Google echoes. */
async function start(app: App, fake: FakeGoogle, query = '') {
  const response = await app.inject({ method: 'GET', url: `/api/auth/google/start${query}` })
  expect(response.statusCode).toBe(302)
  const location = new URL(response.headers.location as string)
  fake.expectedChallenge = location.searchParams.get('code_challenge') ?? undefined
  const cookie = response.cookies.find((c) => c.name === 'klnda_google_oauth')
  if (!cookie) throw new Error('no oauth cookie')
  return { location, cookieHeader: `klnda_google_oauth=${cookie.value}`, cookie, state: location.searchParams.get('state') ?? '' }
}

async function callback(app: App, cookieHeader: string | undefined, query: string) {
  const response = await app.inject({ method: 'GET', url: `/api/auth/google/callback?${query}`, headers: cookieHeader ? { cookie: cookieHeader } : {} })
  expect(response.statusCode).toBe(302)
  const location = new URL(response.headers.location as string)
  const session = response.cookies.find((c) => c.name === 'klnda_session' && c.value)
  return { location, outcome: location.searchParams.get('google'), session, response }
}

describe('GET /api/auth/providers', () => {
  it('says whether Google is available', async () => {
    expect((await setup().app.inject({ method: 'GET', url: '/api/auth/providers' })).json()).toEqual({ google: true })
    expect((await buildTestApp().app.inject({ method: 'GET', url: '/api/auth/providers' })).json()).toEqual({ google: false })
  })
})

describe('GET /api/auth/google/start', () => {
  it('sends the browser to Google with PKCE, state and nonce, and keeps them in a signed httpOnly cookie', async () => {
    const { app, fake } = setup()
    const { location, cookie, state } = await start(app, fake)

    expect(location.origin).toBe('https://accounts.google.com')
    expect(location.searchParams.get('code_challenge_method')).toBe('S256')
    expect(location.searchParams.get('scope')).toBe('openid email profile')
    expect(location.searchParams.get('redirect_uri')).toBe(CONFIG.signInRedirectUri)
    expect(state.length).toBeGreaterThanOrEqual(32)
    expect(location.searchParams.get('nonce')?.length).toBeGreaterThanOrEqual(32)
    expect(cookie).toMatchObject({ httpOnly: true, secure: true, sameSite: 'Lax', path: '/api/auth/google' })
  })

  it('sends the browser back to the app when Google is not configured', async () => {
    const { app } = buildTestApp()
    const response = await app.inject({ method: 'GET', url: '/api/auth/google/start' })
    expect(new URL(response.headers.location as string).searchParams.get('google')).toBe('unavailable')
  })
})

describe('GET /api/auth/google/callback', () => {
  it('creates a client account, opens a session and asks for the phone number (§6.2, §6.3)', async () => {
    const { app, fake } = setup()
    fake.identity = identity()
    const { cookieHeader, state, location } = await start(app, fake, '?from=%2Fsalon-eclat')

    const result = await callback(app, cookieHeader, `code=good-code&state=${encodeURIComponent(state)}`)

    expect(result.outcome).toBe('profile')
    expect(result.location.pathname).toBe('/connexion')
    expect(result.location.searchParams.get('from')).toBe('/salon-eclat')
    expect(result.session).toBeDefined()
    // The nonce checked inside the ID token is the one sent to Google for this attempt.
    expect(fake.lastNonce).toBe(location.searchParams.get('nonce'))
    const user = (await testDb().query('SELECT role, google_sub, password_hash, cgu_accepted_at FROM users WHERE email = $1', [fake.identity.email])).rows[0]
    expect(user).toMatchObject({ role: 'client', google_sub: fake.identity.sub, password_hash: null })
    expect(user?.cgu_accepted_at).not.toBeNull()
    // The transaction cookie is spent.
    expect(result.response.cookies.find((c) => c.name === 'klnda_google_oauth')?.value).toBe('')
  })

  it('creates a business owner when started from the pro signup', async () => {
    const { app, fake } = setup()
    fake.identity = identity()
    const { cookieHeader, state } = await start(app, fake, '?intent=pro')

    const result = await callback(app, cookieHeader, `code=good-code&state=${encodeURIComponent(state)}`)

    expect(result.outcome).toBe('pro-onboarding')
    const user = (await testDb().query('SELECT role FROM users WHERE google_sub = $1', [fake.identity.sub])).rows[0]
    expect(user?.role).toBe('business_owner')
  })

  it('signs a returning Google user straight in once the phone is verified', async () => {
    const { app, fake } = setup()
    fake.identity = identity()
    await testDb().query(
      `INSERT INTO users (role, full_name, email, google_sub, phone_e164, phone_verified_at, cgu_accepted_at) VALUES ('client', 'A', $1, $2, $3, now(), now())`,
      [fake.identity.email, fake.identity.sub, `+2376${String(Date.now()).slice(-8)}`],
    )
    const { cookieHeader, state } = await start(app, fake)

    const result = await callback(app, cookieHeader, `code=good-code&state=${encodeURIComponent(state)}`)

    expect(result.outcome).toBe('done')
    expect(result.session).toBeDefined()
  })

  // One account, one role: asking for a business account with a client's Google account must say
  // so, not quietly open the client space.
  it('refuses the pro signup for a Google account that is already a client, without opening a session', async () => {
    const { app, fake } = setup()
    fake.identity = identity()
    await testDb().query(
      `INSERT INTO users (role, full_name, email, google_sub, phone_e164, phone_verified_at, cgu_accepted_at) VALUES ('client', 'A', $1, $2, $3, now(), now())`,
      [fake.identity.email, fake.identity.sub, `+2376${String(Date.now()).slice(-8)}`],
    )
    const { cookieHeader, state } = await start(app, fake, '?intent=pro')

    const result = await callback(app, cookieHeader, `code=good-code&state=${encodeURIComponent(state)}`)

    expect(result.outcome).toBe('client_account')
    expect(result.session).toBeUndefined()
    const row = (await testDb().query('SELECT role FROM users WHERE google_sub = $1', [fake.identity.sub])).rows[0]
    expect(row?.role).toBe('client')
  })

  it('still signs a business owner in from the pro signup', async () => {
    const { app, fake } = setup()
    fake.identity = identity()
    await testDb().query(`INSERT INTO users (role, full_name, email, google_sub, cgu_accepted_at) VALUES ('business_owner', 'B', $1, $2, now())`, [
      fake.identity.email,
      fake.identity.sub,
    ])
    const { cookieHeader, state } = await start(app, fake, '?intent=pro')

    const result = await callback(app, cookieHeader, `code=good-code&state=${encodeURIComponent(state)}`)

    expect(result.outcome).toBe('done')
    expect(result.session).toBeDefined()
  })

  it('answers email_taken_pro when the pro signup meets an address that already has an account', async () => {
    const { app, fake } = setup()
    fake.identity = identity()
    await testDb().query(`INSERT INTO users (role, full_name, email, password_hash, cgu_accepted_at) VALUES ('client', 'Owner', $1, 'x', now())`, [
      fake.identity.email,
    ])
    const { cookieHeader, state } = await start(app, fake, '?intent=pro')

    const result = await callback(app, cookieHeader, `code=good-code&state=${encodeURIComponent(state)}`)

    expect(result.outcome).toBe('email_taken_pro')
    expect(result.session).toBeUndefined()
  })

  // --- the controls, defeated ---------------------------------------------------------------

  it('refuses a callback whose state is not the one this browser was given (login CSRF)', async () => {
    const { app, fake } = setup()
    fake.identity = identity()
    const { cookieHeader } = await start(app, fake)

    const result = await callback(app, cookieHeader, 'code=good-code&state=forged-state-forged-state-forged-state')

    expect(result.outcome).toBe('failed')
    expect(result.session).toBeUndefined()
    expect(fake.exchanged).toBe(0)
  })

  it('refuses a callback with no transaction cookie', async () => {
    const { app, fake } = setup()
    fake.identity = identity()
    const { state } = await start(app, fake)

    const result = await callback(app, undefined, `code=good-code&state=${encodeURIComponent(state)}`)

    expect(result.outcome).toBe('failed')
    expect(fake.exchanged).toBe(0)
  })

  it('refuses a transaction cookie that was edited (signature)', async () => {
    const { app, fake } = setup()
    fake.identity = identity()
    const { cookie, state } = await start(app, fake)
    const [value, signature] = cookie.value.split('.')
    const tampered = `klnda_google_oauth=${value}x.${signature}`

    const result = await callback(app, tampered, `code=good-code&state=${encodeURIComponent(state)}`)

    expect(result.outcome).toBe('failed')
    expect(fake.exchanged).toBe(0)
  })

  it('opens no session when the code exchange fails', async () => {
    const { app, fake } = setup()
    fake.identity = identity()
    fake.failExchange = true
    const { cookieHeader, state } = await start(app, fake)

    const result = await callback(app, cookieHeader, `code=good-code&state=${encodeURIComponent(state)}`)

    expect(result.outcome).toBe('failed')
    expect(result.session).toBeUndefined()
  })

  it('opens no session when the ID token does not verify', async () => {
    const { app, fake } = setup()
    fake.identity = null
    const { cookieHeader, state } = await start(app, fake)

    const result = await callback(app, cookieHeader, `code=good-code&state=${encodeURIComponent(state)}`)

    expect(result.outcome).toBe('failed')
    expect(result.session).toBeUndefined()
  })

  it('reports a cancelled consent without opening a session', async () => {
    const { app, fake } = setup()
    const { cookieHeader, state } = await start(app, fake)

    const result = await callback(app, cookieHeader, `error=access_denied&state=${encodeURIComponent(state)}`)

    expect(result.outcome).toBe('cancelled')
    expect(result.session).toBeUndefined()
  })

  it('refuses an e-mail Google has not verified', async () => {
    const { app, fake } = setup()
    fake.identity = identity({ emailVerified: false })
    const { cookieHeader, state } = await start(app, fake)

    const result = await callback(app, cookieHeader, `code=good-code&state=${encodeURIComponent(state)}`)

    expect(result.outcome).toBe('email_unverified')
    expect(result.session).toBeUndefined()
    expect((await testDb().query('SELECT 1 FROM users WHERE email = $1', [fake.identity.email])).rows).toHaveLength(0)
  })

  // An existing password account is never taken over through a Google account with its address.
  it('does not attach a Google identity to an existing account with the same e-mail', async () => {
    const { app, fake } = setup()
    fake.identity = identity()
    await testDb().query(`INSERT INTO users (role, full_name, email, password_hash, cgu_accepted_at) VALUES ('client', 'Owner', $1, 'x', now())`, [
      fake.identity.email,
    ])
    const { cookieHeader, state } = await start(app, fake)

    const result = await callback(app, cookieHeader, `code=good-code&state=${encodeURIComponent(state)}`)

    expect(result.outcome).toBe('email_taken')
    expect(result.session).toBeUndefined()
    const row = (await testDb().query('SELECT google_sub FROM users WHERE email = $1', [fake.identity.email])).rows[0]
    expect(row?.google_sub).toBeNull()
  })

  it('refuses a banned account', async () => {
    const { app, fake } = setup()
    fake.identity = identity()
    await testDb().query(
      `INSERT INTO users (role, full_name, email, google_sub, status, banned_at, cgu_accepted_at) VALUES ('client', 'B', $1, $2, 'banned', now(), now())`,
      [fake.identity.email, fake.identity.sub],
    )
    const { cookieHeader, state } = await start(app, fake)

    const result = await callback(app, cookieHeader, `code=good-code&state=${encodeURIComponent(state)}`)

    expect(result.outcome).toBe('banned')
    expect(result.session).toBeUndefined()
  })

  it('never signs a back-office account in through Google', async () => {
    const { app, fake } = setup()
    const admin = await createAdminSession(app)
    fake.identity = identity()
    await testDb().query('UPDATE users SET google_sub = $1 WHERE id = $2', [fake.identity.sub, admin.id])
    const { cookieHeader, state } = await start(app, fake)

    const result = await callback(app, cookieHeader, `code=good-code&state=${encodeURIComponent(state)}`)

    expect(result.outcome).toBe('not_allowed')
    expect(result.session).toBeUndefined()
  })

  it('drops a return path that points to another site', async () => {
    const { app, fake } = setup()
    fake.identity = identity()
    const { cookieHeader, state } = await start(app, fake, '?from=%2F%2Fevil.example')

    const result = await callback(app, cookieHeader, `code=good-code&state=${encodeURIComponent(state)}`)

    expect(result.location.origin).not.toContain('evil')
    expect(result.location.searchParams.get('from')).toBeNull()
  })

  // A session the Google flow opened is an ordinary session.
  it('opens a session /api/me recognises', async () => {
    const { app, fake } = setup()
    fake.identity = identity()
    const { cookieHeader, state } = await start(app, fake)
    const result = await callback(app, cookieHeader, `code=good-code&state=${encodeURIComponent(state)}`)

    const me = await app.inject({ method: 'GET', url: '/api/me', headers: { cookie: `klnda_session=${result.session?.value}` } })

    expect(me.statusCode).toBe(200)
    expect(me.json()).toMatchObject({ email: fake.identity.email, role: 'client', phoneVerifiedAt: null })
  })
})

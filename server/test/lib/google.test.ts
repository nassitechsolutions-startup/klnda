import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT, type JWK } from 'jose'

type SigningKey = Awaited<ReturnType<typeof generateKeyPair>>['privateKey']
import { beforeAll, describe, expect, it } from 'vitest'
import { GoogleConfigError, parseGoogleConfig } from '../../src/lib/google/config.js'
import { authorizationUrl, GoogleOAuthError, HttpGoogleOAuthClient, pkceChallenge } from '../../src/lib/google/oauth.js'
import { decodeTransaction, encodeTransaction, GOOGLE_OAUTH_TTL_SECONDS, newTransaction, safeReturnPath } from '../../src/lib/google/transaction.js'

const CLIENT_ID = 'test-client.apps.googleusercontent.com'

describe('parseGoogleConfig', () => {
  const full: Record<string, string> = {
    GOOGLE_CLIENT_ID: CLIENT_ID,
    GOOGLE_CLIENT_SECRET: 'secret',
    GOOGLE_SIGNIN_REDIRECT_URI: 'https://api.klnda.cm/api/auth/google/callback',
  }

  it('is off when nothing is set', () => {
    expect(parseGoogleConfig(() => undefined, true)).toBeUndefined()
  })

  it('reads a complete configuration', () => {
    expect(parseGoogleConfig((n) => full[n], true)).toEqual({
      clientId: CLIENT_ID,
      clientSecret: 'secret',
      signInRedirectUri: full.GOOGLE_SIGNIN_REDIRECT_URI,
    })
  })

  // Half a configuration would only fail on the first real sign-in.
  it('refuses a partial configuration, naming what is missing', () => {
    expect(() => parseGoogleConfig((n) => (n === 'GOOGLE_CLIENT_SECRET' ? undefined : full[n]), true)).toThrow(/GOOGLE_CLIENT_SECRET/)
  })

  // The redirect carries the authorisation code: never over plain HTTP in production.
  it('refuses an http redirect URI in production, accepts http://localhost in development', () => {
    const local: Record<string, string> = { ...full, GOOGLE_SIGNIN_REDIRECT_URI: 'http://localhost:8787/api/auth/google/callback' }
    expect(() => parseGoogleConfig((n) => local[n], true)).toThrow(GoogleConfigError)
    expect(parseGoogleConfig((n) => local[n], false)?.signInRedirectUri).toBe(local.GOOGLE_SIGNIN_REDIRECT_URI)
    const remoteHttp: Record<string, string> = { ...full, GOOGLE_SIGNIN_REDIRECT_URI: 'http://api.klnda.cm/cb' }
    expect(() => parseGoogleConfig((n) => remoteHttp[n], false)).toThrow(GoogleConfigError)
  })
})

describe('authorizationUrl', () => {
  it('asks for a code with PKCE S256, state and nonce', () => {
    const url = new URL(
      authorizationUrl({ clientId: CLIENT_ID, redirectUri: 'https://x/cb', scope: 'openid email', state: 's', nonce: 'n', codeChallenge: 'c' }),
    )
    expect(url.origin + url.pathname).toBe('https://accounts.google.com/o/oauth2/v2/auth')
    expect(Object.fromEntries(url.searchParams)).toMatchObject({
      response_type: 'code',
      code_challenge_method: 'S256',
      code_challenge: 'c',
      state: 's',
      nonce: 'n',
      client_id: CLIENT_ID,
    })
  })

  // RFC 7636 appendix B's own example.
  it('derives the S256 challenge as RFC 7636 specifies', () => {
    expect(pkceChallenge('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk')).toBe('E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM')
  })
})

describe('the OAuth transaction', () => {
  it('round-trips and expires', () => {
    const now = Date.now()
    const t = newTransaction('client', '/salon-eclat', now)
    expect(decodeTransaction(encodeTransaction(t), now + 1000)).toEqual(t)
    expect(decodeTransaction(encodeTransaction(t), now + (GOOGLE_OAUTH_TTL_SECONDS + 1) * 1000)).toBeUndefined()
  })

  it('rejects garbage', () => {
    expect(decodeTransaction('not-base64-json')).toBeUndefined()
    expect(decodeTransaction(Buffer.from('{"state":"x"}').toString('base64url'))).toBeUndefined()
  })
})

describe('safeReturnPath (no open redirect)', () => {
  it('keeps a path inside the app', () => {
    expect(safeReturnPath('/salon-eclat')).toBe('/salon-eclat')
    expect(safeReturnPath('/mes-rendez-vous?tab=confirmed')).toBe('/mes-rendez-vous?tab=confirmed')
  })

  it.each(['//evil.example', '/\\evil.example', 'https://evil.example', 'evil', '', '/a b', '/\u0000x', 42, undefined])('drops %j', (value) => {
    expect(safeReturnPath(value)).toBeUndefined()
  })
})

describe('HttpGoogleOAuthClient.verifyIdToken', () => {
  let client: HttpGoogleOAuthClient
  let signingKey: SigningKey
  let otherKey: SigningKey

  beforeAll(async () => {
    const pair = await generateKeyPair('RS256')
    signingKey = pair.privateKey
    otherKey = (await generateKeyPair('RS256')).privateKey
    const jwk: JWK = { ...(await exportJWK(pair.publicKey)), kid: 'k1', alg: 'RS256', use: 'sig' }
    client = new HttpGoogleOAuthClient({ clientId: CLIENT_ID, clientSecret: 'secret' }, { keys: createLocalJWKSet({ keys: [jwk] }) })
  })

  async function token(claims: Record<string, unknown>, opts: { key?: SigningKey; issuer?: string; audience?: string; expires?: string } = {}) {
    return new SignJWT({ email: 'aicha@gmail.com', email_verified: true, nonce: 'the-nonce', name: 'Aïcha', ...claims })
      .setProtectedHeader({ alg: 'RS256', kid: 'k1' })
      .setIssuer(opts.issuer ?? 'https://accounts.google.com')
      .setAudience(opts.audience ?? CLIENT_ID)
      .setSubject('google-sub-1')
      .setIssuedAt()
      .setExpirationTime(opts.expires ?? '5m')
      .sign(opts.key ?? signingKey)
  }

  it('accepts a valid token and returns the identity', async () => {
    await expect(client.verifyIdToken(await token({}), 'the-nonce')).resolves.toEqual({
      sub: 'google-sub-1',
      email: 'aicha@gmail.com',
      emailVerified: true,
      name: 'Aïcha',
    })
  })

  it('reports an unverified e-mail as such', async () => {
    const identity = await client.verifyIdToken(await token({ email_verified: false }), 'the-nonce')
    expect(identity.emailVerified).toBe(false)
  })

  // Each of these is the control being defeated.
  it.each([
    ['a token signed by another key', () => token({}, { key: otherKey })],
    ['a token for another client', () => token({}, { audience: 'someone-else.apps.googleusercontent.com' })],
    ['a token from another issuer', () => token({}, { issuer: 'https://evil.example' })],
    ['an expired token', () => token({}, { expires: '-5m' })],
    ['a token bound to another attempt (nonce)', () => token({ nonce: 'another-nonce' })],
    ['a token with no nonce', () => token({ nonce: undefined })],
    ['a token with no e-mail', () => token({ email: undefined })],
  ])('refuses %s', async (_label, make) => {
    await expect(client.verifyIdToken(await make(), 'the-nonce')).rejects.toBeInstanceOf(GoogleOAuthError)
  })

  it('refuses a token that is not a JWT at all', async () => {
    await expect(client.verifyIdToken('nope', 'the-nonce')).rejects.toBeInstanceOf(GoogleOAuthError)
  })
})

describe('HttpGoogleOAuthClient.exchangeCode', () => {
  it('sends the PKCE verifier and reads the tokens', async () => {
    let sent: URLSearchParams | undefined
    const fetchImpl = (async (_url: string, init: RequestInit) => {
      sent = init.body as URLSearchParams
      return new Response(JSON.stringify({ access_token: 'at', id_token: 'it', expires_in: 3599, scope: 'openid' }), { status: 200 })
    }) as unknown as typeof fetch
    const client = new HttpGoogleOAuthClient({ clientId: CLIENT_ID, clientSecret: 'secret' }, { fetchImpl })

    const tokens = await client.exchangeCode('the-code', 'the-verifier', 'https://x/cb')

    expect(tokens).toMatchObject({ accessToken: 'at', idToken: 'it', expiresInSeconds: 3599 })
    expect(sent?.get('code_verifier')).toBe('the-verifier')
    expect(sent?.get('grant_type')).toBe('authorization_code')
  })

  // The error carries a status and a stage, never Google's body (which can echo what was sent).
  it('fails with the status only when Google refuses', async () => {
    const fetchImpl = (async () => new Response('{"error":"invalid_grant","error_description":"secret stuff"}', { status: 400 })) as unknown as typeof fetch
    const client = new HttpGoogleOAuthClient({ clientId: CLIENT_ID, clientSecret: 'secret' }, { fetchImpl })

    const err = await client.exchangeCode('c', 'v', 'https://x/cb').catch((e: unknown) => e)

    expect(err).toBeInstanceOf(GoogleOAuthError)
    expect(String((err as Error).message)).not.toContain('secret stuff')
    expect((err as GoogleOAuthError).status).toBe(400)
  })
})

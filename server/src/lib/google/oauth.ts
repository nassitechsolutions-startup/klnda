import { createHash } from 'node:crypto'
import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from 'jose'
import { sameSecret } from '../tokens.js'

// The OAuth 2.0 / OpenID Connect pieces Google sign-in needs, using Google's documented endpoints.
// Token verification is done by `jose` against Google's published keys: no hand-rolled crypto.

export const GOOGLE_AUTHORIZATION_ENDPOINT = 'https://accounts.google.com/o/oauth2/v2/auth'
export const GOOGLE_TOKEN_ENDPOINT = 'https://oauth2.googleapis.com/token'
export const GOOGLE_JWKS_URI = 'https://www.googleapis.com/oauth2/v3/certs'
/** Google issues ID tokens under either spelling (OpenID Connect discovery document). */
export const GOOGLE_ISSUERS = ['https://accounts.google.com', 'accounts.google.com']

/** S256 PKCE challenge for a verifier (RFC 7636 §4.2). */
export function pkceChallenge(verifier: string): string {
  return createHash('sha256').update(verifier).digest('base64url')
}

export function authorizationUrl(params: {
  clientId: string
  redirectUri: string
  scope: string
  state: string
  nonce?: string
  codeChallenge: string
  /** `offline` asks for a refresh token (Calendar); sign-in does not need one. */
  accessType?: 'online' | 'offline'
  prompt?: string
}): string {
  const url = new URL(GOOGLE_AUTHORIZATION_ENDPOINT)
  url.searchParams.set('client_id', params.clientId)
  url.searchParams.set('redirect_uri', params.redirectUri)
  url.searchParams.set('response_type', 'code')
  url.searchParams.set('scope', params.scope)
  url.searchParams.set('state', params.state)
  if (params.nonce) url.searchParams.set('nonce', params.nonce)
  url.searchParams.set('code_challenge', params.codeChallenge)
  url.searchParams.set('code_challenge_method', 'S256')
  url.searchParams.set('access_type', params.accessType ?? 'online')
  if (params.prompt) url.searchParams.set('prompt', params.prompt)
  return url.toString()
}

export interface GoogleTokens {
  idToken?: string
  accessToken: string
  refreshToken?: string
  expiresInSeconds: number
  scope: string
}

/** Who Google says signed in. Only what klnda uses is kept. */
export interface GoogleIdentity {
  sub: string
  email: string
  emailVerified: boolean
  name?: string
}

/** A failure talking to Google. Carries a stage and a status, never a token or a response body. */
export class GoogleOAuthError extends Error {
  constructor(
    readonly stage: 'token_exchange' | 'id_token' | 'refresh' | 'api',
    readonly status?: number,
  ) {
    super(`google oauth ${stage} failed${status ? ` (HTTP ${status})` : ''}`)
  }
}

export interface GoogleOAuthClient {
  exchangeCode(code: string, codeVerifier: string, redirectUri: string): Promise<GoogleTokens>
  verifyIdToken(idToken: string, expectedNonce: string): Promise<GoogleIdentity>
}

/** The token lifecycle calls the Calendar sync needs on top of sign-in. */
export interface GoogleTokenClient extends GoogleOAuthClient {
  refresh(refreshToken: string): Promise<GoogleTokens>
  revoke(token: string): Promise<void>
}

export class HttpGoogleOAuthClient implements GoogleTokenClient {
  private readonly keys: JWTVerifyGetKey

  constructor(
    private readonly credentials: { clientId: string; clientSecret: string },
    options: { keys?: JWTVerifyGetKey; fetchImpl?: typeof fetch; timeoutMs?: number } = {},
  ) {
    this.keys = options.keys ?? createRemoteJWKSet(new URL(GOOGLE_JWKS_URI))
    this.fetchImpl = options.fetchImpl ?? fetch
    this.timeoutMs = options.timeoutMs ?? 10_000
  }

  private readonly fetchImpl: typeof fetch
  private readonly timeoutMs: number

  async exchangeCode(code: string, codeVerifier: string, redirectUri: string): Promise<GoogleTokens> {
    return this.tokenRequest(
      {
        grant_type: 'authorization_code',
        code,
        code_verifier: codeVerifier,
        redirect_uri: redirectUri,
      },
      'token_exchange',
    )
  }

  async refresh(refreshToken: string): Promise<GoogleTokens> {
    return this.tokenRequest({ grant_type: 'refresh_token', refresh_token: refreshToken }, 'refresh')
  }

  /** Asks Google to revoke a token (RFC 7009). Best effort: a failure is reported, not retried. */
  async revoke(token: string): Promise<void> {
    const response = await this.fetchImpl('https://oauth2.googleapis.com/revoke', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ token }),
      signal: AbortSignal.timeout(this.timeoutMs),
    })
    // 400 is Google's answer for a token that is already invalid: revoked either way.
    if (!response.ok && response.status !== 400) throw new GoogleOAuthError('api', response.status)
  }

  private async tokenRequest(fields: Record<string, string>, stage: 'token_exchange' | 'refresh'): Promise<GoogleTokens> {
    const body = new URLSearchParams({ ...fields, client_id: this.credentials.clientId, client_secret: this.credentials.clientSecret })
    const response = await this.fetchImpl(GOOGLE_TOKEN_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body,
      signal: AbortSignal.timeout(this.timeoutMs),
    })
    // The body of an error response is not read into the error: it can echo what was sent.
    if (!response.ok) throw new GoogleOAuthError(stage, response.status)
    const json = (await response.json()) as Record<string, unknown>
    if (typeof json.access_token !== 'string') throw new GoogleOAuthError(stage, response.status)
    return {
      idToken: typeof json.id_token === 'string' ? json.id_token : undefined,
      accessToken: json.access_token,
      refreshToken: typeof json.refresh_token === 'string' ? json.refresh_token : undefined,
      expiresInSeconds: typeof json.expires_in === 'number' ? json.expires_in : 3600,
      scope: typeof json.scope === 'string' ? json.scope : '',
    }
  }

  /**
   * Verifies an ID token as OpenID Connect Core §3.1.3.7 requires: signature against Google's
   * keys, issuer, audience (this client), expiry, and the nonce bound to this browser's attempt.
   */
  async verifyIdToken(idToken: string, expectedNonce: string): Promise<GoogleIdentity> {
    let payload: Record<string, unknown>
    try {
      const verified = await jwtVerify(idToken, this.keys, {
        issuer: GOOGLE_ISSUERS,
        audience: this.credentials.clientId,
        algorithms: ['RS256'],
        clockTolerance: 60,
      })
      payload = verified.payload as Record<string, unknown>
    } catch {
      throw new GoogleOAuthError('id_token')
    }
    if (typeof payload.nonce !== 'string' || !sameSecret(payload.nonce, expectedNonce)) throw new GoogleOAuthError('id_token')
    if (typeof payload.sub !== 'string' || payload.sub.length === 0) throw new GoogleOAuthError('id_token')
    if (typeof payload.email !== 'string' || payload.email.length === 0) throw new GoogleOAuthError('id_token')
    return {
      sub: payload.sub,
      email: payload.email,
      // Google sends a boolean; older tokens carried the string "true".
      emailVerified: payload.email_verified === true || payload.email_verified === 'true',
      name: typeof payload.name === 'string' ? payload.name : undefined,
    }
  }
}

import type { FastifyInstance, FastifyPluginOptions, FastifyReply, FastifyRequest } from 'fastify'
import type { Queryable } from '../db.js'
import type { GoogleOAuthConfig } from '../lib/google/config.js'
import { authorizationUrl, pkceChallenge, type GoogleOAuthClient } from '../lib/google/oauth.js'
import { resolveGoogleSignIn } from '../lib/google/signIn.js'
import {
  decodeTransaction,
  encodeTransaction,
  GOOGLE_OAUTH_COOKIE,
  GOOGLE_OAUTH_TTL_SECONDS,
  newTransaction,
  safeReturnPath,
  type GoogleTransaction,
} from '../lib/google/transaction.js'
import { createSession } from '../lib/sessions.js'
import { sameSecret } from '../lib/tokens.js'

export interface GoogleSignIn {
  config: GoogleOAuthConfig
  client: GoogleOAuthClient
}

interface GoogleAuthRoutesOptions extends FastifyPluginOptions {
  db: Queryable
  /** Undefined when Google is not configured: the routes then answer that it is unavailable. */
  google: GoogleSignIn | undefined
  /** Base URL of the web app, where the browser is sent back with the outcome. */
  appUrl: string
}

// Only what sign-in needs: who the person is. No Google data beyond the identity is requested.
const SIGN_IN_SCOPE = 'openid email profile'
const COOKIE_PATH = '/api/auth/google'

/**
 * spec §6.2, as an OAuth 2.0 authorisation-code flow with PKCE and OpenID Connect:
 *
 *   GET /api/auth/providers         -> { google: boolean }, so the web app shows the button or not
 *   GET /api/auth/google/start      -> 302 to Google, with state, nonce and a PKCE challenge
 *   GET /api/auth/google/callback   -> verifies everything, opens a session, 302 back to the app
 *
 * The browser always lands back on the web app's /connexion with `google=<outcome>`; the page
 * turns that into the next screen or a message. No token, code or Google payload is ever put in
 * that URL or in a log line.
 */
export async function googleAuthRoutes(fastify: FastifyInstance, opts: GoogleAuthRoutesOptions) {
  const { db, google, appUrl } = opts

  function backToApp(reply: FastifyReply, outcome: string, from?: string): void {
    const url = new URL('/connexion', appUrl)
    url.searchParams.set('google', outcome)
    if (from) url.searchParams.set('from', from)
    reply.clearCookie(GOOGLE_OAUTH_COOKIE, { path: COOKIE_PATH })
    reply.redirect(url.toString(), 302)
  }

  fastify.get('/providers', async () => ({ google: google !== undefined }))

  fastify.get('/google/start', async (request: FastifyRequest<{ Querystring: { intent?: string; from?: string } }>, reply: FastifyReply) => {
    if (!google) {
      backToApp(reply, 'unavailable')
      return
    }
    const intent = request.query.intent === 'pro' ? 'pro' : 'client'
    const transaction = newTransaction(intent, safeReturnPath(request.query.from))
    reply.setCookie(GOOGLE_OAUTH_COOKIE, encodeTransaction(transaction), {
      httpOnly: true,
      secure: true,
      // Lax, not Strict: the callback is a top-level navigation coming from accounts.google.com,
      // and a Strict cookie would not be sent with it.
      sameSite: 'lax',
      signed: true,
      path: COOKIE_PATH,
      maxAge: GOOGLE_OAUTH_TTL_SECONDS,
    })
    reply.redirect(
      authorizationUrl({
        clientId: google.config.clientId,
        redirectUri: google.config.signInRedirectUri,
        scope: SIGN_IN_SCOPE,
        state: transaction.state,
        nonce: transaction.nonce,
        codeChallenge: pkceChallenge(transaction.verifier),
        prompt: 'select_account',
      }),
      302,
    )
  })

  fastify.get(
    '/google/callback',
    async (request: FastifyRequest<{ Querystring: { code?: string; state?: string; error?: string } }>, reply: FastifyReply) => {
      if (!google) {
        backToApp(reply, 'unavailable')
        return
      }

      const raw = request.cookies[GOOGLE_OAUTH_COOKIE]
      const unsigned = raw ? request.unsignCookie(raw) : undefined
      const transaction: GoogleTransaction | undefined = unsigned?.valid && unsigned.value ? decodeTransaction(unsigned.value) : undefined
      const { code, state, error } = request.query

      // No transaction, or a state that is not the one this browser was given: this callback was
      // not started here (an expired attempt, another tab, or a forged link). Nothing is exchanged.
      // A calendar connection is its own flow with its own cookie; never a sign-in.
      if (!transaction || transaction.intent === 'calendar' || typeof state !== 'string' || !sameSecret(state, transaction.state)) {
        request.log.warn({ google: 'state_mismatch' }, 'refused a Google callback that this browser did not start')
        backToApp(reply, 'failed')
        return
      }
      // The person closed or refused Google's consent screen.
      if (error || typeof code !== 'string' || code.length === 0) {
        backToApp(reply, 'cancelled', transaction.from)
        return
      }

      let outcome
      try {
        const tokens = await google.client.exchangeCode(code, transaction.verifier, google.config.signInRedirectUri)
        if (!tokens.idToken) throw new Error('no id_token in the token response')
        const identity = await google.client.verifyIdToken(tokens.idToken, transaction.nonce)
        outcome = await resolveGoogleSignIn(db, identity, transaction.intent === 'pro' ? 'pro' : 'client')
      } catch (err) {
        // The stage only, never the error's payload.
        request.log.warn({ google: 'exchange_failed', stage: (err as { stage?: string }).stage ?? 'unknown' }, 'Google sign-in failed')
        backToApp(reply, 'failed', transaction.from)
        return
      }

      if (outcome.kind === 'refused') {
        request.log.info({ google: 'refused', reason: outcome.reason }, 'Google sign-in refused')
        backToApp(reply, outcome.reason, transaction.from)
        return
      }

      await createSession(db, outcome.userId, reply, { userAgent: request.headers['user-agent'], ip: request.ip })
      backToApp(reply, outcome.next, transaction.from)
    },
  )
}

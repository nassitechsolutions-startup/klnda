import type { FastifyInstance, FastifyPluginOptions, FastifyReply, FastifyRequest } from 'fastify'
import { z } from 'zod'
import type { Queryable } from '../db.js'
import { Errors } from '../lib/errors.js'
import type { GoogleCalendarConfig, GoogleOAuthConfig } from '../lib/google/config.js'
import { CalendarSync, queueCalendarSync, sealContext } from '../lib/google/calendarSync.js'
import { authorizationUrl, pkceChallenge } from '../lib/google/oauth.js'
import { decodeTransaction, encodeTransaction, GOOGLE_OAUTH_TTL_SECONDS, newTransaction } from '../lib/google/transaction.js'
import { requirePro, requireWritable } from '../lib/proAuth.js'
import { sameSecret } from '../lib/tokens.js'

export interface CalendarFeature {
  oauth: GoogleOAuthConfig
  calendar: GoogleCalendarConfig
  sync: CalendarSync
}

interface ProCalendarRoutesOptions extends FastifyPluginOptions {
  db: Queryable
  /** Undefined when the calendar sync is not configured: the panel then stays hidden (404). */
  feature: CalendarFeature | undefined
  appUrl: string
}

/**
 * The narrowest scopes that do the job (§8.5, §18.11):
 * - calendar.calendarlist.readonly: list the calendars so the owner picks ONE;
 * - calendar.events.owned: create, change, delete and read events, only on calendars the person
 *   owns. Not `calendar` or `calendar.events`, which reach every calendar the account can see.
 * `openid email` only to show which Google account is linked.
 */
export const CALENDAR_SCOPES = [
  'openid',
  'email',
  'https://www.googleapis.com/auth/calendar.calendarlist.readonly',
  'https://www.googleapis.com/auth/calendar.events.owned',
]
const REQUIRED_SCOPES = CALENDAR_SCOPES.slice(2)

const CALENDAR_COOKIE = 'klnda_google_calendar'
const COOKIE_PATH = '/api/pro/calendar'

const chooseBodySchema = z.object({ calendarId: z.string().min(1).max(1024) })

/**
 * Espace pro › Profil › Google Calendar (§8.5, §16):
 *
 *   GET    /api/pro/calendar            state of the sync for the panel
 *   GET    /api/pro/calendar/connect    { authorizationUrl } to start the consent
 *   GET    /api/pro/calendar/callback   Google's return: stores sealed tokens, then ?calendar=choose
 *   GET    /api/pro/calendar/calendars  the owner's own calendars, to pick one
 *   PUT    /api/pro/calendar            { calendarId }: links that calendar and turns the sync on
 *   DELETE /api/pro/calendar            disconnect: revoke at Google, forget the tokens
 */
export async function proCalendarRoutes(fastify: FastifyInstance, opts: ProCalendarRoutesOptions) {
  const { db, feature, appUrl } = opts

  function requireFeature(): CalendarFeature {
    if (!feature) throw Errors.notFound()
    return feature
  }

  function backToProfile(reply: FastifyReply, outcome: string): void {
    const url = new URL('/pro/profil', appUrl)
    url.searchParams.set('calendar', outcome)
    reply.clearCookie(CALENDAR_COOKIE, { path: COOKIE_PATH })
    reply.redirect(url.toString(), 302)
  }

  fastify.get('/calendar', async (request: FastifyRequest) => {
    const { sync } = requireFeature()
    const { business } = await requirePro(db, request)
    const integration = await sync.loadIntegration(business.id)
    return {
      state: integration?.status === 'on' || integration?.status === 'error' ? integration.status : 'off',
      accountEmail: integration?.google_account_email ?? null,
      calendarName: integration?.calendar_name ?? null,
      // Consent given, calendar not picked yet: the panel shows the choice.
      needsCalendarChoice: Boolean(integration && integration.status === 'off' && integration.refresh_token_enc && !integration.calendar_id),
    }
  })

  fastify.get('/calendar/connect', async (request: FastifyRequest, reply: FastifyReply) => {
    const { oauth, calendar } = requireFeature()
    const { business } = await requirePro(db, request)
    requireWritable(business)
    const transaction = newTransaction('calendar', undefined, Date.now(), business.id)
    reply.setCookie(CALENDAR_COOKIE, encodeTransaction(transaction), {
      httpOnly: true,
      secure: true,
      sameSite: 'lax',
      signed: true,
      path: COOKIE_PATH,
      maxAge: GOOGLE_OAUTH_TTL_SECONDS,
    })
    return {
      authorizationUrl: authorizationUrl({
        clientId: oauth.clientId,
        redirectUri: calendar.redirectUri,
        scope: CALENDAR_SCOPES.join(' '),
        state: transaction.state,
        nonce: transaction.nonce,
        codeChallenge: pkceChallenge(transaction.verifier),
        // A refresh token is needed to sync while the owner is away; Google only issues one with
        // offline access, and reliably only on an explicit consent.
        accessType: 'offline',
        prompt: 'consent',
      }),
    }
  })

  fastify.get(
    '/calendar/callback',
    async (request: FastifyRequest<{ Querystring: { code?: string; state?: string; error?: string; scope?: string } }>, reply: FastifyReply) => {
      if (!feature) {
        backToProfile(reply, 'unavailable')
        return
      }
      const { sync, calendar } = feature
      // The same signed-in owner who started it: the session decides whose business this is. This is
      // a browser navigation, so a missing or expired session goes back to the app (which asks to
      // sign in) rather than to a raw JSON error; nothing is connected either way.
      let business
      try {
        business = (await requirePro(db, request)).business
      } catch {
        backToProfile(reply, 'failed')
        return
      }

      const raw = request.cookies[CALENDAR_COOKIE]
      const unsigned = raw ? request.unsignCookie(raw) : undefined
      const transaction = unsigned?.valid && unsigned.value ? decodeTransaction(unsigned.value) : undefined
      const { code, state, error } = request.query
      if (
        !transaction ||
        transaction.intent !== 'calendar' ||
        transaction.businessId !== business.id ||
        typeof state !== 'string' ||
        !sameSecret(state, transaction.state)
      ) {
        request.log.warn({ calendar: 'state_mismatch' }, 'refused a calendar callback that this browser did not start')
        backToProfile(reply, 'failed')
        return
      }
      if (error || typeof code !== 'string' || code.length === 0) {
        backToProfile(reply, 'cancelled')
        return
      }

      let tokens
      let email
      try {
        tokens = await sync.tokenClient.exchangeCode(code, transaction.verifier, calendar.redirectUri)
        if (!tokens.idToken) throw new Error('no id_token')
        email = (await sync.tokenClient.verifyIdToken(tokens.idToken, transaction.nonce)).email
      } catch (err) {
        request.log.warn({ calendar: 'exchange_failed', stage: (err as { stage?: string }).stage ?? 'unknown' }, 'calendar consent failed')
        backToProfile(reply, 'failed')
        return
      }

      // Google's consent screen lets the person untick scopes. Without both calendar scopes the
      // sync cannot work, so it is refused rather than half-connected.
      const granted = new Set(tokens.scope.split(/\s+/))
      if (!REQUIRED_SCOPES.every((s) => granted.has(s)) || !tokens.refreshToken) {
        backToProfile(reply, 'scopes')
        return
      }

      // A previous connection (another account, another calendar) is ended first, cleanly.
      await sync.disconnect(business.id)
      const created = await db.query<{ id: string }>(
        `INSERT INTO calendar_integrations (business_id, provider, status, google_account_email, scopes)
         VALUES ($1, 'google', 'off', $2, $3) RETURNING id`,
        [business.id, email, [...granted]],
      )
      const id = created.rows[0]?.id as string
      await db.query(
        `UPDATE calendar_integrations SET access_token_enc = $2, refresh_token_enc = $3, token_expires_at = $4 WHERE id = $1`,
        [
          id,
          sync.cipher.encrypt(tokens.accessToken, sealContext(id, 'access')),
          sync.cipher.encrypt(tokens.refreshToken, sealContext(id, 'refresh')),
          new Date(Date.now() + tokens.expiresInSeconds * 1000),
        ],
      )
      backToProfile(reply, 'choose')
    },
  )

  fastify.get('/calendar/calendars', async (request: FastifyRequest) => {
    const { sync } = requireFeature()
    const { business } = await requirePro(db, request)
    const integration = await sync.loadIntegration(business.id)
    if (!integration?.refresh_token_enc) throw Errors.notFound()
    const calendars = await sync.listOwnedCalendars(integration)
    return { calendars: calendars.map((c) => ({ id: c.id, name: c.name, primary: c.primary })) }
  })

  fastify.put('/calendar', async (request: FastifyRequest) => {
    const { sync } = requireFeature()
    const { business } = await requirePro(db, request)
    requireWritable(business)
    const { calendarId } = chooseBodySchema.parse(request.body)
    const integration = await sync.loadIntegration(business.id)
    if (!integration?.refresh_token_enc) throw Errors.notFound()

    // Only a calendar the owner owns, as Google lists it now: the id sent by the browser is a
    // choice among those, never trusted on its own.
    const calendars = await sync.listOwnedCalendars(integration)
    const chosen = calendars.find((c) => c.id === calendarId)
    if (!chosen) throw Errors.validation('calendarId', 'NOT_AN_OWNED_CALENDAR')

    await db.query(
      `UPDATE calendar_integrations SET calendar_id = $2, calendar_name = $3, status = 'on', last_error = NULL, last_error_at = NULL,
              error_notified_at = NULL, updated_at = now()
        WHERE id = $1`,
      [integration.id, chosen.id, chosen.name],
    )
    // §8.5 point 1 applies from now on: confirmed appointments still to come go to the calendar.
    const upcoming = await db.query<{ id: string }>(
      `SELECT id FROM appointments WHERE business_id = $1 AND status = 'CONFIRME' AND starts_at > now()`,
      [business.id],
    )
    await queueCalendarSync(
      db,
      upcoming.rows.map((r) => r.id),
    )
    // First import right away, so the grid reflects the calendar without waiting for the schedule.
    // A failure here is reported by the next pass; the link itself is made.
    const linked = await sync.loadIntegration(business.id)
    if (linked) {
      try {
        await sync.importBusy(linked)
        await sync.ensureWatch(linked)
      } catch (err) {
        await sync.handleFailure(linked, err)
      }
    }
    return { state: 'on', accountEmail: integration.google_account_email, calendarName: chosen.name, needsCalendarChoice: false }
  })

  fastify.delete('/calendar', async (request: FastifyRequest) => {
    const { sync } = requireFeature()
    const { business } = await requirePro(db, request)
    await sync.disconnect(business.id)
    return { state: 'off', accountEmail: null, calendarName: null, needsCalendarChoice: false }
  })
}

/**
 * POST /api/webhooks/google-calendar: Google's "watch" notifications (§8.5). No body; the channel
 * id and the secret token arrive in headers. Always answered 200 quickly so Google does not retry a
 * notification klnda chose to ignore; what it does is decided by CalendarSync.handleNotification.
 */
export async function googleCalendarWebhookRoutes(fastify: FastifyInstance, opts: { feature: CalendarFeature | undefined }) {
  fastify.post('/google-calendar', async (request: FastifyRequest, reply: FastifyReply) => {
    if (!opts.feature) {
      reply.code(404).send({ error: { code: 'NOT_FOUND' } })
      return
    }
    const header = (name: string) => {
      const value = request.headers[name]
      return typeof value === 'string' ? value : undefined
    }
    const accepted = await opts.feature.sync.handleNotification(
      header('x-goog-channel-id'),
      header('x-goog-channel-token'),
      header('x-goog-resource-state'),
    )
    if (!accepted) request.log.warn({ calendar: 'webhook_refused' }, 'ignored a calendar notification that did not authenticate')
    reply.code(200).send({ ok: true })
  })
}

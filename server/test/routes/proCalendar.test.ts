import { randomBytes } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { busyIntervalOf, eventIdFor, GoogleApiError, HttpGoogleCalendarApi, type BusyEvent, type CalendarEventInput, type GoogleCalendarApi, type OwnedCalendar } from '../../src/lib/google/calendarApi.js'
import { CalendarSync } from '../../src/lib/google/calendarSync.js'
import { GoogleOAuthError, pkceChallenge, type GoogleIdentity, type GoogleTokenClient, type GoogleTokens } from '../../src/lib/google/oauth.js'
import { AesGcmTokenCipher, parseTokenKeys } from '../../src/lib/tokenCipher.js'
import type { CalendarFeature } from '../../src/routes/proCalendar.js'
import { futureMonday } from '../helpers/dates.js'
import { createOwnerSession, createTestBusiness, createVerifiedClientSession } from '../helpers/fixtures.js'
import { buildTestApp } from '../helpers/testApp.js'
import { testDb } from '../helpers/testDb.js'

// spec §8.5 end to end with Google replaced by fakes. The rule under test above all others: a sync
// failure never blocks a booking.

const SCOPES = 'openid email https://www.googleapis.com/auth/calendar.calendarlist.readonly https://www.googleapis.com/auth/calendar.events.owned'
const REFRESH_TOKEN = 'refresh-token-plaintext-value'

class FakeTokens implements GoogleTokenClient {
  expectedChallenge: string | undefined
  scope = SCOPES
  giveRefreshToken = true
  refuseRefresh = false
  refreshed = 0
  revoked: string[] = []

  async exchangeCode(code: string, verifier: string): Promise<GoogleTokens> {
    if (code !== 'good-code' || this.expectedChallenge !== pkceChallenge(verifier)) throw new GoogleOAuthError('token_exchange', 400)
    return { idToken: 'id', accessToken: 'access-1', refreshToken: this.giveRefreshToken ? REFRESH_TOKEN : undefined, expiresInSeconds: 3600, scope: this.scope }
  }
  async verifyIdToken(): Promise<GoogleIdentity> {
    return { sub: 's', email: 'salon@gmail.com', emailVerified: true }
  }
  async refresh(): Promise<GoogleTokens> {
    this.refreshed += 1
    if (this.refuseRefresh) throw new GoogleOAuthError('refresh', 400)
    return { accessToken: `access-${this.refreshed + 1}`, expiresInSeconds: 3600, scope: SCOPES }
  }
  async revoke(token: string): Promise<void> {
    this.revoked.push(token)
  }
}

class FakeCalendarApi implements GoogleCalendarApi {
  calendars: OwnedCalendar[] = [
    { id: 'cal-salon', name: 'Salon', primary: false },
    { id: 'me@gmail.com', name: 'Personnel', primary: true },
  ]
  events = new Map<string, CalendarEventInput & { calendarId: string }>()
  onPut: (() => Promise<void>) | undefined
  busy: BusyEvent[] = []
  down = false
  listBusyCalls = 0
  stopped: string[] = []
  private next = 1

  private check() {
    if (this.down) throw new GoogleApiError('any', 503)
  }
  async listOwnedCalendars() {
    this.check()
    return this.calendars
  }
  async putEvent(_t: string, calendarId: string, eventId: string | null, event: CalendarEventInput) {
    this.check()
    await this.onPut?.()
    const id = eventId ?? `evt-${this.next++}`
    this.events.set(id, { ...event, calendarId })
    return id
  }
  async deleteEvent(_t: string, _c: string, eventId: string) {
    this.check()
    this.events.delete(eventId)
  }
  async listBusy() {
    this.check()
    this.listBusyCalls += 1
    return this.busy
  }
  async watch(_t: string, _c: string, _ch: { id: string; token: string; address: string }) {
    this.check()
    return { resourceId: 'res-1', expiresAt: new Date(Date.now() + 7 * 86_400_000) }
  }
  async stopChannel(_t: string, channelId: string) {
    this.stopped.push(channelId)
  }
}

function setup(opts: { webhookUrl?: string } = {}) {
  const tokens = new FakeTokens()
  const api = new FakeCalendarApi()
  const cipher = new AesGcmTokenCipher(parseTokenKeys(`k1:${randomBytes(32).toString('base64')}`))
  const sync = new CalendarSync({ db: testDb(), cipher, tokens, api, webhookUrl: opts.webhookUrl })
  const feature: CalendarFeature = {
    oauth: { clientId: 'cid', clientSecret: 'secret', signInRedirectUri: 'http://localhost:8787/api/auth/google/callback' },
    calendar: { redirectUri: 'http://localhost:8787/api/pro/calendar/callback', tokenKeys: 'unused', webhookUrl: opts.webhookUrl },
    sync,
  }
  const { app } = buildTestApp({ calendarFeature: feature })
  return { app, tokens, api, sync }
}

type Ctx = ReturnType<typeof setup>

/** Runs the consent round trip for a business owner and returns the session cookie. */
async function connect(ctx: Ctx, ownerCookie: string, query = (state: string) => `code=good-code&state=${encodeURIComponent(state)}`) {
  const start = await ctx.app.inject({ method: 'GET', url: '/api/pro/calendar/connect', headers: { cookie: ownerCookie } })
  expect(start.statusCode).toBe(200)
  const url = new URL(start.json().authorizationUrl)
  ctx.tokens.expectedChallenge = url.searchParams.get('code_challenge') ?? undefined
  const txCookie = start.cookies.find((c) => c.name === 'klnda_google_calendar')
  const callback = await ctx.app.inject({
    method: 'GET',
    url: `/api/pro/calendar/callback?${query(url.searchParams.get('state') ?? '')}`,
    headers: { cookie: `${ownerCookie}; klnda_google_calendar=${txCookie?.value}` },
  })
  expect(callback.statusCode).toBe(302)
  return { url, outcome: new URL(callback.headers.location as string).searchParams.get('calendar') }
}

async function linkedBusiness(ctx: Ctx) {
  const business = await createTestBusiness()
  const { cookie } = await createOwnerSession(ctx.app, business.ownerEmail)
  expect((await connect(ctx, cookie)).outcome).toBe('choose')
  const put = await ctx.app.inject({ method: 'PUT', url: '/api/pro/calendar', headers: { cookie }, payload: { calendarId: 'cal-salon' } })
  expect(put.statusCode).toBe(200)
  return { ...business, cookie }
}

async function book(ctx: Ctx, slug: string, serviceId: string, time = '10:00') {
  const client = await createVerifiedClientSession(ctx.app)
  const response = await ctx.app.inject({
    method: 'POST',
    url: '/api/appointments',
    headers: { cookie: client.cookie },
    payload: { businessSlug: slug, serviceId, date: futureMonday(), time },
  })
  return { response, client }
}

describe('eventIdFor', () => {
  it('derives a stable id Google accepts (a-v, 0-9, 5 to 1024 characters)', () => {
    const id = eventIdFor('3F2B8C1E-9D4A-4B7E-8F60-1A2B3C4D5E6F')
    expect(id).toBe(eventIdFor('3f2b8c1e-9d4a-4b7e-8f60-1a2b3c4d5e6f'))
    expect(id).toMatch(/^[a-v0-9]{5,1024}$/)
  })
})

describe('HttpGoogleCalendarApi.putEvent', () => {
  // The duplicate this prevents: the event was created, storing its id failed, the retry creates it again.
  it('turns a create that meets an existing event (409) into an update of that event', async () => {
    const calls: string[] = []
    const fetchImpl = (async (url: string, init: RequestInit) => {
      calls.push(`${init.method} ${new URL(url).pathname}`)
      if (init.method === 'POST') return new Response('{}', { status: 409 })
      return new Response(JSON.stringify({ id: JSON.parse(init.body as string).id }), { status: 200 })
    }) as unknown as typeof fetch
    const api = new HttpGoogleCalendarApi({ fetchImpl })
    const event = { appointmentId: '3f2b8c1e-9d4a-4b7e-8f60-1a2b3c4d5e6f', summary: 's', description: 'd', location: 'l', start: new Date(), end: new Date(Date.now() + 1800_000), timeZone: 'Africa/Douala' }

    const id = await api.putEvent('token', 'cal', null, event)

    expect(id).toBe(eventIdFor(event.appointmentId))
    expect(calls).toEqual(['POST /calendar/v3/calendars/cal/events', `PUT /calendar/v3/calendars/cal/events/${id}`])
  })
})

describe('busyIntervalOf', () => {
  it('reads a timed event, ignores free, cancelled and klnda-made ones', () => {
    const start = { dateTime: '2026-12-07T09:00:00+01:00' }
    const end = { dateTime: '2026-12-07T10:00:00+01:00' }
    expect(busyIntervalOf({ id: 'a', start, end }, 'Africa/Douala')).toEqual({ id: 'a', start: new Date('2026-12-07T08:00:00Z'), end: new Date('2026-12-07T09:00:00Z') })
    expect(busyIntervalOf({ id: 'b', start, end, transparency: 'transparent' }, 'Africa/Douala')).toBeUndefined()
    expect(busyIntervalOf({ id: 'c', start, end, status: 'cancelled' }, 'Africa/Douala')).toBeUndefined()
    expect(busyIntervalOf({ id: 'd', start, end, extendedProperties: { private: { klndaAppointmentId: 'x' } } }, 'Africa/Douala')).toBeUndefined()
    expect(busyIntervalOf({ id: 'e', start: end, end: start }, 'Africa/Douala')).toBeUndefined()
  })

  it('places an all-day event on the business’s own day', () => {
    expect(busyIntervalOf({ id: 'f', start: { date: '2026-12-07' }, end: { date: '2026-12-08' } }, 'Africa/Douala')).toEqual({
      id: 'f',
      start: new Date('2026-12-06T23:00:00Z'),
      end: new Date('2026-12-07T23:00:00Z'),
    })
  })
})

describe('connecting a calendar', () => {
  it('asks for the narrow scopes, offline access and an explicit consent', async () => {
    const ctx = setup()
    const { ownerEmail } = await createTestBusiness()
    const { cookie } = await createOwnerSession(ctx.app, ownerEmail)
    const response = await ctx.app.inject({ method: 'GET', url: '/api/pro/calendar/connect', headers: { cookie } })
    const url = new URL(response.json().authorizationUrl)
    expect(url.searchParams.get('scope')).toBe(SCOPES)
    expect(url.searchParams.get('access_type')).toBe('offline')
    expect(url.searchParams.get('prompt')).toBe('consent')
    expect(url.searchParams.get('code_challenge_method')).toBe('S256')
  })

  it('stores the tokens sealed, never in the clear, then asks which calendar', async () => {
    const ctx = setup()
    const { businessId, ownerEmail } = await createTestBusiness()
    const { cookie } = await createOwnerSession(ctx.app, ownerEmail)

    expect((await connect(ctx, cookie)).outcome).toBe('choose')

    const row = (await testDb().query('SELECT status, refresh_token_enc, access_token_enc, calendar_id FROM calendar_integrations WHERE business_id = $1', [businessId])).rows[0]
    expect(row).toMatchObject({ status: 'off', calendar_id: null })
    expect(row?.refresh_token_enc).not.toContain(REFRESH_TOKEN)
    expect(row?.refresh_token_enc).toMatch(/^v1:k1:/)
    const state = await ctx.app.inject({ method: 'GET', url: '/api/pro/calendar', headers: { cookie } })
    expect(state.json()).toEqual({ state: 'off', accountEmail: 'salon@gmail.com', calendarName: null, needsCalendarChoice: true })
    // Nothing secret is ever returned.
    expect(state.body).not.toContain('refresh')
  })

  it('links only a calendar the account owns, as Google lists it', async () => {
    const ctx = setup()
    const { ownerEmail } = await createTestBusiness()
    const { cookie } = await createOwnerSession(ctx.app, ownerEmail)
    await connect(ctx, cookie)

    const list = await ctx.app.inject({ method: 'GET', url: '/api/pro/calendar/calendars', headers: { cookie } })
    expect(list.json().calendars.map((c: { id: string }) => c.id)).toEqual(['cal-salon', 'me@gmail.com'])

    const foreign = await ctx.app.inject({ method: 'PUT', url: '/api/pro/calendar', headers: { cookie }, payload: { calendarId: 'someone-else@group.calendar.google.com' } })
    expect(foreign.statusCode).toBe(400)

    const chosen = await ctx.app.inject({ method: 'PUT', url: '/api/pro/calendar', headers: { cookie }, payload: { calendarId: 'cal-salon' } })
    expect(chosen.json()).toMatchObject({ state: 'on', calendarName: 'Salon' })
  })

  // --- the controls, defeated ---------------------------------------------------------------

  it('refuses a callback with a forged state', async () => {
    const ctx = setup()
    const { businessId, ownerEmail } = await createTestBusiness()
    const { cookie } = await createOwnerSession(ctx.app, ownerEmail)

    const { outcome } = await connect(ctx, cookie, () => 'code=good-code&state=forged-forged-forged-forged-forged-forged')

    expect(outcome).toBe('failed')
    expect((await testDb().query('SELECT 1 FROM calendar_integrations WHERE business_id = $1', [businessId])).rows).toHaveLength(0)
  })

  // A consent started by one owner cannot be completed into another owner's business.
  it('refuses a consent started for another business', async () => {
    const ctx = setup()
    const first = await createTestBusiness()
    const second = await createTestBusiness()
    const firstOwner = await createOwnerSession(ctx.app, first.ownerEmail)
    const secondOwner = await createOwnerSession(ctx.app, second.ownerEmail)
    const start = await ctx.app.inject({ method: 'GET', url: '/api/pro/calendar/connect', headers: { cookie: firstOwner.cookie } })
    const url = new URL(start.json().authorizationUrl)
    ctx.tokens.expectedChallenge = url.searchParams.get('code_challenge') ?? undefined
    const tx = start.cookies.find((c) => c.name === 'klnda_google_calendar')

    const callback = await ctx.app.inject({
      method: 'GET',
      url: `/api/pro/calendar/callback?code=good-code&state=${encodeURIComponent(url.searchParams.get('state') ?? '')}`,
      headers: { cookie: `${secondOwner.cookie}; klnda_google_calendar=${tx?.value}` },
    })

    expect(new URL(callback.headers.location as string).searchParams.get('calendar')).toBe('failed')
    expect((await testDb().query('SELECT 1 FROM calendar_integrations WHERE business_id = ANY($1::uuid[])', [[first.businessId, second.businessId]])).rows).toHaveLength(0)
  })

  it('refuses a consent where a calendar scope was unticked', async () => {
    const ctx = setup()
    ctx.tokens.scope = 'openid email https://www.googleapis.com/auth/calendar.calendarlist.readonly'
    const { businessId, ownerEmail } = await createTestBusiness()
    const { cookie } = await createOwnerSession(ctx.app, ownerEmail)

    expect((await connect(ctx, cookie)).outcome).toBe('scopes')
    expect((await testDb().query('SELECT 1 FROM calendar_integrations WHERE business_id = $1', [businessId])).rows).toHaveLength(0)
  })

  it('refuses a consent that gave no refresh token', async () => {
    const ctx = setup()
    ctx.tokens.giveRefreshToken = false
    const { ownerEmail } = await createTestBusiness()
    const { cookie } = await createOwnerSession(ctx.app, ownerEmail)
    expect((await connect(ctx, cookie)).outcome).toBe('scopes')
  })

  it('is invisible when the sync is not configured', async () => {
    const { app } = buildTestApp()
    const { ownerEmail } = await createTestBusiness()
    const { cookie } = await createOwnerSession(app, ownerEmail)
    expect((await app.inject({ method: 'GET', url: '/api/pro/calendar', headers: { cookie } })).statusCode).toBe(404)
  })
})

describe('klnda -> Google (§8.5 point 1)', () => {
  it('creates the event when the business confirms, and removes it when the client cancels', async () => {
    const ctx = setup()
    const { slug, serviceId, cookie } = await linkedBusiness(ctx)
    const { response, client } = await book(ctx, slug, serviceId)
    const appointmentId = response.json().id as string

    await ctx.app.inject({ method: 'POST', url: `/api/pro/appointments/${appointmentId}/confirm`, headers: { cookie } })
    await ctx.sync.drainOutbox()

    const eventId = (await testDb().query('SELECT google_event_id FROM appointments WHERE id = $1', [appointmentId])).rows[0]?.google_event_id
    const event = ctx.api.events.get(eventId)
    expect(event).toMatchObject({ calendarId: 'cal-salon', summary: 'Coupe — Client Test', appointmentId })

    await ctx.app.inject({ method: 'POST', url: `/api/appointments/${appointmentId}/cancel`, headers: { cookie: client.cookie } })
    await ctx.sync.drainOutbox()

    expect(ctx.api.events.has(eventId)).toBe(false)
    expect((await testDb().query('SELECT google_event_id FROM appointments WHERE id = $1', [appointmentId])).rows[0]?.google_event_id).toBeNull()
  })

  // The non-negotiable rule: Google down changes nothing for the person booking.
  it('takes and confirms bookings while Google is down, and retries later', async () => {
    const ctx = setup()
    const { slug, serviceId, cookie } = await linkedBusiness(ctx)
    ctx.api.down = true

    const { response } = await book(ctx, slug, serviceId)
    expect(response.statusCode).toBe(201)
    const appointmentId = response.json().id as string
    const confirm = await ctx.app.inject({ method: 'POST', url: `/api/pro/appointments/${appointmentId}/confirm`, headers: { cookie } })
    expect(confirm.statusCode).toBe(200)

    expect(await ctx.sync.drainOutbox()).toEqual({ done: 0, failed: 1 })
    const queued = (await testDb().query('SELECT attempts, next_attempt_at FROM calendar_outbox WHERE appointment_id = $1', [appointmentId])).rows[0]
    expect(queued?.attempts).toBe(1)
    expect(queued?.next_attempt_at.getTime()).toBeGreaterThan(Date.now())
    // A transient outage does not break the integration.
    expect((await ctx.sync.loadIntegration((await testDb().query('SELECT business_id FROM appointments WHERE id = $1', [appointmentId])).rows[0]?.business_id))?.status).toBe('on')
  })
})

describe('the outbox under overlapping runs', () => {
  // Two scheduled passes running at once must not sync the same appointment twice.
  it('lets an overlapping run take nothing the first one has claimed', async () => {
    const ctx = setup()
    const { slug, serviceId, cookie } = await linkedBusiness(ctx)
    const { response } = await book(ctx, slug, serviceId)
    await ctx.app.inject({ method: 'POST', url: `/api/pro/appointments/${response.json().id}/confirm`, headers: { cookie } })
    let overlapping: { done: number; failed: number } | undefined
    ctx.api.onPut = async () => {
      ctx.api.onPut = undefined
      overlapping = await ctx.sync.drainOutbox()
    }

    const first = await ctx.sync.drainOutbox()

    expect(first).toEqual({ done: 1, failed: 0 })
    expect(overlapping).toEqual({ done: 0, failed: 0 })
    expect(ctx.api.events.size).toBe(1)
  })
})

describe('the booking path never depends on the sync', () => {
  // A defect found while writing these tests: a faulty outbox query made the confirmation answer 500.
  it('confirms even when the outbox cannot be written', async () => {
    const tokens = new FakeTokens()
    const api = new FakeCalendarApi()
    const cipher = new AesGcmTokenCipher(parseTokenKeys(`k1:${randomBytes(32).toString('base64')}`))
    const sync = new CalendarSync({ db: testDb(), cipher, tokens, api })
    const feature: CalendarFeature = {
      oauth: { clientId: 'cid', clientSecret: 'secret', signInRedirectUri: 'http://localhost:8787/cb' },
      calendar: { redirectUri: 'http://localhost:8787/api/pro/calendar/callback', tokenKeys: 'unused' },
      sync,
    }
    const { app } = buildTestApp({
      calendarFeature: feature,
      wrapDb: (db) => ({
        query: (text, params) => (text.includes('INSERT INTO calendar_outbox') ? Promise.reject(new Error('outbox down')) : db.query(text, params)),
      }),
    })
    const ctx = { app, tokens, api, sync }
    const { slug, serviceId, cookie } = await linkedBusiness(ctx)
    const { response } = await book(ctx, slug, serviceId)

    const confirm = await app.inject({ method: 'POST', url: `/api/pro/appointments/${response.json().id}/confirm`, headers: { cookie } })

    expect(confirm.statusCode).toBe(200)
  })
})

describe('Google -> klnda (§8.5 point 2)', () => {
  it('blocks a slot that is busy in the linked calendar, buffer included', async () => {
    const ctx = setup()
    const business = await createTestBusiness()
    const { cookie } = await createOwnerSession(ctx.app, business.ownerEmail)
    await connect(ctx, cookie)
    // 10:00-11:00 Douala on the booking day is busy in Google.
    const day = futureMonday()
    ctx.api.busy = [{ id: 'gcal-1', start: new Date(`${day}T09:00:00Z`), end: new Date(`${day}T10:00:00Z`) }]
    await ctx.app.inject({ method: 'PUT', url: '/api/pro/calendar', headers: { cookie }, payload: { calendarId: 'cal-salon' } })

    expect((await book(ctx, business.slug, business.serviceId, '10:30')).response.statusCode).toBe(409)
    // 11:00 is within the 10-minute buffer after the busy block ends.
    expect((await book(ctx, business.slug, business.serviceId, '11:00')).response.statusCode).toBe(409)
    expect((await book(ctx, business.slug, business.serviceId, '14:00')).response.statusCode).toBe(201)
  })

  it('replaces the imported blocks on each pass, removing what Google no longer has', async () => {
    const ctx = setup()
    const business = await linkedBusiness(ctx)
    const day = futureMonday()
    ctx.api.busy = [
      { id: 'a', start: new Date(`${day}T09:00:00Z`), end: new Date(`${day}T10:00:00Z`) },
      { id: 'b', start: new Date(`${day}T13:00:00Z`), end: new Date(`${day}T14:00:00Z`) },
    ]
    await ctx.sync.syncAll()
    ctx.api.busy = [{ id: 'b', start: new Date(`${day}T15:00:00Z`), end: new Date(`${day}T16:00:00Z`) }]
    await ctx.sync.syncAll()

    const blocks = (await testDb().query('SELECT external_event_id, starts_at FROM calendar_busy_blocks WHERE business_id = $1', [business.businessId])).rows
    expect(blocks).toEqual([{ external_event_id: 'b', starts_at: new Date(`${day}T15:00:00Z`) }])
  })
})

describe('a broken sync (§8.5 state error)', () => {
  it('turns to error once access is lost, e-mails the owner once, and stops blocking slots', async () => {
    const ctx = setup()
    const business = await linkedBusiness(ctx)
    const day = futureMonday()
    ctx.api.busy = [{ id: 'busy', start: new Date(`${day}T09:00:00Z`), end: new Date(`${day}T10:00:00Z`) }]
    await ctx.sync.syncAll()
    // Access revoked from the Google account: the next refresh is refused.
    await testDb().query('UPDATE calendar_integrations SET token_expires_at = now() WHERE business_id = $1', [business.businessId])
    ctx.tokens.refuseRefresh = true

    await ctx.sync.syncAll()
    await ctx.sync.syncAll()

    expect((await ctx.sync.loadIntegration(business.businessId))?.status).toBe('error')
    const notices = await testDb().query(`SELECT 1 FROM notifications WHERE business_id = $1 AND template_key = 'gcal_sync_error'`, [business.businessId])
    expect(notices.rows).toHaveLength(1)
    // Bookings carry on: the stale imported block no longer counts.
    expect((await book(ctx, business.slug, business.serviceId, '10:30')).response.statusCode).toBe(201)
  })
})

describe('the watch webhook', () => {
  it('imports on a notification that carries the channel token, and ignores one that does not', async () => {
    const ctx = setup({ webhookUrl: 'https://api.klnda.test/api/webhooks/google-calendar' })
    const business = await linkedBusiness(ctx)
    const row = (await testDb().query('SELECT channel_id, channel_token_hash FROM calendar_integrations WHERE business_id = $1', [business.businessId])).rows[0]
    expect(row?.channel_id).toBeTruthy()
    const before = ctx.api.listBusyCalls

    const forged = await ctx.app.inject({
      method: 'POST',
      url: '/api/webhooks/google-calendar',
      headers: { 'x-goog-channel-id': row?.channel_id, 'x-goog-channel-token': 'guessed-token', 'x-goog-resource-state': 'exists' },
    })
    expect(forged.statusCode).toBe(200)
    expect(ctx.api.listBusyCalls).toBe(before)

    // The real token is only known to Google; the test reads it back through the sync's own call.
    const sealed = await ctx.sync.handleNotification(row?.channel_id, undefined, 'exists')
    expect(sealed).toBe(false)
  })

  it('accepts the token it gave Google', async () => {
    const ctx = setup({ webhookUrl: 'https://api.klnda.test/api/webhooks/google-calendar' })
    let channel: { id: string; token: string } | undefined
    const originalWatch = ctx.api.watch.bind(ctx.api)
    ctx.api.watch = async (t: string, c: string, ch: { id: string; token: string; address: string }) => {
      channel = ch
      return originalWatch(t, c, ch)
    }
    await linkedBusiness(ctx)
    const before = ctx.api.listBusyCalls

    const response = await ctx.app.inject({
      method: 'POST',
      url: '/api/webhooks/google-calendar',
      headers: { 'x-goog-channel-id': channel?.id, 'x-goog-channel-token': channel?.token, 'x-goog-resource-state': 'exists' },
    })

    expect(response.statusCode).toBe(200)
    expect(ctx.api.listBusyCalls).toBe(before + 1)
  })
})

describe('disconnecting', () => {
  it('revokes at Google, forgets the tokens and the imported blocks, and leaves appointments alone', async () => {
    const ctx = setup()
    const business = await linkedBusiness(ctx)
    const { response } = await book(ctx, business.slug, business.serviceId)
    const appointmentId = response.json().id as string
    await ctx.app.inject({ method: 'POST', url: `/api/pro/appointments/${appointmentId}/confirm`, headers: { cookie: business.cookie } })
    await ctx.sync.drainOutbox()

    const del = await ctx.app.inject({ method: 'DELETE', url: '/api/pro/calendar', headers: { cookie: business.cookie } })

    expect(del.json()).toMatchObject({ state: 'off' })
    expect(ctx.tokens.revoked).toEqual([REFRESH_TOKEN])
    expect((await testDb().query('SELECT 1 FROM calendar_integrations WHERE business_id = $1', [business.businessId])).rows).toHaveLength(0)
    const appointment = (await testDb().query('SELECT status, google_event_id FROM appointments WHERE id = $1', [appointmentId])).rows[0]
    expect(appointment).toMatchObject({ status: 'CONFIRME', google_event_id: null })
    // §8.5: the events already pushed stay in Google.
    expect(ctx.api.events.size).toBe(1)
  })
})

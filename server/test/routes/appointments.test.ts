import { describe, expect, it } from 'vitest'
import { createBusinessOwnerSession, createOwnerSession, createTestBusiness, createVerifiedClientSession, unique } from '../helpers/fixtures.js'
import { testDb } from '../helpers/testDb.js'
import { futureMonday, yesterday } from '../helpers/dates.js'
import { buildTestApp } from '../helpers/testApp.js'

// A Monday three weeks ahead, computed from today so it stays in the future (test/helpers/dates.ts).
const A_MONDAY = futureMonday()

// Inserted directly rather than via the booking API, since these tests need full control over
// status and starts_at (the 24h cancel-window rule in particular) that a real booking flow can't
// express (a fresh booking is always EN_ATTENTE, always in the future by a fixed slot grid).
async function insertAppointmentForClient(params: {
  businessId: string
  serviceId: string
  clientEmail: string
  status?: string
  startsInHours?: number
}): Promise<string> {
  const clientId = (await testDb().query<{ id: string }>('SELECT id FROM users WHERE email = $1', [params.clientEmail])).rows[0]?.id
  if (!clientId) throw new Error('client not found')
  const startsAt = new Date(Date.now() + (params.startsInHours ?? 48) * 3_600_000)
  const endsAt = new Date(startsAt.getTime() + 30 * 60_000)
  const result = await testDb().query<{ id: string }>(
    `INSERT INTO appointments (
       public_ref, business_id, client_user_id, service_id, service_name_snapshot,
       duration_minutes, price_xaf, buffer_minutes, client_name_snapshot, client_phone_snapshot,
       status, starts_at, ends_at
     )
     VALUES ($1, $2, $3, $4, 'Coupe', 30, 5000, 10, 'Client Test', '+237699000000', $5, $6, $7)
     RETURNING id`,
    [`KLN-${unique()}`, params.businessId, clientId, params.serviceId, params.status ?? 'EN_ATTENTE', startsAt, endsAt],
  )
  const id = result.rows[0]?.id
  if (!id) throw new Error('appointment insert returned no row')
  return id
}

describe('POST /api/appointments', () => {
  it('requires a session', async () => {
    const { app } = buildTestApp()
    const { slug, serviceId } = await createTestBusiness()

    const response = await app.inject({
      method: 'POST',
      url: '/api/appointments',
      payload: { businessSlug: slug, serviceId, date: A_MONDAY, time: '10:00' },
    })
    expect(response.statusCode).toBe(401)
  })

  it('rejects a non-client account (booking is a client-only action)', async () => {
    const { app } = buildTestApp()
    const { slug, serviceId } = await createTestBusiness()
    const { cookie, email } = await createVerifiedClientSession(app)
    await testDb().query("UPDATE users SET role = 'business_owner' WHERE email = $1", [email])

    const response = await app.inject({
      method: 'POST',
      url: '/api/appointments',
      headers: { cookie },
      payload: { businessSlug: slug, serviceId, date: A_MONDAY, time: '10:00' },
    })
    expect(response.statusCode).toBe(403)
    expect(response.json()).toEqual({ error: { code: 'FORBIDDEN' } })
  })

  it('creates an EN_ATTENTE request with correct snapshots and an audit event (spec §7.2, §17 #1)', async () => {
    const { app } = buildTestApp()
    const { slug, serviceId } = await createTestBusiness()
    const { cookie, fullName } = await createVerifiedClientSession(app)

    const response = await app.inject({
      method: 'POST',
      url: '/api/appointments',
      headers: { cookie },
      payload: { businessSlug: slug, serviceId, date: A_MONDAY, time: '10:00' },
    })
    expect(response.statusCode).toBe(201)
    const body = response.json()
    expect(body.status).toBe('EN_ATTENTE')
    expect(body.publicRef).toMatch(/^KLN-\d+$/)

    const row = (
      await testDb().query<{
        status: string
        service_name_snapshot: string
        duration_minutes: number
        price_xaf: number
        client_name_snapshot: string
        client_phone_snapshot: string
      }>(
        `SELECT status, service_name_snapshot, duration_minutes, price_xaf, client_name_snapshot, client_phone_snapshot
         FROM appointments WHERE id = $1`,
        [body.id],
      )
    ).rows[0]
    expect(row).toMatchObject({
      status: 'EN_ATTENTE',
      service_name_snapshot: 'Coupe',
      duration_minutes: 30,
      price_xaf: 5000,
      client_name_snapshot: fullName,
    })
    expect(row?.client_phone_snapshot).toMatch(/^\+2376\d{8}$/)

    const events = (
      await testDb().query<{ to_status: string; actor_type: string }>(
        'SELECT to_status, actor_type FROM appointment_events WHERE appointment_id = $1',
        [body.id],
      )
    ).rows
    expect(events).toEqual([{ to_status: 'EN_ATTENTE', actor_type: 'client' }])
  })

  it('rejects a slot already held by another EN_ATTENTE request (spec §7.2 SLOT_TAKEN)', async () => {
    const { app } = buildTestApp()
    const { slug, serviceId } = await createTestBusiness()
    const first = await createVerifiedClientSession(app)
    const second = await createVerifiedClientSession(app)

    const firstBooking = await app.inject({
      method: 'POST',
      url: '/api/appointments',
      headers: { cookie: first.cookie },
      payload: { businessSlug: slug, serviceId, date: A_MONDAY, time: '10:00' },
    })
    expect(firstBooking.statusCode).toBe(201)

    const conflict = await app.inject({
      method: 'POST',
      url: '/api/appointments',
      headers: { cookie: second.cookie },
      payload: { businessSlug: slug, serviceId, date: A_MONDAY, time: '10:00' },
    })
    expect(conflict.statusCode).toBe(409)
    expect(conflict.json()).toEqual({ error: { code: 'SLOT_TAKEN' } })
  })

  it('rejects a slot outside business hours', async () => {
    const { app } = buildTestApp()
    const { slug, serviceId } = await createTestBusiness()
    const { cookie } = await createVerifiedClientSession(app)

    const response = await app.inject({
      method: 'POST',
      url: '/api/appointments',
      headers: { cookie },
      payload: { businessSlug: slug, serviceId, date: A_MONDAY, time: '20:00' },
    })
    expect(response.statusCode).toBe(409)
    expect(response.json()).toEqual({ error: { code: 'SLOT_TAKEN' } })
  })

  // The defect: a slot that had already started was offered and accepted. Yesterday's 10:00 is
  // inside opening hours and free, so only "it is in the past" can refuse it.
  it('refuses a slot that has already started', async () => {
    const { app } = buildTestApp()
    const { slug, serviceId } = await createTestBusiness()
    const { cookie } = await createVerifiedClientSession(app)

    const response = await app.inject({
      method: 'POST',
      url: '/api/appointments',
      headers: { cookie },
      payload: { businessSlug: slug, serviceId, date: yesterday(), time: '10:00' },
    })
    expect(response.statusCode).toBe(409)
    expect(response.json()).toEqual({ error: { code: 'SLOT_TAKEN' } })
  })

  it('404s for an unbookable business (spec §9.7)', async () => {
    const { app } = buildTestApp()
    const { slug, serviceId } = await createTestBusiness({ subscriptionStatus: 'COUPE' })
    const { cookie } = await createVerifiedClientSession(app)

    const response = await app.inject({
      method: 'POST',
      url: '/api/appointments',
      headers: { cookie },
      payload: { businessSlug: slug, serviceId, date: A_MONDAY, time: '10:00' },
    })
    expect(response.statusCode).toBe(404)
  })

  it('rejects a suspended client account (spec §17 #41)', async () => {
    const { app } = buildTestApp()
    const { slug, serviceId } = await createTestBusiness()
    const { cookie, email } = await createVerifiedClientSession(app)
    await testDb().query("UPDATE users SET status = 'suspended' WHERE email = $1", [email])

    const response = await app.inject({
      method: 'POST',
      url: '/api/appointments',
      headers: { cookie },
      payload: { businessSlug: slug, serviceId, date: A_MONDAY, time: '10:00' },
    })
    expect(response.statusCode).toBe(403)
    expect(response.json()).toEqual({ error: { code: 'ACCOUNT_SUSPENDED' } })
  })
})

describe('GET /api/me', () => {
  it('returns 401 without a session', async () => {
    const { app } = buildTestApp()
    const response = await app.inject({ method: 'GET', url: '/api/me' })
    expect(response.statusCode).toBe(401)
  })

  it('returns the current user for a real session', async () => {
    const { app } = buildTestApp()
    const { cookie, fullName } = await createVerifiedClientSession(app)

    const response = await app.inject({ method: 'GET', url: '/api/me', headers: { cookie } })
    expect(response.statusCode).toBe(200)
    expect(response.json()).toMatchObject({ role: 'client', fullName, hasBusiness: false })
  })

  // A business owner whose onboarding was never sent has no business: the site must send them to
  // the onboarding, not to an espace pro where every call answers 404.
  it('says whether a business owner has a business yet', async () => {
    const { app } = buildTestApp()
    const withoutBusiness = await createBusinessOwnerSession(app)
    const { ownerEmail } = await createTestBusiness()
    const withBusiness = await createOwnerSession(app, ownerEmail)

    const before = await app.inject({ method: 'GET', url: '/api/me', headers: { cookie: withoutBusiness.cookie } })
    const after = await app.inject({ method: 'GET', url: '/api/me', headers: { cookie: withBusiness.cookie } })

    expect(before.json()).toMatchObject({ role: 'business_owner', hasBusiness: false, businessBanned: false })
    expect(after.json()).toMatchObject({ role: 'business_owner', hasBusiness: true, businessBanned: false })
  })

  // Review finding: a banned business counted as a business here while every /api/pro route
  // (loadOwnedBusiness) refuses it, so the owner was sent to an espace pro answering 404.
  it('does not count a banned business as one the owner can use, and says it is banned', async () => {
    const { app } = buildTestApp()
    const { ownerEmail, businessId } = await createTestBusiness()
    await testDb().query('UPDATE businesses SET banned_at = now() WHERE id = $1', [businessId])
    const owner = await createOwnerSession(app, ownerEmail)

    const me = await app.inject({ method: 'GET', url: '/api/me', headers: { cookie: owner.cookie } })
    const pro = await app.inject({ method: 'GET', url: '/api/pro/overview', headers: { cookie: owner.cookie } })

    expect(me.json()).toMatchObject({ hasBusiness: false, businessBanned: true })
    expect(pro.statusCode).toBe(404)
  })
})

describe('GET /api/me/appointments', () => {
  // 'constructor' and '__proto__' are truthy on any object: taken for a tab, they put
  // "[object Object]" into the SQL and answered 500. They are not tabs, so the default applies.
  it('treats a tab name inherited from Object as unknown', async () => {
    const { app } = buildTestApp()
    const { cookie } = await createVerifiedClientSession(app)

    for (const tab of ['constructor', '__proto__', 'toString']) {
      const response = await app.inject({ method: 'GET', url: `/api/me/appointments?tab=${tab}`, headers: { cookie } })
      expect(response.statusCode).toBe(200)
    }
  })

  it('requires a session', async () => {
    const { app } = buildTestApp()
    const response = await app.inject({ method: 'GET', url: '/api/me/appointments' })
    expect(response.statusCode).toBe(401)
  })

  it('groups appointments into tabs by status (spec §7.6)', async () => {
    const { app } = buildTestApp()
    const { businessId, serviceId } = await createTestBusiness()
    const { cookie, email } = await createVerifiedClientSession(app)

    // Distinct hour offsets: EN_ATTENTE/CONFIRME/MODIFIE hold their slot (appointments_no_overlap
    // exclusion constraint), so two of them at the exact same starts_at would conflict.
    const statuses = ['EN_ATTENTE', 'CONFIRME', 'MODIFIE', 'TERMINE', 'NO_SHOW', 'ANNULE', 'REFUSE']
    for (const [i, status] of statuses.entries()) {
      await insertAppointmentForClient({ businessId, serviceId, clientEmail: email, status, startsInHours: 48 + i * 2 })
    }

    const upcoming = await app.inject({ method: 'GET', url: '/api/me/appointments?tab=upcoming', headers: { cookie } })
    expect(upcoming.json().appointments.map((a: { status: string }) => a.status).sort()).toEqual(['CONFIRME', 'EN_ATTENTE', 'MODIFIE'])

    const confirmed = await app.inject({ method: 'GET', url: '/api/me/appointments?tab=confirmed', headers: { cookie } })
    expect(confirmed.json().appointments.map((a: { status: string }) => a.status)).toEqual(['CONFIRME'])

    const past = await app.inject({ method: 'GET', url: '/api/me/appointments?tab=past', headers: { cookie } })
    expect(past.json().appointments.map((a: { status: string }) => a.status).sort()).toEqual(['NO_SHOW', 'TERMINE'])

    const cancelled = await app.inject({ method: 'GET', url: '/api/me/appointments?tab=cancelled', headers: { cookie } })
    expect(cancelled.json().appointments.map((a: { status: string }) => a.status).sort()).toEqual(['ANNULE', 'REFUSE'])

    const defaultTab = await app.inject({ method: 'GET', url: '/api/me/appointments', headers: { cookie } })
    expect(defaultTab.json().appointments).toHaveLength(3)
  })

  it('only returns the caller’s own appointments, with business details attached', async () => {
    const { app } = buildTestApp()
    const { businessId, serviceId, slug } = await createTestBusiness()
    const mine = await createVerifiedClientSession(app)
    const someoneElse = await createVerifiedClientSession(app)
    await insertAppointmentForClient({ businessId, serviceId, clientEmail: mine.email, status: 'EN_ATTENTE', startsInHours: 48 })
    await insertAppointmentForClient({ businessId, serviceId, clientEmail: someoneElse.email, status: 'EN_ATTENTE', startsInHours: 72 })

    const response = await app.inject({ method: 'GET', url: '/api/me/appointments', headers: { cookie: mine.cookie } })
    const appointments = response.json().appointments
    expect(appointments).toHaveLength(1)
    expect(appointments[0].business).toMatchObject({ slug, name: 'Test Salon' })
  })
})

describe('POST /api/appointments/:id/cancel', () => {
  it('cancels a pending request with no time restriction (spec §7.1)', async () => {
    const { app } = buildTestApp()
    const { businessId, serviceId } = await createTestBusiness()
    const { cookie, email } = await createVerifiedClientSession(app)
    const id = await insertAppointmentForClient({ businessId, serviceId, clientEmail: email, status: 'EN_ATTENTE', startsInHours: 1 })

    const response = await app.inject({ method: 'POST', url: `/api/appointments/${id}/cancel`, headers: { cookie } })
    expect(response.statusCode).toBe(200)
    expect(response.json()).toEqual({ id, status: 'ANNULE' })
  })

  it('declines a proposal via the same endpoint with no time restriction (spec §7.1)', async () => {
    const { app } = buildTestApp()
    const { businessId, serviceId } = await createTestBusiness()
    const { cookie, email } = await createVerifiedClientSession(app)
    const id = await insertAppointmentForClient({ businessId, serviceId, clientEmail: email, status: 'MODIFIE', startsInHours: 1 })

    const response = await app.inject({ method: 'POST', url: `/api/appointments/${id}/cancel`, headers: { cookie } })
    expect(response.statusCode).toBe(200)
    expect(response.json()).toEqual({ id, status: 'ANNULE' })
  })

  it('cancels a confirmed appointment at least 24h out', async () => {
    const { app } = buildTestApp()
    const { businessId, serviceId } = await createTestBusiness()
    const { cookie, email } = await createVerifiedClientSession(app)
    const id = await insertAppointmentForClient({ businessId, serviceId, clientEmail: email, status: 'CONFIRME', startsInHours: 48 })

    const response = await app.inject({ method: 'POST', url: `/api/appointments/${id}/cancel`, headers: { cookie } })
    expect(response.statusCode).toBe(200)
  })

  it('refuses to cancel a confirmed appointment under 24h (spec §7.6)', async () => {
    const { app } = buildTestApp()
    const { businessId, serviceId } = await createTestBusiness()
    const { cookie, email } = await createVerifiedClientSession(app)
    const id = await insertAppointmentForClient({ businessId, serviceId, clientEmail: email, status: 'CONFIRME', startsInHours: 5 })

    const response = await app.inject({ method: 'POST', url: `/api/appointments/${id}/cancel`, headers: { cookie } })
    expect(response.statusCode).toBe(403)
    expect(response.json()).toEqual({ error: { code: 'CANCEL_WINDOW_CLOSED' } })
  })

  it('refuses to cancel an already-closed appointment', async () => {
    const { app } = buildTestApp()
    const { businessId, serviceId } = await createTestBusiness()
    const { cookie, email } = await createVerifiedClientSession(app)
    const id = await insertAppointmentForClient({ businessId, serviceId, clientEmail: email, status: 'TERMINE' })

    const response = await app.inject({ method: 'POST', url: `/api/appointments/${id}/cancel`, headers: { cookie } })
    expect(response.statusCode).toBe(409)
  })

  it('404s for another client’s appointment', async () => {
    const { app } = buildTestApp()
    const { businessId, serviceId } = await createTestBusiness()
    const owner = await createVerifiedClientSession(app)
    const other = await createVerifiedClientSession(app)
    const id = await insertAppointmentForClient({ businessId, serviceId, clientEmail: owner.email, status: 'EN_ATTENTE' })

    const response = await app.inject({ method: 'POST', url: `/api/appointments/${id}/cancel`, headers: { cookie: other.cookie } })
    expect(response.statusCode).toBe(404)
  })
})

describe('POST /api/appointments/:id/accept-proposal', () => {
  it('accepts a proposed slot (spec §7.1)', async () => {
    const { app } = buildTestApp()
    const { businessId, serviceId } = await createTestBusiness()
    const { cookie, email } = await createVerifiedClientSession(app)
    const id = await insertAppointmentForClient({ businessId, serviceId, clientEmail: email, status: 'MODIFIE' })

    const response = await app.inject({ method: 'POST', url: `/api/appointments/${id}/accept-proposal`, headers: { cookie } })
    expect(response.statusCode).toBe(200)
    expect(response.json()).toEqual({ id, status: 'CONFIRME' })
  })

  it('rejects accepting when there is no proposal to accept', async () => {
    const { app } = buildTestApp()
    const { businessId, serviceId } = await createTestBusiness()
    const { cookie, email } = await createVerifiedClientSession(app)
    const id = await insertAppointmentForClient({ businessId, serviceId, clientEmail: email, status: 'CONFIRME' })

    const response = await app.inject({ method: 'POST', url: `/api/appointments/${id}/accept-proposal`, headers: { cookie } })
    expect(response.statusCode).toBe(409)
  })
})

describe('POST /api/appointments/:id/reschedule', () => {
  it('records a reschedule request without changing status (spec §7.6)', async () => {
    const { app } = buildTestApp()
    const { businessId, serviceId } = await createTestBusiness()
    const { cookie, email } = await createVerifiedClientSession(app)
    const id = await insertAppointmentForClient({ businessId, serviceId, clientEmail: email, status: 'CONFIRME' })

    const response = await app.inject({ method: 'POST', url: `/api/appointments/${id}/reschedule`, headers: { cookie } })
    expect(response.statusCode).toBe(200)
    expect(response.json()).toEqual({ id, status: 'CONFIRME' })

    const row = (await testDb().query<{ reschedule_requested_at: Date | null }>('SELECT reschedule_requested_at FROM appointments WHERE id = $1', [id]))
      .rows[0]
    expect(row?.reschedule_requested_at).not.toBeNull()
  })

  it('rejects a reschedule request on a closed appointment', async () => {
    const { app } = buildTestApp()
    const { businessId, serviceId } = await createTestBusiness()
    const { cookie, email } = await createVerifiedClientSession(app)
    const id = await insertAppointmentForClient({ businessId, serviceId, clientEmail: email, status: 'ANNULE' })

    const response = await app.inject({ method: 'POST', url: `/api/appointments/${id}/reschedule`, headers: { cookie } })
    expect(response.statusCode).toBe(409)
  })
})

import { describe, expect, it } from 'vitest'
import { createTestBusiness, createVerifiedClientSession } from '../helpers/fixtures.js'
import { testDb } from '../helpers/testDb.js'
import { buildTestApp } from '../helpers/testApp.js'

// A known future Monday, so tests don't depend on whatever day `npm test` happens to run on.
const A_MONDAY = '2026-08-10'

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
    expect(response.json()).toMatchObject({ role: 'client', fullName })
  })
})

import { describe, expect, it } from 'vitest'
import { createAdminSession, createTestBusiness, createVerifiedClientSession, unique } from '../helpers/fixtures.js'
import { testDb } from '../helpers/testDb.js'
import { buildTestApp } from '../helpers/testApp.js'

async function insertUpcomingAppointment(businessId: string, serviceId: string, clientId: string): Promise<string> {
  const result = await testDb().query<{ id: string }>(
    `INSERT INTO appointments (
       public_ref, business_id, client_user_id, service_id, service_name_snapshot,
       duration_minutes, price_xaf, buffer_minutes, client_name_snapshot, client_phone_snapshot,
       status, starts_at, ends_at, requested_at
     )
     VALUES ($1, $2, $3, $4, 'Coupe', 30, 5000, 10, 'Client Test', '+237699000000', 'CONFIRME', now() + interval '5 days', now() + interval '5 days 30 minutes', now())
     RETURNING id`,
    [`KLN-${unique()}`, businessId, clientId, serviceId],
  )
  const id = result.rows[0]?.id
  if (!id) throw new Error('appointment insert returned no row')
  return id
}

describe('GET /api/admin/accounts', () => {
  it('requires a session', async () => {
    const { app } = buildTestApp()
    const response = await app.inject({ method: 'GET', url: '/api/admin/accounts?q=test' })
    expect(response.statusCode).toBe(401)
  })

  it('rejects a non-admin account', async () => {
    const { app } = buildTestApp()
    const { cookie } = await createVerifiedClientSession(app)
    const response = await app.inject({ method: 'GET', url: '/api/admin/accounts?q=test', headers: { cookie } })
    expect(response.statusCode).toBe(403)
  })

  it('returns nothing for a query shorter than 2 characters', async () => {
    const { app } = buildTestApp()
    const { cookie } = await createAdminSession(app)
    const response = await app.inject({ method: 'GET', url: '/api/admin/accounts?q=a', headers: { cookie } })
    expect(response.json()).toEqual({ accounts: [] })
  })

  it('finds a business and a client by name across the unified list (spec §9.5)', async () => {
    const { app } = buildTestApp()
    const { cookie } = await createAdminSession(app)
    const marker = unique()

    const { businessId } = await createTestBusiness()
    await testDb().query('UPDATE businesses SET legal_name = $1 WHERE id = $2', [`Salon ${marker}`, businessId])
    const { id: clientId } = await createVerifiedClientSession(app)
    await testDb().query('UPDATE users SET full_name = $1 WHERE id = $2', [`Client ${marker}`, clientId])

    const response = await app.inject({ method: 'GET', url: `/api/admin/accounts?q=${marker}`, headers: { cookie } })
    const body = response.json()
    expect(body.accounts).toHaveLength(2)
    expect(body.accounts.map((a: { accountType: string }) => a.accountType).sort()).toEqual(['business', 'client'])
  })
})

describe('GET /api/admin/accounts/moderation-log', () => {
  it('lists recent moderation actions across target types', async () => {
    const { app } = buildTestApp()
    const { cookie } = await createAdminSession(app)
    const { businessId } = await createTestBusiness({ kycStatus: 'ATTENTE' })
    await app.inject({ method: 'POST', url: `/api/admin/businesses/${businessId}/validate`, headers: { cookie } })

    const response = await app.inject({ method: 'GET', url: '/api/admin/accounts/moderation-log', headers: { cookie } })
    expect(response.statusCode).toBe(200)
    const body = response.json()
    expect(body.entries.some((e: { action: string; targetType: string }) => e.action === 'validate' && e.targetType === 'business')).toBe(true)
  })
})

describe('POST /api/admin/accounts/clients/:id/suspend', () => {
  it('requires a non-empty reason', async () => {
    const { app } = buildTestApp()
    const { cookie } = await createAdminSession(app)
    const { id: clientId } = await createVerifiedClientSession(app)

    const response = await app.inject({
      method: 'POST',
      url: `/api/admin/accounts/clients/${clientId}/suspend`,
      headers: { cookie },
      payload: { reason: '' },
    })
    expect(response.statusCode).toBe(400)
  })

  it('suspends the client and blocks new bookings without cancelling existing ones (spec §9.5/§18.10)', async () => {
    const { app } = buildTestApp()
    const { cookie } = await createAdminSession(app)
    const { id: clientId, cookie: clientCookie } = await createVerifiedClientSession(app)
    const { businessId, serviceId } = await createTestBusiness()
    const appointmentId = await insertUpcomingAppointment(businessId, serviceId, clientId)

    const response = await app.inject({
      method: 'POST',
      url: `/api/admin/accounts/clients/${clientId}/suspend`,
      headers: { cookie },
      payload: { reason: 'Signalé par plusieurs entreprises.', duration: '7' },
    })
    expect(response.statusCode).toBe(200)

    const user = (await testDb().query<{ status: string }>('SELECT status FROM users WHERE id = $1', [clientId])).rows[0]
    expect(user?.status).toBe('suspended')

    // existing confirmed appointment stays untouched
    const appt = (await testDb().query<{ status: string }>('SELECT status FROM appointments WHERE id = $1', [appointmentId])).rows[0]
    expect(appt?.status).toBe('CONFIRME')

    // client keeps read access to "Mes rendez-vous"
    const list = await app.inject({ method: 'GET', url: '/api/me/appointments', headers: { cookie: clientCookie } })
    expect(list.statusCode).toBe(200)
  })
})

describe('POST /api/admin/accounts/clients/:id/ban', () => {
  it('bans the client and cancels their upcoming appointments (spec §9.6)', async () => {
    const { app } = buildTestApp()
    const { cookie } = await createAdminSession(app)
    const { id: clientId } = await createVerifiedClientSession(app)
    const { businessId, serviceId } = await createTestBusiness()
    const appointmentId = await insertUpcomingAppointment(businessId, serviceId, clientId)

    const response = await app.inject({ method: 'POST', url: `/api/admin/accounts/clients/${clientId}/ban`, headers: { cookie } })
    expect(response.statusCode).toBe(200)

    const user = (await testDb().query<{ status: string }>('SELECT status FROM users WHERE id = $1', [clientId])).rows[0]
    expect(user?.status).toBe('banned')

    const appt = (await testDb().query<{ status: string }>('SELECT status FROM appointments WHERE id = $1', [appointmentId])).rows[0]
    expect(appt?.status).toBe('ANNULE')
  })

  // A banned client used to keep every session they held: cancelling, accepting proposals and
  // reading their data until the session expired on its own.
  it('ends every session the client holds, so the ban takes effect immediately', async () => {
    const { app } = buildTestApp()
    const { cookie } = await createAdminSession(app)
    const client = await createVerifiedClientSession(app)
    expect((await app.inject({ method: 'GET', url: '/api/me', headers: { cookie: client.cookie } })).statusCode).toBe(200)

    await app.inject({ method: 'POST', url: `/api/admin/accounts/clients/${client.id}/ban`, headers: { cookie } })

    expect((await app.inject({ method: 'GET', url: '/api/me', headers: { cookie: client.cookie } })).statusCode).toBe(401)
    const live = await testDb().query('SELECT 1 FROM sessions WHERE user_id = $1 AND revoked_at IS NULL', [client.id])
    expect(live.rows).toHaveLength(0)
  })

  // The control defeated: a ban written without going through the route (or a session the
  // revocation missed) must still not resolve to the account.
  it('refuses a live session of a banned account even when it was never revoked', async () => {
    const { app } = buildTestApp()
    const client = await createVerifiedClientSession(app)
    await testDb().query("UPDATE users SET status = 'banned', banned_at = now() WHERE id = $1", [client.id])

    const response = await app.inject({ method: 'GET', url: '/api/me', headers: { cookie: client.cookie } })

    expect(response.statusCode).toBe(401)
  })

  it('rejects an already-banned client', async () => {
    const { app } = buildTestApp()
    const { cookie } = await createAdminSession(app)
    const { id: clientId } = await createVerifiedClientSession(app)
    await testDb().query("UPDATE users SET status = 'banned' WHERE id = $1", [clientId])

    const response = await app.inject({ method: 'POST', url: `/api/admin/accounts/clients/${clientId}/ban`, headers: { cookie } })
    expect(response.statusCode).toBe(409)
  })
})

describe('POST /api/admin/businesses/:id/ban', () => {
  it('bans the business, cancels upcoming appointments, and hides it from the public API (spec §9.6/§9.7)', async () => {
    const { app } = buildTestApp()
    const { cookie } = await createAdminSession(app)
    const { businessId, slug, serviceId } = await createTestBusiness({ kycStatus: 'VALIDE' })
    const { id: clientId } = await createVerifiedClientSession(app)
    const appointmentId = await insertUpcomingAppointment(businessId, serviceId, clientId)

    const response = await app.inject({ method: 'POST', url: `/api/admin/businesses/${businessId}/ban`, headers: { cookie } })
    expect(response.statusCode).toBe(200)

    const business = (await testDb().query<{ kyc_status: string; banned_at: Date | null }>('SELECT kyc_status, banned_at FROM businesses WHERE id = $1', [
      businessId,
    ])).rows[0]
    expect(business).toMatchObject({ kyc_status: 'BANNI' })
    expect(business?.banned_at).not.toBeNull()

    const appt = (await testDb().query<{ status: string }>('SELECT status FROM appointments WHERE id = $1', [appointmentId])).rows[0]
    expect(appt?.status).toBe('ANNULE')

    const publicPage = await app.inject({ method: 'GET', url: `/api/businesses/${slug}` })
    expect(publicPage.statusCode).toBe(404)

    const log = (await testDb().query<{ action: string }>('SELECT action FROM moderation_log WHERE target_id = $1 AND action = $2', [businessId, 'ban']))
      .rows[0]
    expect(log?.action).toBe('ban')
  })

  it('rejects an already-banned business', async () => {
    const { app } = buildTestApp()
    const { cookie } = await createAdminSession(app)
    const { businessId } = await createTestBusiness({ kycStatus: 'BANNI', bannedAt: new Date() })

    const response = await app.inject({ method: 'POST', url: `/api/admin/businesses/${businessId}/ban`, headers: { cookie } })
    expect(response.statusCode).toBe(409)
  })
})

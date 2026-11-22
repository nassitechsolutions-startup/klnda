import { describe, expect, it } from 'vitest'
import { liftExpiredSuspensions } from '../../src/lib/jobs/runJobs.js'
import { isSuspensionOver } from '../../src/lib/suspension.js'
import { createAdminSession, createOwnerSession, createTestBusiness, createVerifiedClientSession } from '../helpers/fixtures.js'
import { testDb } from '../helpers/testDb.js'
import { buildTestApp } from '../helpers/testApp.js'

// §9.4 / §9.5: a suspension of "7 jours" or "30 jours" ends on its own; "jusqu'à révision" ends
// when an admin lifts it. Before this, suspended_until was written and never read, so every timed
// suspension lasted forever.

const DAY = 86_400_000

/** A Monday at least a week ahead, so the slot is open and never in the past. */
function futureMonday(): string {
  const d = new Date(Date.now() + 7 * DAY)
  d.setUTCDate(d.getUTCDate() + ((8 - d.getUTCDay()) % 7))
  return d.toISOString().slice(0, 10)
}

async function suspendClientUntil(id: string, until: Date | null) {
  await testDb().query(`UPDATE users SET status = 'suspended', suspended_reason = 'test', suspended_until = $2 WHERE id = $1`, [id, until])
}

async function suspendBusinessUntil(id: string, until: Date | null) {
  await testDb().query(`UPDATE businesses SET kyc_status = 'SUSPENDU', kyc_reason = 'test', suspended_until = $2 WHERE id = $1`, [id, until])
}

function bookingPayload(slug: string, serviceId: string) {
  return { businessSlug: slug, serviceId, date: futureMonday(), time: '10:00' }
}

describe('isSuspensionOver', () => {
  it('is over once the end date has passed, never for "jusqu\'à révision"', () => {
    const now = new Date('2026-11-22T10:00:00Z')
    expect(isSuspensionOver(new Date('2026-11-22T09:59:59Z'), now)).toBe(true)
    expect(isSuspensionOver(new Date('2026-11-22T10:00:00Z'), now)).toBe(true)
    expect(isSuspensionOver(new Date('2026-11-22T10:00:01Z'), now)).toBe(false)
    expect(isSuspensionOver(null, now)).toBe(false)
  })
})

describe('a suspended client (§9.5)', () => {
  // Point 3: they keep reading « Mes rendez-vous » and may cancel, so they must be able to sign in.
  it('can still sign in and read their appointments', async () => {
    const { app } = buildTestApp()
    const client = await createVerifiedClientSession(app)
    await suspendClientUntil(client.id, new Date(Date.now() + 7 * DAY))

    const login = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: client.email, password: 'password123' } })
    expect(login.statusCode).toBe(200)
    const list = await app.inject({ method: 'GET', url: '/api/me/appointments', headers: { cookie: client.cookie } })
    expect(list.statusCode).toBe(200)
  })

  it('cannot book while the suspension runs', async () => {
    const { app } = buildTestApp()
    const client = await createVerifiedClientSession(app)
    const { slug, serviceId } = await createTestBusiness()
    await suspendClientUntil(client.id, new Date(Date.now() + 7 * DAY))

    const response = await app.inject({ method: 'POST', url: '/api/appointments', headers: { cookie: client.cookie }, payload: bookingPayload(slug, serviceId) })

    expect(response.statusCode).toBe(403)
    expect(response.json()).toEqual({ error: { code: 'ACCOUNT_SUSPENDED' } })
  })

  // Point 4, with no job having run: the date alone ends it.
  it('books again once the end date has passed, before any job has settled the status', async () => {
    const { app } = buildTestApp()
    const client = await createVerifiedClientSession(app)
    const { slug, serviceId } = await createTestBusiness()
    await suspendClientUntil(client.id, new Date(Date.now() - 60_000))

    const response = await app.inject({ method: 'POST', url: '/api/appointments', headers: { cookie: client.cookie }, payload: bookingPayload(slug, serviceId) })

    expect(response.statusCode).toBe(201)
  })

  it('stays suspended "jusqu\'à révision" however much time passes', async () => {
    const { app } = buildTestApp()
    const client = await createVerifiedClientSession(app)
    const { slug, serviceId } = await createTestBusiness()
    await suspendClientUntil(client.id, null)
    await liftExpiredSuspensions(testDb(), new Date(Date.now() + 3650 * DAY))

    const response = await app.inject({ method: 'POST', url: '/api/appointments', headers: { cookie: client.cookie }, payload: bookingPayload(slug, serviceId) })

    expect(response.statusCode).toBe(403)
  })

  it('is lifted by an admin, with the action journalled', async () => {
    const { app } = buildTestApp()
    const admin = await createAdminSession(app)
    const client = await createVerifiedClientSession(app)
    await suspendClientUntil(client.id, null)

    const response = await app.inject({ method: 'POST', url: `/api/admin/accounts/clients/${client.id}/reactivate`, headers: { cookie: admin.cookie } })

    expect(response.statusCode).toBe(200)
    const user = (await testDb().query('SELECT status, suspended_until FROM users WHERE id = $1', [client.id])).rows[0]
    expect(user).toMatchObject({ status: 'active', suspended_until: null })
    const log = await testDb().query(`SELECT 1 FROM moderation_log WHERE target_id = $1 AND action = 'reactivate'`, [client.id])
    expect(log.rows).toHaveLength(1)
  })

  it('refuses to lift an account that is not suspended', async () => {
    const { app } = buildTestApp()
    const admin = await createAdminSession(app)
    const client = await createVerifiedClientSession(app)

    const response = await app.inject({ method: 'POST', url: `/api/admin/accounts/clients/${client.id}/reactivate`, headers: { cookie: admin.cookie } })

    expect(response.statusCode).toBe(409)
  })
})

// The control defeated: suspension and lifting must never undo a ban (§9.6, irreversible).
describe('a banned client', () => {
  it('cannot be turned into a suspended one, which would later end on its own', async () => {
    const { app } = buildTestApp()
    const admin = await createAdminSession(app)
    const client = await createVerifiedClientSession(app)
    await testDb().query(`UPDATE users SET status = 'banned', banned_at = now() WHERE id = $1`, [client.id])

    const response = await app.inject({
      method: 'POST',
      url: `/api/admin/accounts/clients/${client.id}/suspend`,
      headers: { cookie: admin.cookie },
      payload: { reason: 'test', duration: '7' },
    })

    expect(response.statusCode).toBe(409)
    const user = (await testDb().query('SELECT status FROM users WHERE id = $1', [client.id])).rows[0]
    expect(user?.status).toBe('banned')
  })

  it('cannot be lifted', async () => {
    const { app } = buildTestApp()
    const admin = await createAdminSession(app)
    const client = await createVerifiedClientSession(app)
    await testDb().query(`UPDATE users SET status = 'banned', banned_at = now() WHERE id = $1`, [client.id])

    const response = await app.inject({ method: 'POST', url: `/api/admin/accounts/clients/${client.id}/reactivate`, headers: { cookie: admin.cookie } })

    expect(response.statusCode).toBe(409)
  })
})

describe('a suspended business (§9.4)', () => {
  it('is bookable again once the end date has passed, before any job has run', async () => {
    const { app } = buildTestApp()
    const client = await createVerifiedClientSession(app)
    const { businessId, slug, serviceId } = await createTestBusiness()
    await suspendBusinessUntil(businessId, new Date(Date.now() - 60_000))

    const response = await app.inject({ method: 'POST', url: '/api/appointments', headers: { cookie: client.cookie }, payload: bookingPayload(slug, serviceId) })

    expect(response.statusCode).toBe(201)
  })

  it('is not bookable while the suspension runs, and its espace pro is read-only', async () => {
    const { app } = buildTestApp()
    const client = await createVerifiedClientSession(app)
    const { businessId, slug, serviceId, ownerEmail } = await createTestBusiness()
    await suspendBusinessUntil(businessId, new Date(Date.now() + 7 * DAY))
    const owner = await createOwnerSession(app, ownerEmail)

    const booking = await app.inject({ method: 'POST', url: '/api/appointments', headers: { cookie: client.cookie }, payload: bookingPayload(slug, serviceId) })
    expect(booking.statusCode).toBe(404)
    const write = await app.inject({
      method: 'POST',
      url: '/api/pro/services',
      headers: { cookie: owner.cookie },
      payload: { name: 'Nouveau', durationMinutes: 30, priceXaf: 1000 },
    })
    expect(write.statusCode).toBe(403)
  })

  // The control defeated: a suspension ends by returning to VALIDE, so placing one on a file that
  // was never validated would let its end grant a validation nobody gave.
  it.each(['ATTENTE', 'REJETE'] as const)('cannot be placed on a %s file', async (kycStatus) => {
    const { app } = buildTestApp()
    const admin = await createAdminSession(app)
    const { businessId } = await createTestBusiness({ kycStatus })

    const response = await app.inject({
      method: 'POST',
      url: `/api/admin/businesses/${businessId}/suspend`,
      headers: { cookie: admin.cookie },
      payload: { reason: 'test', duration: '7' },
    })

    expect(response.statusCode).toBe(409)
    const row = (await testDb().query('SELECT kyc_status FROM businesses WHERE id = $1', [businessId])).rows[0]
    expect(row?.kyc_status).toBe(kycStatus)
  })

  it('is lifted by an admin back to VALIDE', async () => {
    const { app } = buildTestApp()
    const admin = await createAdminSession(app)
    const { businessId } = await createTestBusiness()
    await suspendBusinessUntil(businessId, null)

    const response = await app.inject({ method: 'POST', url: `/api/admin/businesses/${businessId}/reactivate`, headers: { cookie: admin.cookie } })

    expect(response.statusCode).toBe(200)
    const row = (await testDb().query('SELECT kyc_status, suspended_until FROM businesses WHERE id = $1', [businessId])).rows[0]
    expect(row).toMatchObject({ kyc_status: 'VALIDE', suspended_until: null })
  })

  it('refuses to lift a business that is not suspended', async () => {
    const { app } = buildTestApp()
    const admin = await createAdminSession(app)
    const { businessId } = await createTestBusiness({ kycStatus: 'ATTENTE' })

    const response = await app.inject({ method: 'POST', url: `/api/admin/businesses/${businessId}/reactivate`, headers: { cookie: admin.cookie } })

    expect(response.statusCode).toBe(409)
  })
})

describe('liftExpiredSuspensions', () => {
  it('settles the stored status of timed suspensions that have ended, and only those', async () => {
    const { app } = buildTestApp()
    const ended = await createVerifiedClientSession(app)
    const running = await createVerifiedClientSession(app)
    const indefinite = await createVerifiedClientSession(app)
    const endedBusiness = await createTestBusiness()
    await suspendClientUntil(ended.id, new Date(Date.now() - 60_000))
    await suspendClientUntil(running.id, new Date(Date.now() + DAY))
    await suspendClientUntil(indefinite.id, null)
    await suspendBusinessUntil(endedBusiness.businessId, new Date(Date.now() - 60_000))

    const result = await liftExpiredSuspensions(testDb())

    expect(result.processed).toBeGreaterThanOrEqual(2)
    const status = async (id: string) => (await testDb().query('SELECT status FROM users WHERE id = $1', [id])).rows[0]?.status
    expect(await status(ended.id)).toBe('active')
    expect(await status(running.id)).toBe('suspended')
    expect(await status(indefinite.id)).toBe('suspended')
    const business = (await testDb().query('SELECT kyc_status FROM businesses WHERE id = $1', [endedBusiness.businessId])).rows[0]
    expect(business?.kyc_status).toBe('VALIDE')
  })
})

describe('the moderation search (§9.5: name, e-mail or phone)', () => {
  it('finds a client with a phone by their e-mail, and a business by its phone', async () => {
    const { app } = buildTestApp()
    const admin = await createAdminSession(app)
    const client = await createVerifiedClientSession(app)
    const { businessId } = await createTestBusiness()
    const phone = (await testDb().query('SELECT phone_e164 FROM users WHERE id = $1', [client.id])).rows[0]?.phone_e164
    expect(phone).toBeTruthy()
    const businessPhone = `+2376${String(Date.now()).slice(-8)}`
    await testDb().query('UPDATE businesses SET phone_e164 = $2 WHERE id = $1', [businessId, businessPhone])

    const byEmail = await app.inject({ method: 'GET', url: `/api/admin/accounts?q=${encodeURIComponent(client.email)}`, headers: { cookie: admin.cookie } })
    expect(byEmail.json().accounts.map((a: { id: string }) => a.id)).toContain(client.id)

    // Typed with spaces, the way a number is read out.
    const spaced = businessPhone.slice(4).replace(/(\d{1})(\d{2})(\d{2})(\d{2})(\d{2})/, '$1 $2 $3 $4 $5')
    const byPhone = await app.inject({ method: 'GET', url: `/api/admin/accounts?q=${encodeURIComponent(spaced)}`, headers: { cookie: admin.cookie } })
    expect(byPhone.json().accounts.map((a: { id: string }) => a.id)).toContain(businessId)
  })

  it('matches LIKE wildcards literally', async () => {
    const { app } = buildTestApp()
    const admin = await createAdminSession(app)
    await createVerifiedClientSession(app)

    const response = await app.inject({ method: 'GET', url: `/api/admin/accounts?q=${encodeURIComponent('%%%')}`, headers: { cookie: admin.cookie } })

    expect(response.json().accounts).toEqual([])
  })
})

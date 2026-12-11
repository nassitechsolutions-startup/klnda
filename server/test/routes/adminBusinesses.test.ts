import { describe, expect, it } from 'vitest'
import { createAdminSession, createTestBusiness, createVerifiedClientSession, unique } from '../helpers/fixtures.js'
import { testDb } from '../helpers/testDb.js'
import { buildTestApp } from '../helpers/testApp.js'

async function insertKycDocs(businessId: string) {
  await testDb().query(
    `INSERT INTO kyc_documents (business_id, kind, file_url, mime_type, size_bytes) VALUES
       ($1, 'RCCM', 'data:application/pdf;base64,cmNjbQ==', 'application/pdf', 4),
       ($1, 'NIU', 'data:application/pdf;base64,bml1', 'application/pdf', 3)`,
    [businessId],
  )
}

describe('GET /api/admin/businesses', () => {
  it('requires a session', async () => {
    const { app } = buildTestApp()
    const response = await app.inject({ method: 'GET', url: '/api/admin/businesses' })
    expect(response.statusCode).toBe(401)
  })

  it('rejects a non-admin account', async () => {
    const { app } = buildTestApp()
    const { cookie } = await createVerifiedClientSession(app)
    const response = await app.inject({ method: 'GET', url: '/api/admin/businesses', headers: { cookie } })
    expect(response.statusCode).toBe(403)
  })

  it('filters by status and counts each status across the whole set (spec §9.4)', async () => {
    const { app } = buildTestApp()
    const { cookie } = await createAdminSession(app)

    const before = (await app.inject({ method: 'GET', url: '/api/admin/businesses', headers: { cookie } })).json()
    await createTestBusiness({ kycStatus: 'ATTENTE' })

    const after = (await app.inject({ method: 'GET', url: '/api/admin/businesses', headers: { cookie } })).json()
    expect(after.counts.all).toBe(before.counts.all + 1)
    expect(after.counts.ATTENTE).toBe(before.counts.ATTENTE + 1)

    const filtered = (await app.inject({ method: 'GET', url: '/api/admin/businesses?status=ATTENTE', headers: { cookie } })).json()
    expect(filtered.businesses.every((b: { kycStatus: string }) => b.kycStatus === 'ATTENTE')).toBe(true)
  })

  it('searches by name, city, and category', async () => {
    const { app } = buildTestApp()
    const { cookie } = await createAdminSession(app)
    const marker = unique()
    const { businessId } = await createTestBusiness()
    await testDb().query('UPDATE businesses SET legal_name = $1 WHERE id = $2', [`Salon ${marker}`, businessId])

    const response = await app.inject({ method: 'GET', url: `/api/admin/businesses?q=${marker}`, headers: { cookie } })
    const body = response.json()
    expect(body.businesses).toHaveLength(1)
    expect(body.businesses[0].id).toBe(businessId)
  })
})

describe('GET /api/admin/businesses/:id', () => {
  it('returns the fiche fields and KYC documents (spec §9.4)', async () => {
    const { app } = buildTestApp()
    const { cookie } = await createAdminSession(app)
    const { businessId } = await createTestBusiness({ kycStatus: 'ATTENTE', rccm: 'RC/DLA/2024/B/9001', niu: 'P042809001K' })
    await insertKycDocs(businessId)

    const response = await app.inject({ method: 'GET', url: `/api/admin/businesses/${businessId}`, headers: { cookie } })
    expect(response.statusCode).toBe(200)
    const body = response.json()
    expect(body).toMatchObject({ id: businessId, kycStatus: 'ATTENTE', rccm: 'RC/DLA/2024/B/9001', niu: 'P042809001K' })
    expect(body.documents.map((d: { kind: string }) => d.kind).sort()).toEqual(['NIU', 'RCCM'])
  })

  it('404s for an unknown business', async () => {
    const { app } = buildTestApp()
    const { cookie } = await createAdminSession(app)
    const response = await app.inject({
      method: 'GET',
      url: '/api/admin/businesses/00000000-0000-0000-0000-000000000000',
      headers: { cookie },
    })
    expect(response.statusCode).toBe(404)
  })
})

describe('POST /api/admin/businesses/:id/validate', () => {
  it('sets kyc_status to VALIDE and starts the trial subscription (spec §9.4/§10.2)', async () => {
    const { app } = buildTestApp()
    const { cookie } = await createAdminSession(app)
    const { businessId } = await createTestBusiness({ kycStatus: 'ATTENTE', skipSubscription: true })
    await insertKycDocs(businessId)

    const response = await app.inject({ method: 'POST', url: `/api/admin/businesses/${businessId}/validate`, headers: { cookie } })
    expect(response.statusCode).toBe(200)

    const business = (await testDb().query<{ kyc_status: string }>('SELECT kyc_status FROM businesses WHERE id = $1', [businessId])).rows[0]
    expect(business?.kyc_status).toBe('VALIDE')

    const subscription = (
      await testDb().query<{ status: string; trial_started_at: Date | null }>('SELECT status, trial_started_at FROM subscriptions WHERE business_id = $1', [
        businessId,
      ])
    ).rows[0]
    expect(subscription?.status).toBe('ESSAI')
    expect(subscription?.trial_started_at).not.toBeNull()

    const log = (
      await testDb().query<{ action: string; target_type: string }>('SELECT action, target_type FROM moderation_log WHERE target_id = $1', [businessId])
    ).rows[0]
    expect(log).toMatchObject({ action: 'validate', target_type: 'business' })
  })

  it('rejects re-validating an already-VALIDE business', async () => {
    const { app } = buildTestApp()
    const { cookie } = await createAdminSession(app)
    const { businessId } = await createTestBusiness({ kycStatus: 'VALIDE' })

    const response = await app.inject({ method: 'POST', url: `/api/admin/businesses/${businessId}/validate`, headers: { cookie } })
    expect(response.statusCode).toBe(409)
  })
})

describe('POST /api/admin/businesses/:id/reject', () => {
  it('requires a non-empty reason', async () => {
    const { app } = buildTestApp()
    const { cookie } = await createAdminSession(app)
    const { businessId } = await createTestBusiness({ kycStatus: 'ATTENTE' })

    const response = await app.inject({
      method: 'POST',
      url: `/api/admin/businesses/${businessId}/reject`,
      headers: { cookie },
      payload: { reason: '' },
    })
    expect(response.statusCode).toBe(400)
    expect(response.json()).toEqual({ error: { code: 'REQUIRED', field: 'reason' } })
  })

  it('sets kyc_status to REJETE with the given reason', async () => {
    const { app } = buildTestApp()
    const { cookie } = await createAdminSession(app)
    const { businessId } = await createTestBusiness({ kycStatus: 'ATTENTE' })

    const response = await app.inject({
      method: 'POST',
      url: `/api/admin/businesses/${businessId}/reject`,
      headers: { cookie },
      payload: { reason: 'Document illisible' },
    })
    expect(response.statusCode).toBe(200)

    const business = (
      await testDb().query<{ kyc_status: string; kyc_reason: string | null }>('SELECT kyc_status, kyc_reason FROM businesses WHERE id = $1', [businessId])
    ).rows[0]
    expect(business).toMatchObject({ kyc_status: 'REJETE', kyc_reason: 'Document illisible' })
  })
})

// Decision of 2026-12-11: only a file under review can be rejected. A validated business that pays
// is suspended instead; rejecting it used to leave a REJETE business whose subscription still ran.
describe('rejecting anything but a file under review', () => {
  it.each(['VALIDE', 'SUSPENDU', 'REJETE'] as const)('is refused for a %s business, which keeps its status', async (status) => {
    const { app } = buildTestApp()
    const { cookie } = await createAdminSession(app)
    const { businessId } = await createTestBusiness({ kycStatus: status })

    const response = await app.inject({
      method: 'POST',
      url: `/api/admin/businesses/${businessId}/reject`,
      headers: { cookie },
      payload: { reason: 'Motif' },
    })

    expect(response.statusCode).toBe(409)
    expect(response.json()).toEqual({ error: { code: 'INVALID_TRANSITION' } })
    const row = await testDb().query<{ kyc_status: string }>('SELECT kyc_status FROM businesses WHERE id = $1', [businessId])
    expect(row.rows[0]?.kyc_status).toBe(status)
    const logged = await testDb().query("SELECT 1 FROM moderation_log WHERE action = 'reject' AND target_id = $1", [businessId])
    expect(logged.rowCount).toBe(0)
  })

  it('lets only one of two simultaneous rejections through', async () => {
    const { app } = buildTestApp()
    const { cookie } = await createAdminSession(app)
    const { businessId } = await createTestBusiness({ kycStatus: 'ATTENTE' })
    const reject = () =>
      app.inject({ method: 'POST', url: `/api/admin/businesses/${businessId}/reject`, headers: { cookie }, payload: { reason: 'Motif' } })

    const results = await Promise.all([reject(), reject()])

    expect(results.map((r) => r.statusCode).sort()).toEqual([200, 409])
  })
})

describe('POST /api/admin/businesses/:id/suspend', () => {
  it('sets suspended_until 30 days out for a "30" duration', async () => {
    const { app } = buildTestApp()
    const { cookie } = await createAdminSession(app)
    const { businessId } = await createTestBusiness({ kycStatus: 'VALIDE' })

    const response = await app.inject({
      method: 'POST',
      url: `/api/admin/businesses/${businessId}/suspend`,
      headers: { cookie },
      payload: { reason: 'No-shows répétés', duration: '30' },
    })
    expect(response.statusCode).toBe(200)

    const business = (
      await testDb().query<{ kyc_status: string; suspended_until: Date | null }>('SELECT kyc_status, suspended_until FROM businesses WHERE id = $1', [
        businessId,
      ])
    ).rows[0]
    expect(business?.kyc_status).toBe('SUSPENDU')
    expect(business?.suspended_until).not.toBeNull()
  })

  it('leaves suspended_until NULL for "jusqu\'à révision" (inf)', async () => {
    const { app } = buildTestApp()
    const { cookie } = await createAdminSession(app)
    const { businessId } = await createTestBusiness({ kycStatus: 'VALIDE' })

    await app.inject({
      method: 'POST',
      url: `/api/admin/businesses/${businessId}/suspend`,
      headers: { cookie },
      payload: { reason: 'Impayé prolongé', duration: 'inf' },
    })

    const business = (await testDb().query<{ suspended_until: Date | null }>('SELECT suspended_until FROM businesses WHERE id = $1', [businessId])).rows[0]
    expect(business?.suspended_until).toBeNull()
  })
})

// Reported: the back-office showed initials, never the images the business had uploaded.
describe('business images in the back-office', () => {
  it('returns the logo and the banner in the queue and in the file', async () => {
    const { app } = buildTestApp()
    const { cookie } = await createAdminSession(app)
    const { businessId } = await createTestBusiness()
    const logo = 'https://media.klnda.test/b/logo.jpg'
    const banner = 'https://media.klnda.test/b/banner.jpg'
    await testDb().query('UPDATE businesses SET logo_url = $2, banner_url = $3 WHERE id = $1', [businessId, logo, banner])

    const list = await app.inject({ method: 'GET', url: '/api/admin/businesses', headers: { cookie } })
    const detail = await app.inject({ method: 'GET', url: `/api/admin/businesses/${businessId}`, headers: { cookie } })

    const row = (list.json() as { businesses: { id: string; logoUrl: string | null }[] }).businesses.find((b) => b.id === businessId)
    expect(row?.logoUrl).toBe(logo)
    expect(detail.json()).toMatchObject({ logoUrl: logo, bannerUrl: banner })
  })
})

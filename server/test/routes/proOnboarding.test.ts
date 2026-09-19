import { describe, expect, it } from 'vitest'
import { createBusinessOwnerSession, createOwnerSession, createTestBusiness, createVerifiedClientSession, unique } from '../helpers/fixtures.js'
import { testDb } from '../helpers/testDb.js'
import { buildTestApp } from '../helpers/testApp.js'

const SMALL_PDF = 'data:application/pdf;base64,JVBERi0xLjQKJcO0wrfDkgo='

function validPayload(overrides: Record<string, unknown> = {}) {
  return {
    name: 'Salon Éclat',
    categorySlug: '',
    phone: '+237 6 99 12 34 56',
    address: 'Rue Njo-Njo',
    area: 'Bonapriso',
    city: 'Douala',
    email: `contact-${unique()}@klnda.test`,
    logo: null,
    rccm: { dataUrl: SMALL_PDF, mimeType: 'application/pdf' },
    niu: { dataUrl: SMALL_PDF, mimeType: 'application/pdf' },
    rccmNumber: 'RC/DLA/2024/B/1187',
    niuNumber: 'P042800001K',
    ...overrides,
  }
}

async function insertCategory(): Promise<string> {
  const slug = `cat-${unique()}`
  await testDb().query(`INSERT INTO business_categories (slug, name_fr, name_en, icon, position, is_active) VALUES ($1, 'Test', 'Test', 'scissors', 0, true)`, [
    slug,
  ])
  return slug
}

describe('POST /api/pro/onboarding/submit', () => {
  it('requires a session', async () => {
    const { app } = buildTestApp()
    const response = await app.inject({ method: 'POST', url: '/api/pro/onboarding/submit', payload: validPayload() })
    expect(response.statusCode).toBe(401)
  })

  it('rejects a non-business_owner account', async () => {
    const { app } = buildTestApp()
    const { cookie } = await createVerifiedClientSession(app)
    const response = await app.inject({ method: 'POST', url: '/api/pro/onboarding/submit', headers: { cookie }, payload: validPayload() })
    expect(response.statusCode).toBe(403)
  })

  it('rejects a second submission once a business already exists (spec §17 #31)', async () => {
    const { app } = buildTestApp()
    const { ownerEmail } = await createTestBusiness()
    const { cookie } = await createOwnerSession(app, ownerEmail)

    const categorySlug = await insertCategory()
    const response = await app.inject({
      method: 'POST',
      url: '/api/pro/onboarding/submit',
      headers: { cookie },
      payload: validPayload({ categorySlug }),
    })
    expect(response.statusCode).toBe(409)
  })

  it('creates a pending business with documents and default weekly hours (spec §9.0/§8.3)', async () => {
    const { app } = buildTestApp()
    const { cookie } = await createBusinessOwnerSession(app)
    const categorySlug = await insertCategory()

    const response = await app.inject({
      method: 'POST',
      url: '/api/pro/onboarding/submit',
      headers: { cookie },
      payload: validPayload({ categorySlug }),
    })
    expect(response.statusCode).toBe(201)
    const body = response.json()
    expect(body.slug).toBeTruthy()
    expect(body.publicRef).toMatch(/^KL-\d+$/)

    const business = (
      await testDb().query<{ kyc_status: string; phone_e164: string; kyc_submitted_at: Date | null; rccm: string; niu: string }>(
        'SELECT kyc_status, phone_e164, kyc_submitted_at, rccm, niu FROM businesses WHERE id = $1',
        [body.id],
      )
    ).rows[0]
    expect(business).toMatchObject({
      kyc_status: 'ATTENTE',
      phone_e164: '+237699123456',
      rccm: 'RC/DLA/2024/B/1187',
      niu: 'P042800001K',
    })
    expect(business?.kyc_submitted_at).not.toBeNull()

    // kyc_doc_kind is a Postgres enum, ordered by its declaration (RCCM, NIU) rather than
    // alphabetically — sort both sides so this doesn't depend on that declaration order.
    const docs = (await testDb().query<{ kind: string }>('SELECT kind FROM kyc_documents WHERE business_id = $1', [body.id])).rows
    expect(docs.map((d) => d.kind).sort()).toEqual(['NIU', 'RCCM'])

    const hours = (
      await testDb().query<{ weekday: number; is_closed: boolean }>('SELECT weekday, is_closed FROM business_hours WHERE business_id = $1 ORDER BY weekday', [
        body.id,
      ])
    ).rows
    expect(hours).toHaveLength(7)
    expect(hours[6]).toMatchObject({ weekday: 6, is_closed: true })
    expect(hours[0]).toMatchObject({ weekday: 0, is_closed: false })
  })

  it('rejects an unknown category slug', async () => {
    const { app } = buildTestApp()
    const { cookie } = await createBusinessOwnerSession(app)

    const response = await app.inject({
      method: 'POST',
      url: '/api/pro/onboarding/submit',
      headers: { cookie },
      payload: validPayload({ categorySlug: 'does-not-exist' }),
    })
    expect(response.statusCode).toBe(400)
    expect(response.json()).toEqual({ error: { code: 'INVALID', field: 'categorySlug' } })
  })

  it('rejects a phone number that is not a valid Cameroon number', async () => {
    const { app } = buildTestApp()
    const { cookie } = await createBusinessOwnerSession(app)
    const categorySlug = await insertCategory()

    const response = await app.inject({
      method: 'POST',
      url: '/api/pro/onboarding/submit',
      headers: { cookie },
      payload: validPayload({ categorySlug, phone: '12345' }),
    })
    expect(response.statusCode).toBe(400)
    expect(response.json()).toEqual({ error: { code: 'PHONE_INVALID', field: 'phone' } })
  })

  it('rejects an unsupported document mime type', async () => {
    const { app } = buildTestApp()
    const { cookie } = await createBusinessOwnerSession(app)
    const categorySlug = await insertCategory()

    const response = await app.inject({
      method: 'POST',
      url: '/api/pro/onboarding/submit',
      headers: { cookie },
      payload: validPayload({ categorySlug, rccm: { dataUrl: 'data:image/png;base64,aGVsbG8=', mimeType: 'image/png' } }),
    })
    expect(response.statusCode).toBe(400)
    expect(response.json()).toEqual({ error: { code: 'INVALID_TYPE', field: 'rccm' } })
  })

  it('rejects a missing RCCM number', async () => {
    const { app } = buildTestApp()
    const { cookie } = await createBusinessOwnerSession(app)
    const categorySlug = await insertCategory()

    const response = await app.inject({
      method: 'POST',
      url: '/api/pro/onboarding/submit',
      headers: { cookie },
      payload: validPayload({ categorySlug, rccmNumber: '' }),
    })
    expect(response.statusCode).toBe(400)
    expect(response.json()).toEqual({ error: { code: 'REQUIRED', field: 'rccmNumber' } })
  })

  it('rejects a document over the 5 MB limit (spec §9.0)', async () => {
    const { app } = buildTestApp()
    const { cookie } = await createBusinessOwnerSession(app)
    const categorySlug = await insertCategory()

    const oversized = `data:application/pdf;base64,${Buffer.alloc(5 * 1024 * 1024 + 1, 'a').toString('base64')}`
    const response = await app.inject({
      method: 'POST',
      url: '/api/pro/onboarding/submit',
      headers: { cookie },
      payload: validPayload({ categorySlug, rccm: { dataUrl: oversized, mimeType: 'application/pdf' } }),
    })
    expect(response.statusCode).toBe(400)
    expect(response.json()).toEqual({ error: { code: 'TOO_LARGE', field: 'rccm' } })
  })
})

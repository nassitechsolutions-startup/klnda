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
  await testDb().query(`INSERT INTO business_categories (slug, name_fr, name_en, icon, position, is_active) VALUES ($1, 'Test ' || $1::text, 'Test', 'scissors', 0, true)`, [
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

  // Ban evasion: the guard used to look only at non-banned businesses, so the owner of a banned
  // business could register a new one and be back on the platform.
  it('rejects a submission from the owner of a banned business', async () => {
    const { app } = buildTestApp()
    const { businessId, ownerEmail } = await createTestBusiness({ kycStatus: 'BANNI', bannedAt: new Date() })
    const { cookie } = await createOwnerSession(app, ownerEmail)
    const categorySlug = await insertCategory()

    const response = await app.inject({ method: 'POST', url: '/api/pro/onboarding/submit', headers: { cookie }, payload: validPayload({ categorySlug }) })

    expect(response.statusCode).toBe(409)
    const owned = await testDb().query('SELECT id FROM businesses WHERE owner_user_id = (SELECT owner_user_id FROM businesses WHERE id = $1)', [businessId])
    expect(owned.rows).toHaveLength(1)
  })

  it('refuses a draft save from the owner of a banned business too', async () => {
    const { app } = buildTestApp()
    const { ownerEmail } = await createTestBusiness({ kycStatus: 'BANNI', bannedAt: new Date() })
    const { cookie } = await createOwnerSession(app, ownerEmail)

    const response = await app.inject({ method: 'POST', url: '/api/pro/onboarding', headers: { cookie }, payload: { step1: { name: 'Nouveau' } } })

    expect(response.statusCode).toBe(409)
  })

  // The race: two submissions at once both pass the read-only check. Simulated by making the check
  // blind (as if the other submission had not committed yet); the database's unique index decides.
  it('creates one business, not two, when two submissions race', async () => {
    let blindCheck = false
    const { app, kycBucket } = buildTestApp({
      objectStorage: true,
      wrapDb: (db) => ({
        query: (text, params) =>
          blindCheck && text.startsWith('SELECT 1 FROM businesses WHERE owner_user_id') ? db.query('SELECT 1 WHERE false', []) : db.query(text, params),
      }),
    })
    const { ownerEmail, businessId } = await createTestBusiness({ kycStatus: 'ATTENTE' })
    const { cookie } = await createOwnerSession(app, ownerEmail)
    const categorySlug = await insertCategory()
    const filesBefore = kycBucket!.objects.size
    blindCheck = true

    const response = await app.inject({ method: 'POST', url: '/api/pro/onboarding/submit', headers: { cookie }, payload: validPayload({ categorySlug }) })

    expect(response.statusCode).toBe(409)
    const owned = await testDb().query('SELECT id FROM businesses WHERE owner_user_id = (SELECT owner_user_id FROM businesses WHERE id = $1)', [businessId])
    expect(owned.rows).toHaveLength(1)
    // The losing submission's documents are not left in the bucket.
    expect(kycBucket!.objects.size).toBe(filesBefore)
  })

  // Decision of 2026-12-08: a business choosing "Autre" names its own kind of business.
  describe('the "Autre" category', () => {
    async function otherCategory() {
      await testDb().query(
        `INSERT INTO business_categories (slug, name_fr, name_en, icon, position, is_active) VALUES ('autre', 'Autre', 'Other', 'layout-grid', 99, true)
         ON CONFLICT DO NOTHING`,
      )
      await testDb().query("UPDATE business_categories SET is_active = true WHERE slug = 'autre'")
    }

    it('requires the kind of business, and refuses one too short', async () => {
      const { app } = buildTestApp()
      const { cookie } = await createBusinessOwnerSession(app)
      await otherCategory()

      for (const categoryOther of ['', ' ', 'x']) {
        const response = await app.inject({ method: 'POST', url: '/api/pro/onboarding/submit', headers: { cookie }, payload: validPayload({ categorySlug: 'autre', categoryOther }) })
        expect(response.statusCode, JSON.stringify(categoryOther)).toBe(400)
        expect(response.json().error).toMatchObject({ code: 'REQUIRED', field: 'categoryOther' })
      }
    })

    it('stores the kind of business, shown to visitors in place of "Autre"', async () => {
      const { app } = buildTestApp()
      const { cookie } = await createBusinessOwnerSession(app)
      await otherCategory()

      const response = await app.inject({ method: 'POST', url: '/api/pro/onboarding/submit', headers: { cookie }, payload: validPayload({ categorySlug: 'autre', categoryOther: '  Salon   de tatouage ' }) })

      expect(response.statusCode).toBe(201)
      const stored = await testDb().query<{ category_other: string }>('SELECT category_other FROM businesses WHERE id = $1', [response.json().id])
      expect(stored.rows[0]?.category_other).toBe('Salon de tatouage')
    })

    // A stale text from a category changed back must never show.
    it('drops the text with any other category', async () => {
      const { app } = buildTestApp()
      const { cookie } = await createBusinessOwnerSession(app)
      const categorySlug = await insertCategory()

      const response = await app.inject({ method: 'POST', url: '/api/pro/onboarding/submit', headers: { cookie }, payload: validPayload({ categorySlug, categoryOther: 'Tatouage' }) })

      expect(response.statusCode).toBe(201)
      const stored = await testDb().query<{ category_other: string | null }>('SELECT category_other FROM businesses WHERE id = $1', [response.json().id])
      expect(stored.rows[0]?.category_other).toBeNull()
    })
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

import { describe, expect, it } from 'vitest'
import { createBusinessOwnerSession, createOwnerSession, createTestBusiness, createVerifiedClientSession, unique } from '../helpers/fixtures.js'
import { testDb } from '../helpers/testDb.js'
import { buildTestApp } from '../helpers/testApp.js'

const SMALL_PDF = 'data:application/pdf;base64,JVBERi0xLjQKJcO0wrfDkgo='
const SMALL_JPEG = 'data:image/jpeg;base64,/9j/4AAQSkZJRg=='
const SMALL_PNG = 'data:image/png;base64,iVBORw0KGgo='

/** A data URL whose decoded payload is one byte past the §9.0 ceiling of 5 MB. */
function oversizedPdf(): string {
  return `data:application/pdf;base64,${Buffer.alloc(5 * 1024 * 1024 + 1, 0x41).toString('base64')}`
}

async function insertCategory(): Promise<string> {
  const slug = `cat-${unique()}`
  await testDb().query(
    `INSERT INTO business_categories (slug, name_fr, name_en, icon, position, is_active) VALUES ($1, 'Test ' || $1::text, 'Test', 'scissors', 0, true)`,
    [slug],
  )
  return slug
}

describe('POST /api/pro/onboarding (draft)', () => {
  it('requires a session', async () => {
    const { app } = buildTestApp()

    const response = await app.inject({ method: 'POST', url: '/api/pro/onboarding', payload: { name: 'Salon Éclat' } })

    expect(response.statusCode).toBe(401)
  })

  it('rejects a non-business_owner account', async () => {
    const { app } = buildTestApp()
    const { cookie } = await createVerifiedClientSession(app)

    const response = await app.inject({ method: 'POST', url: '/api/pro/onboarding', headers: { cookie }, payload: { name: 'Salon' } })

    expect(response.statusCode).toBe(403)
  })

  // The whole point of a draft: step 1 half-filled, nothing cross-checked, no category chosen yet.
  // A submission would be refused for every one of those reasons.
  it('accepts a partial draft that would fail validation at submit time', async () => {
    const { app } = buildTestApp()
    const { cookie } = await createBusinessOwnerSession(app)

    const response = await app.inject({
      method: 'POST',
      url: '/api/pro/onboarding',
      headers: { cookie },
      payload: { name: 'Salon Éclat', city: 'Douala' },
    })

    expect(response.statusCode).toBe(204)

    const read = await app.inject({ method: 'GET', url: '/api/pro/onboarding', headers: { cookie } })
    expect(read.statusCode).toBe(200)
    const body = read.json()
    expect(body.step1.name).toBe('Salon Éclat')
    expect(body.step1.city).toBe('Douala')
    // Absent fields come back as empty strings rather than missing keys, so the wizard can bind
    // every input without branching on whether it was ever touched.
    expect(body.step1.address).toBe('')
    expect(body.rccm).toBeNull()
  })

  it('stores both step-2 documents so the wizard does not ask for them again', async () => {
    const { app } = buildTestApp()
    const { cookie } = await createBusinessOwnerSession(app)

    await app.inject({
      method: 'POST',
      url: '/api/pro/onboarding',
      headers: { cookie },
      payload: {
        name: 'Salon Éclat',
        rccm: { dataUrl: SMALL_PDF, mimeType: 'application/pdf' },
        niu: { dataUrl: SMALL_JPEG, mimeType: 'image/jpeg' },
        logo: { dataUrl: SMALL_PNG, mimeType: 'image/png' },
      },
    })

    const body = (await app.inject({ method: 'GET', url: '/api/pro/onboarding', headers: { cookie } })).json()
    expect(body.rccm.dataUrl).toBe(SMALL_PDF)
    expect(body.rccm.mimeType).toBe('application/pdf')
    expect(body.rccm.sizeBytes).toBeGreaterThan(0)
    expect(body.niu.mimeType).toBe('image/jpeg')
    expect(body.logo.dataUrl).toBe(SMALL_PNG)
  })

  // One row per owner: saving step 2 must not leave step 1's older copy behind, and an owner
  // walking the wizard back and forth must not accumulate rows holding 5 MB documents each.
  it('overwrites the previous draft instead of adding a second one', async () => {
    const { app } = buildTestApp()
    const { cookie } = await createBusinessOwnerSession(app)

    await app.inject({ method: 'POST', url: '/api/pro/onboarding', headers: { cookie }, payload: { name: 'Premier nom' } })
    await app.inject({ method: 'POST', url: '/api/pro/onboarding', headers: { cookie }, payload: { name: 'Nom corrigé', city: 'Yaoundé' } })

    const body = (await app.inject({ method: 'GET', url: '/api/pro/onboarding', headers: { cookie } })).json()
    expect(body.step1.name).toBe('Nom corrigé')
    expect(body.step1.city).toBe('Yaoundé')

    const count = await testDb().query<{ n: string }>('SELECT count(*) AS n FROM onboarding_drafts')
    expect(count.rows[0]?.n).toBe('1')
  })

  // The draft is as strict as the submission about the files themselves. Accepting them here
  // would store the oversized document and only complain about it later.
  it('rejects a document over 5 MB (spec §9.0)', async () => {
    const { app } = buildTestApp()
    const { cookie } = await createBusinessOwnerSession(app)

    const response = await app.inject({
      method: 'POST',
      url: '/api/pro/onboarding',
      headers: { cookie },
      payload: { rccm: { dataUrl: oversizedPdf(), mimeType: 'application/pdf' } },
    })

    expect(response.statusCode).toBe(400)
    expect(response.json().error).toMatchObject({ code: 'TOO_LARGE', field: 'rccm' })
  })

  // §9.0 allows PDF or JPG for the two documents, and the type that counts is the one inside the
  // data URL — the envelope's mimeType is a client-supplied label over client-supplied bytes.
  it('rejects a document type outside PDF/JPG, whatever the envelope claims', async () => {
    const { app } = buildTestApp()
    const { cookie } = await createBusinessOwnerSession(app)

    const response = await app.inject({
      method: 'POST',
      url: '/api/pro/onboarding',
      headers: { cookie },
      payload: { niu: { dataUrl: SMALL_PNG, mimeType: 'application/pdf' } },
    })

    expect(response.statusCode).toBe(400)
    expect(response.json().error).toMatchObject({ code: 'INVALID_TYPE', field: 'niu' })
  })

  it('rejects a logo outside JPG/PNG (spec §9.1)', async () => {
    const { app } = buildTestApp()
    const { cookie } = await createBusinessOwnerSession(app)

    const response = await app.inject({
      method: 'POST',
      url: '/api/pro/onboarding',
      headers: { cookie },
      payload: { logo: { dataUrl: SMALL_PDF, mimeType: 'image/png' } },
    })

    expect(response.statusCode).toBe(400)
    expect(response.json().error).toMatchObject({ code: 'INVALID', field: 'logo' })
  })

  // Otherwise the draft is a place to park unbounded data under someone's own session.
  it('refuses a field longer than any plausible entry', async () => {
    const { app } = buildTestApp()
    const { cookie } = await createBusinessOwnerSession(app)

    const response = await app.inject({
      method: 'POST',
      url: '/api/pro/onboarding',
      headers: { cookie },
      payload: { name: 'a'.repeat(161) },
    })

    expect(response.statusCode).toBe(400)
  })

  it('stores only step 1 fields, never keys the caller invented', async () => {
    const { app } = buildTestApp()
    const { cookie } = await createBusinessOwnerSession(app)

    await app.inject({
      method: 'POST',
      url: '/api/pro/onboarding',
      headers: { cookie },
      payload: { name: 'Salon Éclat', kyc_status: 'VALIDE', filler: 'x'.repeat(5000) },
    })

    const body = (await app.inject({ method: 'GET', url: '/api/pro/onboarding', headers: { cookie } })).json()
    expect(Object.keys(body.step1).sort()).toEqual(
      ['address', 'area', 'categoryOther', 'categorySlug', 'city', 'email', 'name', 'niuNumber', 'phone', 'rccmNumber'].sort(),
    )
  })

  // §17 #31: one business per owner. A draft saved afterwards would suggest the dossier under
  // review can still be edited here — §9.3's resubmit flow is the way back in.
  it('refuses a draft once the business exists', async () => {
    const { app } = buildTestApp()
    const { ownerEmail } = await createTestBusiness()
    const { cookie } = await createOwnerSession(app, ownerEmail)

    const response = await app.inject({ method: 'POST', url: '/api/pro/onboarding', headers: { cookie }, payload: { name: 'Autre' } })

    expect(response.statusCode).toBe(409)
  })
})

describe('GET /api/pro/onboarding (draft)', () => {
  it('requires a session', async () => {
    const { app } = buildTestApp()

    const response = await app.inject({ method: 'GET', url: '/api/pro/onboarding' })

    expect(response.statusCode).toBe(401)
  })

  it('answers 404 when nothing was saved', async () => {
    const { app } = buildTestApp()
    const { cookie } = await createBusinessOwnerSession(app)

    const response = await app.inject({ method: 'GET', url: '/api/pro/onboarding', headers: { cookie } })

    expect(response.statusCode).toBe(404)
  })

  // The response carries the owner's own RCCM and NIU in full, so the scoping is the control that
  // keeps one owner's legal documents away from another's session.
  it('never returns another owner draft', async () => {
    const { app } = buildTestApp()
    const first = await createBusinessOwnerSession(app)
    const second = await createBusinessOwnerSession(app)

    await app.inject({
      method: 'POST',
      url: '/api/pro/onboarding',
      headers: { cookie: first.cookie },
      payload: { name: 'Salon du premier', rccm: { dataUrl: SMALL_PDF, mimeType: 'application/pdf' } },
    })

    const response = await app.inject({ method: 'GET', url: '/api/pro/onboarding', headers: { cookie: second.cookie } })

    expect(response.statusCode).toBe(404)
  })
})

describe('POST /api/pro/onboarding/submit and the draft', () => {
  // Leaving the draft would keep a second copy of both KYC documents for a dossier already under
  // review, and the owner can no longer reach it.
  it('clears the draft it came from', async () => {
    const { app } = buildTestApp()
    const { cookie } = await createBusinessOwnerSession(app)
    const categorySlug = await insertCategory()

    await app.inject({ method: 'POST', url: '/api/pro/onboarding', headers: { cookie }, payload: { name: 'Salon Éclat' } })

    const submitted = await app.inject({
      method: 'POST',
      url: '/api/pro/onboarding/submit',
      headers: { cookie },
      payload: {
        name: 'Salon Éclat',
        categorySlug,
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
      },
    })
    expect(submitted.statusCode).toBe(201)

    const read = await app.inject({ method: 'GET', url: '/api/pro/onboarding', headers: { cookie } })
    expect(read.statusCode).toBe(404)
  })
})

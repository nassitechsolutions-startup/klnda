/**
 * The routes that write or read files, run against the real R2-backed stores over in-memory
 * buckets (test/helpers/memoryObjectStore.ts).
 *
 * What is checked is where each file ends up and who can reach it: KYC documents only in the
 * private bucket and only through short-lived signed URLs, images in the public one, nothing left
 * behind when a submission fails or an image is replaced, and no base64 file in the database.
 */
import { describe, expect, it } from 'vitest'
import { KYC_READ_URL_TTL_SECONDS } from '../../src/lib/kycDocuments.js'
import { createAdminSession, createBusinessOwnerSession, createOwnerSession, createTestBusiness, unique } from '../helpers/fixtures.js'
import { buildTestApp, TEST_MEDIA_BASE_URL } from '../helpers/testApp.js'
import { testDb } from '../helpers/testDb.js'

const PDF = Buffer.from('%PDF-1.4\n% klnda test\n')
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0])

function asDataUrl(mimeType: string, bytes: Buffer): string {
  return `data:${mimeType};base64,${bytes.toString('base64')}`
}

async function insertCategory(): Promise<string> {
  const slug = `cat-${unique()}`
  await testDb().query(
    `INSERT INTO business_categories (slug, name_fr, name_en, icon, position, is_active) VALUES ($1, 'Test ' || $1::text, 'Test', 'scissors', 0, true)`,
    [slug],
  )
  return slug
}

function submission(categorySlug: string, overrides: Record<string, unknown> = {}) {
  return {
    name: 'Salon Stockage',
    categorySlug,
    phone: '+237 6 99 12 34 56',
    address: 'Rue Njo-Njo',
    area: 'Bonapriso',
    city: 'Douala',
    email: `contact-${unique()}@klnda.test`,
    logo: { dataUrl: asDataUrl('image/png', PNG) },
    rccm: { dataUrl: asDataUrl('application/pdf', PDF), mimeType: 'application/pdf' },
    niu: { dataUrl: asDataUrl('application/pdf', PDF), mimeType: 'application/pdf' },
    rccmNumber: 'RC/DLA/2024/B/1187',
    niuNumber: 'P042800001K',
    ...overrides,
  }
}

function multipartPng(): { payload: Buffer; headers: Record<string, string> } {
  const boundary = '----klndaStorageBoundary'
  const head = Buffer.from(
    `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="logo.png"\r\nContent-Type: image/png\r\n\r\n`,
    'utf8',
  )
  const tail = Buffer.from(`\r\n--${boundary}--\r\n`, 'utf8')
  return { payload: Buffer.concat([head, PNG, tail]), headers: { 'content-type': `multipart/form-data; boundary=${boundary}` } }
}

describe('onboarding submit with object storage (§9.0)', () => {
  it('puts the documents in the private bucket and the logo in the public one, and no file in the database', async () => {
    const { app, publicBucket, kycBucket } = buildTestApp({ objectStorage: true })
    const { cookie } = await createBusinessOwnerSession(app)

    const response = await app.inject({
      method: 'POST',
      url: '/api/pro/onboarding/submit',
      headers: { cookie },
      payload: submission(await insertCategory()),
    })
    expect(response.statusCode).toBe(201)
    const { id } = response.json()

    const documents = (await testDb().query<{ file_url: string }>('SELECT file_url FROM kyc_documents WHERE business_id = $1', [id])).rows
    expect(documents).toHaveLength(2)
    for (const { file_url } of documents) {
      expect(file_url).toMatch(new RegExp(`^object:kyc/${id}/`))
      expect(kycBucket!.objects.has(file_url.slice('object:'.length))).toBe(true)
    }

    const business = (await testDb().query<{ logo_url: string }>('SELECT logo_url FROM businesses WHERE id = $1', [id])).rows[0]
    expect(business?.logo_url.startsWith(`${TEST_MEDIA_BASE_URL}/businesses/${id}/logo-`)).toBe(true)
    expect(publicBucket!.objects.size).toBe(1)
    // Nothing identity-related ever lands in the public bucket.
    expect([...publicBucket!.objects.keys()].some((key) => key.startsWith('kyc/'))).toBe(false)
  })

  // The defeat case: a storage outage halfway through. The owner must be able to submit again, and
  // the document already stored must not stay in the bucket with no row and no retention rule.
  it('leaves nothing behind when an upload fails part-way', async () => {
    const { app, kycBucket } = buildTestApp({ objectStorage: true })
    const owner = await createBusinessOwnerSession(app)
    const categorySlug = await insertCategory()
    kycBucket!.failOnPutNumber = 2

    const failed = await app.inject({ method: 'POST', url: '/api/pro/onboarding/submit', headers: { cookie: owner.cookie }, payload: submission(categorySlug) })

    expect(failed.statusCode).toBe(500)
    expect(kycBucket!.objects.size).toBe(0)
    expect(kycBucket!.deleted).toHaveLength(1)
    const businesses = await testDb().query(
      'SELECT 1 FROM businesses b JOIN users u ON u.id = b.owner_user_id WHERE u.email = $1',
      [owner.email],
    )
    expect(businesses.rows).toHaveLength(0)

    kycBucket!.failOnPutNumber = undefined
    const retried = await app.inject({ method: 'POST', url: '/api/pro/onboarding/submit', headers: { cookie: owner.cookie }, payload: submission(categorySlug) })
    expect(retried.statusCode).toBe(201)
  })
})

describe('onboarding submit when the write fails (§9.0)', () => {
  // The defect the single statement closes: the business row written, its documents not, and the
  // owner shut out for good by one-business-per-owner. Now the write is all or nothing, and the
  // files it would have pointed at are deleted.
  it('writes nothing, keeps no file, and lets the owner submit again', async () => {
    let failWrites = true
    const { app, publicBucket, kycBucket } = buildTestApp({
      objectStorage: true,
      wrapDb: (db) => ({
        query: (text, params) =>
          failWrites && text.includes('INSERT INTO kyc_documents') ? Promise.reject(new Error('simulated database failure')) : db.query(text, params),
      }),
    })
    const owner = await createBusinessOwnerSession(app)
    const categorySlug = await insertCategory()

    const failed = await app.inject({ method: 'POST', url: '/api/pro/onboarding/submit', headers: { cookie: owner.cookie }, payload: submission(categorySlug) })

    expect(failed.statusCode).toBe(500)
    const businesses = await testDb().query('SELECT 1 FROM businesses b JOIN users u ON u.id = b.owner_user_id WHERE u.email = $1', [owner.email])
    expect(businesses.rows).toHaveLength(0)
    expect(kycBucket!.objects.size).toBe(0)
    expect(publicBucket!.objects.size).toBe(0)

    failWrites = false
    const retried = await app.inject({ method: 'POST', url: '/api/pro/onboarding/submit', headers: { cookie: owner.cookie }, payload: submission(categorySlug) })
    expect(retried.statusCode).toBe(201)
    const { id } = retried.json()
    const hours = await testDb().query('SELECT 1 FROM business_hours WHERE business_id = $1', [id])
    expect(hours.rows).toHaveLength(7)
  })
})

describe('reading the KYC documents', () => {
  async function businessWithStoredDocuments(app: ReturnType<typeof buildTestApp>['app']) {
    const { cookie } = await createBusinessOwnerSession(app)
    const response = await app.inject({
      method: 'POST',
      url: '/api/pro/onboarding/submit',
      headers: { cookie },
      payload: submission(await insertCategory()),
    })
    return { cookie, businessId: response.json().id as string }
  }

  it('gives the owner short-lived signed URLs, never the stored reference', async () => {
    const { app, kycBucket } = buildTestApp({ objectStorage: true })
    const { cookie } = await businessWithStoredDocuments(app)

    const response = await app.inject({ method: 'GET', url: '/api/pro/verification', headers: { cookie } })

    expect(response.statusCode).toBe(200)
    const urls = response.json().documents.map((document: { url: string }) => document.url)
    expect(urls).toHaveLength(2)
    for (const url of urls) {
      expect(url).toMatch(/^https:\/\/signed\.r2\.test\/kyc\//)
      expect(url).not.toContain('object:')
    }
    expect(kycBucket!.signed.every((signed) => signed.expiresInSeconds === KYC_READ_URL_TTL_SECONDS)).toBe(true)
    expect(kycBucket!.signed.every((signed) => signed.contentType === 'application/pdf')).toBe(true)
  })

  it('gives a reviewing admin signed URLs too', async () => {
    const { app } = buildTestApp({ objectStorage: true })
    const { businessId } = await businessWithStoredDocuments(app)
    const { cookie } = await createAdminSession(app)

    const response = await app.inject({ method: 'GET', url: `/api/admin/businesses/${businessId}`, headers: { cookie } })

    expect(response.statusCode).toBe(200)
    for (const document of response.json().documents) {
      expect(document.fileUrl).toMatch(/^https:\/\/signed\.r2\.test\/kyc\//)
    }
  })

  // Authorisation is the routes' job and does not change with storage: a stranger still gets no URL.
  it('signs nothing for someone who is not the owner or an admin', async () => {
    const { app, kycBucket } = buildTestApp({ objectStorage: true })
    const { businessId } = await businessWithStoredDocuments(app)
    const signedBefore = kycBucket!.signed.length
    const stranger = await createBusinessOwnerSession(app)

    const response = await app.inject({ method: 'GET', url: `/api/admin/businesses/${businessId}`, headers: { cookie: stranger.cookie } })

    expect(response.statusCode).toBe(403)
    expect(kycBucket!.signed.length).toBe(signedBefore)
  })
})

describe('replacing a profile image (§9.1)', () => {
  it('deletes the image it replaces, and only that one', async () => {
    const { app, publicBucket } = buildTestApp({ objectStorage: true })
    const business = await createTestBusiness()
    const { cookie } = await createOwnerSession(app, business.ownerEmail)

    const first = await app.inject({ method: 'POST', url: '/api/pro/profile/logo', headers: { ...multipartPng().headers, cookie }, payload: multipartPng().payload })
    const firstUrl: string = first.json().logoUrl
    const second = await app.inject({ method: 'POST', url: '/api/pro/profile/logo', headers: { ...multipartPng().headers, cookie }, payload: multipartPng().payload })
    const secondUrl: string = second.json().logoUrl

    expect(secondUrl).not.toBe(firstUrl)
    expect(publicBucket!.deleted).toEqual([firstUrl.slice(`${TEST_MEDIA_BASE_URL}/`.length)])
    expect(publicBucket!.objects.has(secondUrl.slice(`${TEST_MEDIA_BASE_URL}/`.length))).toBe(true)
  })
})

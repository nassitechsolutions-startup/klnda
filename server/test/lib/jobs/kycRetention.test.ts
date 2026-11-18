/**
 * The KYC retention rule: a year after a document stopped being needed, it is gone — from the
 * bucket and from the database — and a stored file with no row pointing at it is swept up too.
 *
 * Driven against the real ObjectKycDocumentStore over an in-memory bucket, so what is checked is
 * what actually happens to the files, not that a function was called.
 */
import { describe, expect, it } from 'vitest'
import { purgeExpiredKycDocuments, purgeOrphanKycDocuments } from '../../../src/lib/jobs/runJobs.js'
import { KYC_ORPHAN_GRACE_HOURS, KYC_RETENTION_DAYS } from '../../../src/lib/jobs/schedule.js'
import { ObjectKycDocumentStore } from '../../../src/lib/kycDocuments.js'
import { createOwnerSession, createTestBusiness } from '../../helpers/fixtures.js'
import { MemoryObjectStore } from '../../helpers/memoryObjectStore.js'
import { buildTestApp } from '../../helpers/testApp.js'
import { testDb } from '../../helpers/testDb.js'

const PDF = Buffer.from('%PDF-1.4\n% retention test\n')
const DAY_MS = 86_400_000

function daysAgo(days: number): Date {
  return new Date(Date.now() - days * DAY_MS)
}

function harness() {
  const bucket = new MemoryObjectStore()
  return { bucket, store: new ObjectKycDocumentStore(bucket) }
}

async function aBusiness(kycStatus: 'ATTENTE' | 'VALIDE' | 'REJETE', reviewedAt: Date | null = null) {
  const business = await createTestBusiness({ kycStatus })
  await testDb().query('UPDATE businesses SET kyc_reviewed_at = $2 WHERE id = $1', [business.businessId, reviewedAt])
  return business
}

/** Stores a document in the bucket and writes the row that points at it, as a submission does. */
async function aStoredDocument(store: ObjectKycDocumentStore, businessId: string, supersededAt: Date | null = null) {
  const reference = await store.save({ businessId, kind: 'RCCM', mimeType: 'application/pdf', bytes: PDF })
  await testDb().query(
    `INSERT INTO kyc_documents (business_id, kind, file_url, mime_type, size_bytes, superseded_at)
     VALUES ($1, 'RCCM', $2, 'application/pdf', $3, $4)`,
    [businessId, reference, PDF.length, supersededAt],
  )
  return reference
}

async function rowExists(reference: string): Promise<boolean> {
  return (await testDb().query('SELECT 1 FROM kyc_documents WHERE file_url = $1', [reference])).rows.length > 0
}

function keyOf(reference: string): string {
  return reference.slice('object:'.length)
}

describe('purgeExpiredKycDocuments', () => {
  it('deletes the file and the row of a dossier rejected more than a year ago', async () => {
    const { bucket, store } = harness()
    const business = await aBusiness('REJETE', daysAgo(KYC_RETENTION_DAYS + 1))
    const reference = await aStoredDocument(store, business.businessId)

    const result = await purgeExpiredKycDocuments(testDb(), store)

    expect(result.processed).toBeGreaterThanOrEqual(1)
    expect(bucket.objects.has(keyOf(reference))).toBe(false)
    expect(await rowExists(reference)).toBe(false)
  })

  it('keeps a dossier rejected less than a year ago, which can still be sent again', async () => {
    const { bucket, store } = harness()
    const business = await aBusiness('REJETE', daysAgo(KYC_RETENTION_DAYS - 1))
    const reference = await aStoredDocument(store, business.businessId)

    await purgeExpiredKycDocuments(testDb(), store)

    expect(bucket.objects.has(keyOf(reference))).toBe(true)
    expect(await rowExists(reference)).toBe(true)
  })

  // The clock starts when a document stops being needed, not at the upload: an approved business
  // reviewed years ago is still using its documents.
  it('keeps the documents of an approved business and of one under review, however old', async () => {
    const { bucket, store } = harness()
    const approved = await aBusiness('VALIDE', daysAgo(KYC_RETENTION_DAYS * 3))
    const pending = await aBusiness('ATTENTE')
    const approvedReference = await aStoredDocument(store, approved.businessId)
    const pendingReference = await aStoredDocument(store, pending.businessId)

    await purgeExpiredKycDocuments(testDb(), store)

    expect(bucket.objects.has(keyOf(approvedReference))).toBe(true)
    expect(bucket.objects.has(keyOf(pendingReference))).toBe(true)
  })

  it('deletes a document replaced more than a year ago, and only that one', async () => {
    const { bucket, store } = harness()
    const business = await aBusiness('VALIDE', daysAgo(10))
    const replaced = await aStoredDocument(store, business.businessId, daysAgo(KYC_RETENTION_DAYS + 1))
    const recentlyReplaced = await aStoredDocument(store, business.businessId, daysAgo(30))

    await purgeExpiredKycDocuments(testDb(), store)

    expect(bucket.objects.has(keyOf(replaced))).toBe(false)
    expect(bucket.objects.has(keyOf(recentlyReplaced))).toBe(true)
  })

  it('deletes the documents of a business closed more than a year ago', async () => {
    const { bucket, store } = harness()
    const business = await aBusiness('VALIDE', daysAgo(KYC_RETENTION_DAYS * 2))
    const reference = await aStoredDocument(store, business.businessId)
    await testDb().query('UPDATE businesses SET deleted_at = $2 WHERE id = $1', [business.businessId, daysAgo(KYC_RETENTION_DAYS + 1)])

    await purgeExpiredKycDocuments(testDb(), store)

    expect(bucket.objects.has(keyOf(reference))).toBe(false)
    expect(await rowExists(reference)).toBe(false)
  })

  // The defeat case: the bucket refuses the delete. The row must stay, so the next run tries again;
  // deleting it anyway would leave the file in the bucket with nothing left that points at it.
  it('keeps the row when the file cannot be deleted, so the next run retries', async () => {
    const { bucket, store } = harness()
    const business = await aBusiness('REJETE', daysAgo(KYC_RETENTION_DAYS + 1))
    const reference = await aStoredDocument(store, business.businessId)
    const realDelete = bucket.delete.bind(bucket)
    bucket.delete = async () => {
      throw new Error('simulated storage outage')
    }

    await expect(purgeExpiredKycDocuments(testDb(), store)).rejects.toThrow('simulated storage outage')
    expect(await rowExists(reference)).toBe(true)

    bucket.delete = realDelete
    await purgeExpiredKycDocuments(testDb(), store)
    expect(await rowExists(reference)).toBe(false)
    expect(bucket.objects.has(keyOf(reference))).toBe(false)
  })
})

describe('purgeOrphanKycDocuments', () => {
  it('deletes a stored file no row points at, once it is past the grace period', async () => {
    const { bucket, store } = harness()
    const business = await aBusiness('ATTENTE')
    const orphan = await store.save({ businessId: business.businessId, kind: 'NIU', mimeType: 'application/pdf', bytes: PDF })
    bucket.age(keyOf(orphan), new Date(Date.now() - (KYC_ORPHAN_GRACE_HOURS + 1) * 3_600_000))

    const result = await purgeOrphanKycDocuments(testDb(), store)

    expect(result.processed).toBe(1)
    expect(bucket.objects.has(keyOf(orphan))).toBe(false)
  })

  // A submission stores its files before writing its rows: a fresh file with no row yet may belong
  // to one in flight, and must survive.
  it('leaves a recent file alone even without a row', async () => {
    const { bucket, store } = harness()
    const business = await aBusiness('ATTENTE')
    const fresh = await store.save({ businessId: business.businessId, kind: 'NIU', mimeType: 'application/pdf', bytes: PDF })

    await purgeOrphanKycDocuments(testDb(), store)

    expect(bucket.objects.has(keyOf(fresh))).toBe(true)
  })

  it('never deletes a file a row still points at, however old', async () => {
    const { bucket, store } = harness()
    const business = await aBusiness('VALIDE', daysAgo(400))
    const referenced = await aStoredDocument(store, business.businessId)
    bucket.age(keyOf(referenced), daysAgo(400))

    const result = await purgeOrphanKycDocuments(testDb(), store)

    expect(result.processed).toBe(0)
    expect(bucket.objects.has(keyOf(referenced))).toBe(true)
  })

  it('looks only under the KYC prefix of the bucket', async () => {
    const { bucket, store } = harness()
    await bucket.put({ key: 'other/notes.txt', body: Buffer.from('x'), contentType: 'text/plain' })
    bucket.age('other/notes.txt', daysAgo(400))

    await purgeOrphanKycDocuments(testDb(), store)

    expect(bucket.objects.has('other/notes.txt')).toBe(true)
  })
})

describe('resubmitting a dossier whose documents expired (§9.3)', () => {
  it('is refused with a code the screen can explain, and leaves the status alone', async () => {
    const { app } = buildTestApp()
    const business = await aBusiness('REJETE', daysAgo(KYC_RETENTION_DAYS + 1))
    const { cookie } = await createOwnerSession(app, business.ownerEmail)
    await testDb().query('DELETE FROM kyc_documents WHERE business_id = $1', [business.businessId])

    const response = await app.inject({ method: 'POST', url: '/api/pro/verification/resubmit', headers: { cookie } })

    expect(response.statusCode).toBe(409)
    expect(response.json()).toEqual({ error: { code: 'KYC_DOCUMENTS_EXPIRED' } })
    const status = await testDb().query<{ kyc_status: string }>('SELECT kyc_status FROM businesses WHERE id = $1', [business.businessId])
    expect(status.rows[0]?.kyc_status).toBe('REJETE')
  })
})

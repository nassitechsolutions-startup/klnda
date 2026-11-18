import { describe, expect, it } from 'vitest'
import { InlineKycDocumentStore, KYC_READ_URL_TTL_SECONDS, ObjectKycDocumentStore } from '../../src/lib/kycDocuments.js'
import { MemoryObjectStore } from '../helpers/memoryObjectStore.js'

const PDF = Buffer.from('%PDF-1.4 test document')
const BUSINESS_ID = '00000000-0000-4000-8000-000000000001'

describe('ObjectKycDocumentStore', () => {
  it('stores the document privately and keeps only a reference, never a readable URL', async () => {
    const bucket = new MemoryObjectStore()
    const store = new ObjectKycDocumentStore(bucket)

    const reference = await store.save({ businessId: BUSINESS_ID, kind: 'RCCM', mimeType: 'application/pdf', bytes: PDF })

    expect(reference).toMatch(new RegExp(`^object:kyc/${BUSINESS_ID}/rccm-[0-9a-f-]{36}\\.pdf$`))
    const [key, object] = [...bucket.objects.entries()][0]!
    expect(`object:${key}`).toBe(reference)
    expect(object.body.equals(PDF)).toBe(true)
    expect(object.contentType).toBe('application/pdf')
    expect(object.cacheControl).toBe('private, no-store')
  })

  // A key that could be derived from the business id and the kind would let anyone who learns one
  // signed URL's shape guess the others.
  it('gives two uploads of the same kind different keys', async () => {
    const store = new ObjectKycDocumentStore(new MemoryObjectStore())
    const first = await store.save({ businessId: BUSINESS_ID, kind: 'NIU', mimeType: 'application/pdf', bytes: PDF })
    const second = await store.save({ businessId: BUSINESS_ID, kind: 'NIU', mimeType: 'application/pdf', bytes: PDF })
    expect(first).not.toBe(second)
  })

  it('reads a stored document through a short-lived URL that fixes its type', async () => {
    const bucket = new MemoryObjectStore()
    const store = new ObjectKycDocumentStore(bucket)
    const reference = await store.save({ businessId: BUSINESS_ID, kind: 'RCCM', mimeType: 'image/jpeg', bytes: Buffer.from([0xff, 0xd8, 0xff]) })

    const url = await store.readUrl({ reference, mimeType: 'image/jpeg' })

    expect(url).toMatch(/^https:\/\/signed\.r2\.test\/kyc\//)
    expect(bucket.signed).toEqual([
      {
        key: reference.slice('object:'.length),
        expiresInSeconds: KYC_READ_URL_TTL_SECONDS,
        contentType: 'image/jpeg',
        contentDisposition: 'inline; filename="document.jpg"',
      },
    ])
    expect(KYC_READ_URL_TTL_SECONDS).toBeLessThanOrEqual(10 * 60)
  })

  it('still serves a document saved as a data URL before object storage existed', async () => {
    const store = new ObjectKycDocumentStore(new MemoryObjectStore())
    const legacy = 'data:application/pdf;base64,JVBERi0='
    expect(await store.readUrl({ reference: legacy, mimeType: 'application/pdf' })).toBe(legacy)
  })

  it('refuses a type it was never meant to hold', async () => {
    const store = new ObjectKycDocumentStore(new MemoryObjectStore())
    await expect(store.save({ businessId: BUSINESS_ID, kind: 'RCCM', mimeType: 'text/html', bytes: PDF })).rejects.toThrow(/cannot store text\/html/)
  })

  it('deletes only what it stored', async () => {
    const bucket = new MemoryObjectStore()
    const store = new ObjectKycDocumentStore(bucket)
    const reference = await store.save({ businessId: BUSINESS_ID, kind: 'RCCM', mimeType: 'application/pdf', bytes: PDF })

    await store.remove('data:application/pdf;base64,JVBERi0=')
    expect(bucket.deleted).toEqual([])

    await store.remove(reference)
    expect(bucket.deleted).toEqual([reference.slice('object:'.length)])
    expect(bucket.objects.size).toBe(0)
  })
})

describe('InlineKycDocumentStore', () => {
  it('keeps the document in the reference itself', async () => {
    const store = new InlineKycDocumentStore()
    const reference = await store.save({ businessId: BUSINESS_ID, kind: 'RCCM', mimeType: 'application/pdf', bytes: PDF })
    expect(reference).toBe(`data:application/pdf;base64,${PDF.toString('base64')}`)
    expect(await store.readUrl({ reference, mimeType: 'application/pdf' })).toBe(reference)
  })

  // Pointing a deployment without a bucket at a database written by one with a bucket must fail
  // loudly, not hand the browser a bare key that looks like a link and opens nothing.
  it('refuses to turn a stored-object reference into a broken link', async () => {
    const store = new InlineKycDocumentStore()
    await expect(store.readUrl({ reference: 'object:kyc/x/rccm.pdf', mimeType: 'application/pdf' })).rejects.toThrow(/no object storage/)
  })
})

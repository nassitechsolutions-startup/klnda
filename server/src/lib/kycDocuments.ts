import { randomUUID } from 'node:crypto'
import { DOC_EXTENSION_BY_TYPE } from './kycFiles.js'
import { R2ObjectStore, type ObjectStore } from './objectStorage.js'
import type { StorageConfig } from './storageConfig.js'

/**
 * Where the KYC documents live (spec §9.0): the RCCM and the NIU, a business's registration and
 * tax identity. Unlike logos, nobody but the business itself and an admin reviewing the file may
 * read them.
 *
 * `kyc_documents.file_url` holds a *reference*, never something a browser can open on its own:
 *
 *   object:<key>   the document is in the private bucket. Turned into a signed URL valid for a few
 *                  minutes each time an authorised caller asks for it, so a link copied out of the
 *                  admin screen, a log or a browser history stops working on its own.
 *   data:...       saved before object storage existed. Returned as is, since it already is the
 *                  document; new uploads never take this form once a bucket is configured.
 *
 * The authorisation itself stays in the routes (requirePro, requireAdmin): this module only
 * decides how an already-authorised reader reaches the bytes.
 */
export interface KycDocumentStore {
  /** Stores the document and returns the reference to keep in kyc_documents.file_url. */
  save(params: { businessId: string; kind: KycDocumentKind; mimeType: string; bytes: Buffer }): Promise<string>
  /** A URL the caller's browser can open now, for a reference this or an earlier store wrote. */
  readUrl(params: { reference: string; mimeType: string }): Promise<string>
  /** Deletes a stored document. A legacy data URL has nothing to delete outside its row. */
  remove(reference: string): Promise<void>
  /**
   * Every document held outside the database, with when it was stored — what the orphan sweep
   * compares against kyc_documents. Empty for the inline store, whose documents live in their rows.
   */
  listStored(): Promise<{ reference: string; storedAt: Date }[]>
}

/**
 * The store a process should use: the private bucket when storage is configured, data URLs
 * otherwise. Shared by the API and the scheduled jobs, so both always agree on where documents are.
 */
export function kycDocumentStoreFor(storage: StorageConfig | undefined): KycDocumentStore {
  if (!storage) return new InlineKycDocumentStore()
  return new ObjectKycDocumentStore(new R2ObjectStore({ ...storage, bucket: storage.kycBucket }))
}

export type KycDocumentKind = 'RCCM' | 'NIU'

/**
 * Short on purpose: long enough to open the document after loading the screen, short enough that
 * a leaked link is worthless almost at once. The admin screen fetches a fresh one on every load.
 */
export const KYC_READ_URL_TTL_SECONDS = 5 * 60

const OBJECT_PREFIX = 'object:'

/** Pre-object-storage behaviour, kept for local development and the tests: the reference is the document. */
export class InlineKycDocumentStore implements KycDocumentStore {
  async save({ mimeType, bytes }: { businessId: string; kind: KycDocumentKind; mimeType: string; bytes: Buffer }): Promise<string> {
    return `data:${mimeType};base64,${bytes.toString('base64')}`
  }

  async readUrl({ reference }: { reference: string; mimeType: string }): Promise<string> {
    if (reference.startsWith(OBJECT_PREFIX)) {
      // A document saved by a deployment with a bucket, read by one without: there is no way to
      // reach it from here, and returning the bare key would hand the browser a broken link.
      throw new Error('This deployment has no object storage configured, so it cannot read a stored KYC document.')
    }
    return reference
  }

  async remove(): Promise<void> {}

  async listStored(): Promise<{ reference: string; storedAt: Date }[]> {
    return []
  }
}

/** Where every KYC document key starts, so a sweep never touches anything else in the bucket. */
const KYC_KEY_PREFIX = 'kyc/'

export class ObjectKycDocumentStore implements KycDocumentStore {
  constructor(
    private readonly store: ObjectStore,
    private readonly ttlSeconds: number = KYC_READ_URL_TTL_SECONDS,
  ) {}

  async save({ businessId, kind, mimeType, bytes }: { businessId: string; kind: KycDocumentKind; mimeType: string; bytes: Buffer }): Promise<string> {
    const extension = DOC_EXTENSION_BY_TYPE[mimeType]
    if (!extension) throw new Error(`ObjectKycDocumentStore cannot store ${mimeType}: validate the document first`)

    // A random component, so a key cannot be derived from a business id and a kind.
    const key = `${KYC_KEY_PREFIX}${businessId}/${kind.toLowerCase()}-${randomUUID()}.${extension}`
    await this.store.put({ key, body: bytes, contentType: mimeType, cacheControl: 'private, no-store' })
    return `${OBJECT_PREFIX}${key}`
  }

  async readUrl({ reference, mimeType }: { reference: string; mimeType: string }): Promise<string> {
    if (!reference.startsWith(OBJECT_PREFIX)) return reference
    const key = reference.slice(OBJECT_PREFIX.length)
    const extension = DOC_EXTENSION_BY_TYPE[mimeType] ?? 'bin'
    return this.store.signedReadUrl({
      key,
      expiresInSeconds: this.ttlSeconds,
      // The stored type, not one the caller chose: the document opens as the PDF or JPEG it was
      // validated as, never as HTML.
      contentType: mimeType,
      contentDisposition: `inline; filename="document.${extension}"`,
    })
  }

  async remove(reference: string): Promise<void> {
    if (!reference.startsWith(OBJECT_PREFIX)) return
    await this.store.delete(reference.slice(OBJECT_PREFIX.length))
  }

  async listStored(): Promise<{ reference: string; storedAt: Date }[]> {
    const objects = await this.store.list(KYC_KEY_PREFIX)
    return objects.map((object) => ({ reference: `${OBJECT_PREFIX}${object.key}`, storedAt: object.lastModified }))
  }
}

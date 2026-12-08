import { randomUUID } from 'node:crypto'
import type { ObjectStore } from './objectStorage.js'

/**
 * Where business images live: logos and banners, which are public by nature — they are shown on
 * the business's public page to anyone.
 *
 * Two implementations. ObjectImageStore is the real one: the image goes to a public R2 bucket
 * served from its own domain, and the database keeps only its https URL. DataUrlImageStore inlines
 * the bytes as a `data:` URL; it remains for local development and the tests, and production
 * refuses it (env.ts), because a 4 MB banner becomes about 5.3 MB of base64 text in Postgres and
 * every page load carries it out again.
 *
 * Callers store whatever string `put` returns and never look inside it, so images saved as data
 * URLs before object storage existed keep displaying.
 */
export interface StoredImage {
  /** Directly usable as an <img> src, whatever the backing store is. */
  url: string
}

export interface ImageStore {
  /** `ownerId`: the business the logo or banner belongs to, or the category the photo illustrates. */
  put(params: { kind: ImageKind; ownerId: string; contentType: string; bytes: Buffer }): Promise<StoredImage>
  /**
   * Deletes an image this store wrote, once nothing points at it any more. A URL from elsewhere
   * — a data URL saved before object storage existed, another store's — is left alone.
   */
  remove(url: string): Promise<void>
}

export type ImageKind = 'logo' | 'banner' | 'category'

/**
 * Limits from the mockup's own copy, repeated server-side because the client's checks are a
 * courtesy and not a control (ASVS L3 V1/V2).
 */
export const IMAGE_LIMITS: Record<ImageKind, { maxBytes: number }> = {
  logo: { maxBytes: 2 * 1024 * 1024 },
  banner: { maxBytes: 4 * 1024 * 1024 },
  // A category card's photo, set by an admin; the site crops and compresses it first, like a banner.
  category: { maxBytes: 4 * 1024 * 1024 },
}

export const ACCEPTED_IMAGE_TYPES = ['image/jpeg', 'image/png'] as const

/**
 * Magic-number prefixes for the two accepted formats.
 *
 * The declared Content-Type is attacker-controlled, so it is checked *and* the bytes are read. A
 * file claiming to be a PNG that does not start like one is refused: without this, the endpoint
 * would happily store anything at all under an image URL that the public page then serves.
 */
const MAGIC_NUMBERS: { type: string; prefix: number[] }[] = [
  { type: 'image/jpeg', prefix: [0xff, 0xd8, 0xff] },
  { type: 'image/png', prefix: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] },
]

export function sniffImageType(bytes: Buffer): string | null {
  for (const candidate of MAGIC_NUMBERS) {
    if (bytes.length < candidate.prefix.length) continue
    if (candidate.prefix.every((byte, index) => bytes[index] === byte)) return candidate.type
  }
  return null
}

export type ImageRejection = 'type' | 'size' | 'contentMismatch' | 'empty'

/**
 * Validates an upload before it reaches the store.
 *
 * The order matters. An empty file is reported as empty rather than as a type mismatch, the size
 * is checked before the bytes are examined, and the declared type has to agree with what the
 * bytes actually are — a mismatch is its own answer, so the log says "this claimed to be a PNG"
 * rather than the vaguer "unsupported format".
 */
export function validateUpload(params: { kind: ImageKind; contentType: string; bytes: Buffer }): ImageRejection | null {
  if (params.bytes.length === 0) return 'empty'
  if (!(ACCEPTED_IMAGE_TYPES as readonly string[]).includes(params.contentType)) return 'type'
  if (params.bytes.length > IMAGE_LIMITS[params.kind].maxBytes) return 'size'

  const sniffed = sniffImageType(params.bytes)
  if (sniffed === null || sniffed !== params.contentType) return 'contentMismatch'
  return null
}

/**
 * Local development and tests only: the image becomes a `data:` URL held in the column it is
 * assigned to. Production refuses to start without object storage (lib/storageConfig.ts), so it
 * never reaches this store.
 */
export class DataUrlImageStore implements ImageStore {
  async put(params: { kind: ImageKind; ownerId: string; contentType: string; bytes: Buffer }): Promise<StoredImage> {
    return { url: `data:${params.contentType};base64,${params.bytes.toString('base64')}` }
  }

  /** Nothing to delete: the bytes live in the column, and go when the column is overwritten. */
  async remove(): Promise<void> {}
}

/** Keyed by ACCEPTED_IMAGE_TYPES itself, so a type added there cannot be missing here. */
const EXTENSION_BY_TYPE: Readonly<Record<(typeof ACCEPTED_IMAGE_TYPES)[number], string>> = { 'image/jpeg': 'jpg', 'image/png': 'png' }

/**
 * Images in a public bucket, served from `publicBaseUrl` (the bucket's custom domain).
 *
 * The key carries a random UUID, so a new upload is a new URL: caches can keep an image for a
 * year without ever showing a stale one, and nobody can list a business's images by guessing.
 */
export class ObjectImageStore implements ImageStore {
  private readonly baseUrl: string

  constructor(
    private readonly store: ObjectStore,
    publicBaseUrl: string,
  ) {
    this.baseUrl = publicBaseUrl.replace(/\/+$/, '')
  }

  async put({ kind, ownerId, contentType, bytes }: { kind: ImageKind; ownerId: string; contentType: string; bytes: Buffer }): Promise<StoredImage> {
    const extension = (EXTENSION_BY_TYPE as Readonly<Record<string, string>>)[contentType]
    if (!extension) throw new Error(`ObjectImageStore cannot store ${contentType}: validate the upload first`)

    const key = kind === 'category' ? `categories/${ownerId}/photo-${randomUUID()}.${extension}` : `businesses/${ownerId}/${kind}-${randomUUID()}.${extension}`
    await this.store.put({ key, body: bytes, contentType, cacheControl: 'public, max-age=31536000, immutable' })
    return { url: `${this.baseUrl}/${key}` }
  }

  async remove(url: string): Promise<void> {
    const prefix = `${this.baseUrl}/`
    if (!url.startsWith(prefix)) return
    await this.store.delete(url.slice(prefix.length))
  }
}

/** The API's error code for an upload validateUpload refused. */
export function uploadErrorCode(rejection: 'type' | 'size' | 'contentMismatch' | 'empty'): string {
  switch (rejection) {
    case 'type':
      return 'FILE_TYPE_UNSUPPORTED'
    case 'size':
      return 'FILE_TOO_LARGE'
    case 'contentMismatch':
      return 'FILE_CONTENT_MISMATCH'
    case 'empty':
      return 'FILE_EMPTY'
  }
}

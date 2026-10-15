/**
 * Where business images live.
 *
 * This interface is the seam for object storage. Today the only implementation inlines the bytes
 * as a `data:` URL, which is what the KYC documents of §9.0 already do, so nothing new is being
 * invented here. It is a stopgap with a known ceiling: a 4 MB banner becomes about 5.3 MB of
 * base64 text in Postgres, so the database grows by megabytes per business and every page load
 * carries that payload out of it again.
 *
 * The replacement is an S3-compatible store, Cloudflare R2 being the intended one. When it
 * arrives only this file changes: callers store whatever string `put` returns and never look
 * inside it, which is exactly why the return type is an opaque URL rather than a key plus a
 * bucket.
 */
export interface StoredImage {
  /** Directly usable as an <img> src, whatever the backing store is. */
  url: string
}

export interface ImageStore {
  put(params: { kind: ImageKind; businessId: string; contentType: string; bytes: Buffer }): Promise<StoredImage>
}

export type ImageKind = 'logo' | 'banner'

/**
 * Limits from the mockup's own copy, repeated server-side because the client's checks are a
 * courtesy and not a control (ASVS L3 V1/V2).
 */
export const IMAGE_LIMITS: Record<ImageKind, { maxBytes: number }> = {
  logo: { maxBytes: 2 * 1024 * 1024 },
  banner: { maxBytes: 4 * 1024 * 1024 },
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
 * Stopgap store: the image becomes a `data:` URL held in the column it is assigned to.
 *
 * Same approach as the KYC documents of §9.0, and the same note applies — `businesses.logo_url`
 * is usable by an <img> today and only needs swapping for an https URL later, with no schema or
 * consumer change.
 */
export class DataUrlImageStore implements ImageStore {
  async put(params: { kind: ImageKind; businessId: string; contentType: string; bytes: Buffer }): Promise<StoredImage> {
    return { url: `data:${params.contentType};base64,${params.bytes.toString('base64')}` }
  }
}

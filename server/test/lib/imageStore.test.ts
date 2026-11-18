import { describe, expect, it } from 'vitest'
import { DataUrlImageStore, IMAGE_LIMITS, ObjectImageStore, sniffImageType, validateUpload } from '../../src/lib/imageStore.js'
import { MemoryObjectStore } from '../helpers/memoryObjectStore.js'

const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
const JPEG_MAGIC = Buffer.from([0xff, 0xd8, 0xff, 0xe0])

function png(byteLength = 64): Buffer {
  return Buffer.concat([PNG_MAGIC, Buffer.alloc(Math.max(0, byteLength - PNG_MAGIC.length))])
}

function jpeg(byteLength = 64): Buffer {
  return Buffer.concat([JPEG_MAGIC, Buffer.alloc(Math.max(0, byteLength - JPEG_MAGIC.length))])
}

describe('sniffImageType', () => {
  it('recognises the two accepted formats by their magic numbers', () => {
    expect(sniffImageType(png())).toBe('image/png')
    expect(sniffImageType(jpeg())).toBe('image/jpeg')
  })

  it('returns null for anything else', () => {
    expect(sniffImageType(Buffer.from('GIF89a'))).toBeNull()
    expect(sniffImageType(Buffer.from('%PDF-1.7'))).toBeNull()
    expect(sniffImageType(Buffer.from('<?php'))).toBeNull()
  })

  it('does not read past the end of a truncated file', () => {
    expect(sniffImageType(Buffer.from([0x89, 0x50]))).toBeNull()
    expect(sniffImageType(Buffer.alloc(0))).toBeNull()
  })
})

describe('validateUpload', () => {
  it('accepts a PNG and a JPEG within the limit', () => {
    expect(validateUpload({ kind: 'logo', contentType: 'image/png', bytes: png() })).toBeNull()
    expect(validateUpload({ kind: 'banner', contentType: 'image/jpeg', bytes: jpeg() })).toBeNull()
  })

  it('reports an empty file as empty rather than as a format problem', () => {
    expect(validateUpload({ kind: 'logo', contentType: 'image/png', bytes: Buffer.alloc(0) })).toBe('empty')
  })

  it.each(['image/gif', 'image/webp', 'application/pdf', 'text/html'])('refuses the declared type %s', (contentType) => {
    expect(validateUpload({ kind: 'logo', contentType, bytes: png() })).toBe('type')
  })

  // The two assets carry different limits, straight from the copy the mockup shows the user.
  it('applies the per-asset size limit', () => {
    const overLogo = png(IMAGE_LIMITS.logo.maxBytes + 1)
    expect(validateUpload({ kind: 'logo', contentType: 'image/png', bytes: overLogo })).toBe('size')
    // The same file is fine as a banner, whose ceiling is higher.
    expect(validateUpload({ kind: 'banner', contentType: 'image/png', bytes: overLogo })).toBeNull()

    expect(validateUpload({ kind: 'banner', contentType: 'image/png', bytes: png(IMAGE_LIMITS.banner.maxBytes + 1) })).toBe('size')
  })

  // The heart of it: Content-Type is attacker-controlled. Without reading the bytes, this
  // endpoint would store anything at all under a URL the public page then serves.
  it('refuses a file whose bytes contradict its declared type', () => {
    const phpDisguisedAsPng = Buffer.from('<?php system($_GET["c"]); ?>')

    expect(validateUpload({ kind: 'logo', contentType: 'image/png', bytes: phpDisguisedAsPng })).toBe('contentMismatch')
  })

  it('refuses a real JPEG declared as a PNG', () => {
    expect(validateUpload({ kind: 'logo', contentType: 'image/png', bytes: jpeg() })).toBe('contentMismatch')
  })

  // Size before content, so a 10 MB payload is refused on weight without being examined.
  it('reports size before looking at the bytes', () => {
    const hugeNonImage = Buffer.alloc(IMAGE_LIMITS.logo.maxBytes + 1, 0x41)

    expect(validateUpload({ kind: 'logo', contentType: 'image/png', bytes: hugeNonImage })).toBe('size')
  })
})

describe('DataUrlImageStore', () => {
  it('returns a data URL usable directly as an img src', async () => {
    const stored = await new DataUrlImageStore().put({
      kind: 'logo',
      businessId: 'b1',
      contentType: 'image/png',
      bytes: PNG_MAGIC,
    })

    expect(stored.url).toBe(`data:image/png;base64,${PNG_MAGIC.toString('base64')}`)
  })

  // Callers store whatever string comes back and never look inside it, which is what lets the
  // S3/R2 implementation replace this one without touching a route.
  it('exposes nothing but a url', async () => {
    const stored = await new DataUrlImageStore().put({ kind: 'banner', businessId: 'b1', contentType: 'image/jpeg', bytes: JPEG_MAGIC })

    expect(Object.keys(stored)).toEqual(['url'])
  })
})

describe('ObjectImageStore', () => {
  const BUSINESS_ID = '00000000-0000-4000-8000-000000000002'

  it('stores the image in the public bucket and returns its public URL', async () => {
    const bucket = new MemoryObjectStore()
    const store = new ObjectImageStore(bucket, 'https://media.klnda.test/')

    const stored = await store.put({ kind: 'logo', businessId: BUSINESS_ID, contentType: 'image/png', bytes: png() })

    expect(stored.url).toMatch(new RegExp(`^https://media\\.klnda\\.test/businesses/${BUSINESS_ID}/logo-[0-9a-f-]{36}\\.png$`))
    const object = bucket.objects.get(stored.url.slice('https://media.klnda.test/'.length))
    expect(object?.contentType).toBe('image/png')
    // A new upload is a new URL, so a year-long cache never shows a stale image.
    expect(object?.cacheControl).toBe('public, max-age=31536000, immutable')
  })

  it('refuses a type the upload checks should already have stopped', async () => {
    const store = new ObjectImageStore(new MemoryObjectStore(), 'https://media.klnda.test')
    await expect(store.put({ kind: 'logo', businessId: BUSINESS_ID, contentType: 'image/svg+xml', bytes: png() })).rejects.toThrow(/cannot store/)
  })

  // A data URL saved before object storage, or an address on someone else's host, is not this
  // store's to delete — and a crafted value must not reach the bucket as a key.
  it('deletes only images it wrote', async () => {
    const bucket = new MemoryObjectStore()
    const store = new ObjectImageStore(bucket, 'https://media.klnda.test')
    const stored = await store.put({ kind: 'banner', businessId: BUSINESS_ID, contentType: 'image/jpeg', bytes: jpeg() })

    await store.remove('data:image/png;base64,iVBORw0KGgo=')
    await store.remove('https://elsewhere.test/businesses/x/logo.png')
    expect(bucket.deleted).toEqual([])

    await store.remove(stored.url)
    expect(bucket.deleted).toEqual([stored.url.slice('https://media.klnda.test/'.length)])
  })
})

import { describe, expect, it } from 'vitest'
import { R2ObjectStore } from '../../src/lib/objectStorage.js'

/**
 * Signing is local computation, so the real R2 client is exercised here without a network or an
 * account. Uploads and deletes need the service itself and are checked against a real bucket when
 * the deployment is set up.
 */
describe('R2ObjectStore.signedReadUrl', () => {
  const store = new R2ObjectStore({
    endpoint: 'https://account123.r2.cloudflarestorage.com',
    accessKeyId: 'AKIDEXAMPLE',
    secretAccessKey: 'super-secret-signing-key',
    bucket: 'klnda-kyc',
  })

  it('signs a read of one object, for a limited time, with the response type fixed', async () => {
    const url = new URL(
      await store.signedReadUrl({
        key: 'kyc/business/rccm-1.pdf',
        expiresInSeconds: 300,
        contentType: 'application/pdf',
        contentDisposition: 'inline; filename="document.pdf"',
      }),
    )

    expect(url.protocol).toBe('https:')
    expect(url.hostname).toContain('account123.r2.cloudflarestorage.com')
    expect(`${url.hostname}${url.pathname}`).toContain('klnda-kyc')
    expect(url.pathname).toContain('kyc/business/rccm-1.pdf')
    expect(url.searchParams.get('X-Amz-Expires')).toBe('300')
    expect(url.searchParams.get('X-Amz-Signature')).toMatch(/^[0-9a-f]{64}$/)
    expect(url.searchParams.get('response-content-type')).toBe('application/pdf')
    expect(url.searchParams.get('response-content-disposition')).toBe('inline; filename="document.pdf"')
    expect(url.searchParams.get('response-cache-control')).toBe('private, no-store')
  })

  // The URL ends up in a browser, its history and possibly a log: the key id is public by design,
  // the secret must never appear.
  it('never carries the secret key', async () => {
    const url = await store.signedReadUrl({
      key: 'kyc/business/niu-1.pdf',
      expiresInSeconds: 300,
      contentType: 'application/pdf',
      contentDisposition: 'inline',
    })
    expect(url).not.toContain('super-secret-signing-key')
  })
})

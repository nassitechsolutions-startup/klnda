import { describe, expect, it } from 'vitest'
import { parseStorageConfig, STORAGE_VARIABLES } from '../../src/lib/storageConfig.js'

const COMPLETE: Record<string, string> = {
  R2_ENDPOINT: 'https://account.r2.cloudflarestorage.com',
  R2_ACCESS_KEY_ID: 'access-key',
  R2_SECRET_ACCESS_KEY: 'secret-key',
  R2_PUBLIC_BUCKET: 'klnda-media',
  R2_PUBLIC_BASE_URL: 'https://media.klnda.cm',
  R2_KYC_BUCKET: 'klnda-kyc',
}

function reader(values: Record<string, string | undefined>) {
  return (name: string) => values[name]
}

describe('parseStorageConfig', () => {
  it('reads a complete configuration', () => {
    expect(parseStorageConfig(reader(COMPLETE), true)).toEqual({
      endpoint: COMPLETE.R2_ENDPOINT,
      accessKeyId: COMPLETE.R2_ACCESS_KEY_ID,
      secretAccessKey: COMPLETE.R2_SECRET_ACCESS_KEY,
      publicBucket: COMPLETE.R2_PUBLIC_BUCKET,
      publicBaseUrl: COMPLETE.R2_PUBLIC_BASE_URL,
      kycBucket: COMPLETE.R2_KYC_BUCKET,
    })
  })

  it('falls back to inline storage only outside production', () => {
    expect(parseStorageConfig(reader({}), false)).toBeUndefined()
    expect(() => parseStorageConfig(reader({}), true)).toThrow(/required in production/)
  })

  // Half a configuration would split the files between the bucket and the database.
  it('refuses a partial configuration, naming what is missing', () => {
    for (const name of STORAGE_VARIABLES) {
      const partial = { ...COMPLETE, [name]: undefined }
      expect(() => parseStorageConfig(reader(partial), false)).toThrow(new RegExp(name))
    }
  })

  it('refuses a non-https endpoint or public URL', () => {
    expect(() => parseStorageConfig(reader({ ...COMPLETE, R2_ENDPOINT: 'http://account.r2.cloudflarestorage.com' }), false)).toThrow(/R2_ENDPOINT/)
    expect(() => parseStorageConfig(reader({ ...COMPLETE, R2_PUBLIC_BASE_URL: 'media.klnda.cm' }), false)).toThrow(/R2_PUBLIC_BASE_URL/)
  })

  // R2 makes a bucket public as a whole: one shared bucket would publish the identity documents.
  it('refuses to put the KYC documents in the public bucket', () => {
    expect(() => parseStorageConfig(reader({ ...COMPLETE, R2_KYC_BUCKET: COMPLETE.R2_PUBLIC_BUCKET }), false)).toThrow(/must be different buckets/)
  })
})

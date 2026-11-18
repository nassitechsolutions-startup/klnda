/**
 * Object storage configuration: Cloudflare R2, two buckets on one account.
 *
 *   R2_PUBLIC_BUCKET  logos and banners, served to anyone from R2_PUBLIC_BASE_URL (the bucket's
 *                     custom domain, e.g. https://media.klnda.cm).
 *   R2_KYC_BUCKET     the KYC documents. Never public: read only through short-lived signed URLs.
 *
 * Two buckets rather than two prefixes because R2 makes a whole bucket public or none of it. Sharing
 * one would put the identity documents one misconfiguration away from the open web.
 *
 * All or nothing, like the messaging keys: a half-configured storage that kept images in the
 * bucket and documents in the database would be the worst of both. Production refuses to start
 * without it, because the fallback stores every file as base64 in Postgres.
 */
export interface StorageConfig {
  endpoint: string
  accessKeyId: string
  secretAccessKey: string
  publicBucket: string
  publicBaseUrl: string
  kycBucket: string
}

export const STORAGE_VARIABLES = [
  'R2_ENDPOINT',
  'R2_ACCESS_KEY_ID',
  'R2_SECRET_ACCESS_KEY',
  'R2_PUBLIC_BUCKET',
  'R2_PUBLIC_BASE_URL',
  'R2_KYC_BUCKET',
] as const

type StorageVariable = (typeof STORAGE_VARIABLES)[number]

export function parseStorageConfig(read: (name: StorageVariable) => string | undefined, isProduction: boolean): StorageConfig | undefined {
  const values = Object.fromEntries(STORAGE_VARIABLES.map((name) => [name, read(name)?.trim() || undefined])) as Record<
    StorageVariable,
    string | undefined
  >
  const missing = STORAGE_VARIABLES.filter((name) => values[name] === undefined)

  if (missing.length === STORAGE_VARIABLES.length) {
    if (isProduction) {
      throw new Error(
        'Object storage (R2_*) is required in production — without it every image and KYC document is stored as base64 in Postgres.',
      )
    }
    return undefined
  }
  if (missing.length > 0) {
    throw new Error(`Object storage is partly configured; also set ${missing.join(', ')} (or none of the R2_* variables).`)
  }

  const config: StorageConfig = {
    endpoint: values.R2_ENDPOINT!,
    accessKeyId: values.R2_ACCESS_KEY_ID!,
    secretAccessKey: values.R2_SECRET_ACCESS_KEY!,
    publicBucket: values.R2_PUBLIC_BUCKET!,
    publicBaseUrl: values.R2_PUBLIC_BASE_URL!,
    kycBucket: values.R2_KYC_BUCKET!,
  }

  for (const [name, url] of [
    ['R2_ENDPOINT', config.endpoint],
    ['R2_PUBLIC_BASE_URL', config.publicBaseUrl],
  ] as const) {
    if (!/^https:\/\/[^/]+/.test(url)) throw new Error(`${name} must be an https:// URL, got ${url}`)
  }
  if (config.publicBucket === config.kycBucket) {
    throw new Error('R2_PUBLIC_BUCKET and R2_KYC_BUCKET must be different buckets — the KYC documents must never sit in a public one.')
  }
  return config
}

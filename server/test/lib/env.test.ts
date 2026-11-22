import { afterEach, describe, expect, it, vi } from 'vitest'

/**
 * env.ts validates on import, so each case loads a fresh copy under its own environment.
 *
 * The scheduled processes import env for their own keys only. They must start in production
 * without the HTTP server's settings — otherwise they either fail or have to be given secrets
 * they never use — while the server, which reads those settings, still refuses to start.
 */
async function loadEnv(vars: Record<string, string | undefined>) {
  vi.resetModules()
  for (const [name, value] of Object.entries(vars)) vi.stubEnv(name, value)
  return (await import('../../src/env.js')).env
}

afterEach(() => {
  vi.unstubAllEnvs()
})

const PRODUCTION_BASE = {
  NODE_ENV: 'production',
  DATABASE_URL: 'postgresql://user:password@db.example.test/klnda?sslmode=verify-full',
  COOKIE_SECRET: 'cookie-secret-for-the-env-test-only',
  TRUSTED_PROXY_HOPS: undefined,
  ORIGIN_AUTH_SECRET: undefined,
  // Cleared so the result never depends on the developer's own .env, which may hold real values.
  R2_ENDPOINT: undefined,
  R2_ACCESS_KEY_ID: undefined,
  R2_SECRET_ACCESS_KEY: undefined,
  R2_PUBLIC_BUCKET: undefined,
  R2_PUBLIC_BASE_URL: undefined,
  R2_KYC_BUCKET: undefined,
  GOOGLE_CLIENT_ID: undefined,
  GOOGLE_CLIENT_SECRET: undefined,
  GOOGLE_SIGNIN_REDIRECT_URI: undefined,
  GOOGLE_CALENDAR_REDIRECT_URI: undefined,
}

describe('env', () => {
  // COOKIE_SECRET signs the session cookie, the HTTP server's alone. The scheduled processes used to
  // need it to start, so every one of them had to be handed it.
  it('loads without COOKIE_SECRET for the scheduled processes, and refuses when the server reads it', async () => {
    const env = await loadEnv({ ...PRODUCTION_BASE, COOKIE_SECRET: undefined })
    expect(env.databaseUrl).toBeTruthy()
    expect(() => env.cookieSecret).toThrow(/COOKIE_SECRET is not set/)
  })

  it('loads in production without the HTTP-only settings, for the scheduled processes', async () => {
    const env = await loadEnv(PRODUCTION_BASE)
    expect(env.isProduction).toBe(true)
  })

  it('still refuses them missing the moment the server reads them', async () => {
    const env = await loadEnv(PRODUCTION_BASE)
    expect(() => env.trustedProxyHops).toThrow(/TRUSTED_PROXY_HOPS is required in production/)
  })

  it('reads them once set', async () => {
    const env = await loadEnv({ ...PRODUCTION_BASE, TRUSTED_PROXY_HOPS: '1' })
    expect(env.trustedProxyHops).toBe(1)
    expect(env.originAuthSecret).toBeUndefined()
  })
})

describe('env.storage', () => {
  it('is not required to load, for the scheduled processes', async () => {
    const env = await loadEnv({ ...PRODUCTION_BASE, TRUSTED_PROXY_HOPS: '1' })
    expect(env.trustedProxyHops).toBe(1)
  })

  it('is refused missing the moment the server reads it', async () => {
    const env = await loadEnv({ ...PRODUCTION_BASE, TRUSTED_PROXY_HOPS: '1' })
    expect(() => env.storage).toThrow(/Object storage \(R2_\*\) is required in production/)
  })
})

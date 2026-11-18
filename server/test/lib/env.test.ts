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
}

describe('env', () => {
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

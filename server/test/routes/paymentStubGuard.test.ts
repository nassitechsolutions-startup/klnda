import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Queryable } from '../../src/db.js'
import { ConsoleEmailProvider } from '../../src/lib/email.js'
import { ConsoleOtpProvider } from '../../src/lib/otp.js'

/**
 * The guard on POST /api/pro/subscription/activate runs before anything else, so this file needs
 * neither a session nor a database. The query function throws if it is ever reached, which is
 * itself the assertion: in production the route must refuse before it can write a payments row.
 */
const refusingDb: Queryable = {
  query: () => {
    throw new Error('the database must not be touched: the production guard should have refused first')
  },
} as unknown as Queryable

async function buildAppWith(nodeEnv: string) {
  vi.stubEnv('NODE_ENV', nodeEnv)
  // env.ts reads process.env once at import time, so the module registry has to be cleared for
  // the override to take effect.
  vi.resetModules()
  const { buildApp } = await import('../../src/app.js')
  return buildApp({ db: refusingDb, otpProvider: new ConsoleOtpProvider(), emailProvider: new ConsoleEmailProvider() })
}

describe('POST /api/pro/subscription/activate — production guard (spec §10.5)', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.resetModules()
  })

  // The stub writes a payments row with status PAYE and a fabricated MM- reference, so running it
  // in production would hand a business a paid subscription without a franc moving. Now that the
  // KPay account holds live credentials, this is the difference between a harmless placeholder
  // and giving away subscriptions.
  it('refuses in production instead of synthesizing a successful payment', async () => {
    const app = await buildAppWith('production')

    const response = await app.inject({ method: 'POST', url: '/api/pro/subscription/activate', payload: { plan: 'monthly' } })

    expect(response.statusCode).toBe(503)
    expect(response.json()).toMatchObject({ error: { code: 'PAYMENTS_UNAVAILABLE' } })
  })

  // Deliberately before the auth check, so no authentication edge case can route around it. The
  // leak is only that payments are unavailable in this environment, which is not user data.
  it('refuses before authenticating, so the guard cannot be bypassed', async () => {
    const app = await buildAppWith('production')

    const response = await app.inject({ method: 'POST', url: '/api/pro/subscription/activate', payload: { plan: 'monthly' } })

    expect(response.statusCode).not.toBe(401)
    expect(response.statusCode).toBe(503)
  })

  // Outside production the stub is the point: it makes the subscription and payment-history
  // screens real end to end before the integration exists. Reaching the database proves the
  // guard let the request through.
  it('lets the request through outside production', async () => {
    const app = await buildAppWith('development')

    const response = await app.inject({ method: 'POST', url: '/api/pro/subscription/activate', payload: { plan: 'monthly' } })

    expect(response.statusCode).not.toBe(503)
  })
})

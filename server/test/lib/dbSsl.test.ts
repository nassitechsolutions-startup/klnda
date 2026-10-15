import { describe, expect, it } from 'vitest'
import { InsecureDatabaseConnectionError, resolveSsl } from '../../src/lib/dbSsl.js'

const NEON = 'postgresql://user:pw@ep-x-pooler.eu-central-1.aws.neon.tech/neondb?sslmode=require&channel_binding=require'
const LOCAL_DISABLED = 'postgresql://postgres:postgres@localhost:5432/klnda_test?sslmode=disable'

describe('resolveSsl', () => {
  it('verifies the certificate on a Neon connection', () => {
    expect(resolveSsl(NEON, false)).toEqual({ ssl: { rejectUnauthorized: true } })
    expect(resolveSsl(NEON, true)).toEqual({ ssl: { rejectUnauthorized: true } })
  })

  // Anything other than an explicit disable lands on the secure option: a typo, a missing
  // parameter or an unknown value must not silently drop encryption.
  it.each([
    'postgresql://user:pw@host/db',
    'postgresql://user:pw@host/db?sslmode=require',
    'postgresql://user:pw@host/db?sslmode=verify-full',
    'postgresql://user:pw@host/db?sslmode=prefer',
    'postgresql://user:pw@host/db?sslmode=DISABLE',
    'postgresql://user:pw@host/db?sslmode=disabled',
    'postgresql://user:pw@host/db?sslmodedisable=1',
    'not-even-a-url',
  ])('keeps TLS on for %s', (connectionString) => {
    expect(resolveSsl(connectionString, false)).toEqual({ ssl: { rejectUnauthorized: true } })
  })

  // The one exception, and it has to be asked for in the connection string rather than inferred
  // from a hostname, so it is visible in configuration.
  it('allows a plaintext connection outside production when explicitly asked', () => {
    expect(resolveSsl(LOCAL_DISABLED, false)).toEqual({ ssl: false })
  })

  it('recognises sslmode=disable wherever it sits in the query string', () => {
    expect(resolveSsl('postgresql://u:p@h/db?sslmode=disable&application_name=x', false)).toEqual({ ssl: false })
    expect(resolveSsl('postgresql://u:p@h/db?application_name=x&sslmode=disable', false)).toEqual({ ssl: false })
  })

  // Upgrading it silently would hide a misconfigured deployment until something else broke.
  // Refusing to start names the problem while it can still be fixed.
  it('refuses a plaintext connection in production', () => {
    expect(() => resolveSsl(LOCAL_DISABLED, true)).toThrow(InsecureDatabaseConnectionError)
    expect(() => resolveSsl(LOCAL_DISABLED, true)).toThrow(/refused in production/)
  })

  // Even against a host that looks local: production is production.
  it('refuses it in production regardless of the host', () => {
    expect(() => resolveSsl('postgresql://u:p@127.0.0.1:5432/db?sslmode=disable', true)).toThrow(
      InsecureDatabaseConnectionError,
    )
  })
})

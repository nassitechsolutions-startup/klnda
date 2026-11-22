import { describe, expect, it } from 'vitest'
import pg from 'pg'
import { InsecureDatabaseConnectionError, poolConnectionString, resolveSsl, UnverifiedDatabaseConnectionError } from '../../src/lib/dbSsl.js'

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

describe('poolConnectionString: the URL cannot override the TLS decision', () => {
  /** The TLS settings a node-postgres client really ends up with, after it merges the URL in. */
  function effectiveSsl(connectionString: string): unknown {
    const client = new pg.Client({ connectionString, ssl: { rejectUnauthorized: true } })
    return (client as unknown as { connectionParameters: { ssl: unknown } }).connectionParameters.ssl
  }

  // The defect, shown on node-postgres itself: the URL wins over the option passed beside it.
  it('documents why: an sslmode in the URL replaces the ssl option', () => {
    expect(effectiveSsl('postgresql://u:p@h/db?sslmode=no-verify')).toEqual({ rejectUnauthorized: false })
  })

  it.each([
    'postgresql://u:p@h/db?sslmode=no-verify',
    'postgresql://u:p@h/db?sslmode=require&channel_binding=require',
    'postgresql://u:p@h/db?sslmode=prefer',
    'postgresql://u:p@h/db?ssl=false',
    'postgresql://u:p@h/db?sslmode=require&uselibpqcompat=true',
  ])('keeps certificate verification for %s', (url) => {
    expect(effectiveSsl(poolConnectionString(url, false))).toEqual({ rejectUnauthorized: true })
  })

  it('keeps the other parameters', () => {
    const out = new URL(poolConnectionString(`${NEON}&application_name=klnda`, true))
    expect(out.searchParams.get('channel_binding')).toBe('require')
    expect(out.searchParams.get('application_name')).toBe('klnda')
    expect(out.searchParams.has('sslmode')).toBe(false)
  })

  // Production refuses rather than quietly upgrading, as it does for sslmode=disable.
  it.each(['no-verify', 'allow', 'NO-VERIFY'])('refuses sslmode=%s in production', (mode) => {
    expect(() => poolConnectionString(`postgresql://u:p@h/db?sslmode=${mode}`, true)).toThrow(UnverifiedDatabaseConnectionError)
  })

  it('accepts the usual Neon string in production', () => {
    expect(() => poolConnectionString(NEON, true)).not.toThrow()
  })
})

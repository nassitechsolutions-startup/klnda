/**
 * Whether a connection should use TLS, and on what terms.
 *
 * Neon always requires TLS and its certificates are CA-signed, so the production path is TLS with
 * full verification — the ASVS baseline's "TLS everywhere", unchanged.
 *
 * The one exception is a Postgres that does not speak TLS at all: a container on the same machine
 * as the test runner, where there is no network to intercept. That case has to be asked for
 * explicitly in the connection string, with `sslmode=disable`, so it is visible in configuration
 * rather than inferred from a hostname.
 *
 * Kept as a pure function so the production guard below is testable without a database.
 */
export type SslDecision = { ssl: false } | { ssl: { rejectUnauthorized: true } }

export class InsecureDatabaseConnectionError extends Error {
  constructor() {
    super('DATABASE_URL asks for sslmode=disable, which is refused in production — the database connection must use TLS.')
    this.name = 'InsecureDatabaseConnectionError'
  }
}

/**
 * Reads the intent out of the connection string.
 *
 * Anything other than an explicit `sslmode=disable` means TLS with verification. Defaulting that
 * way round matters: a typo, a missing parameter or an unknown value lands on the secure option
 * rather than silently dropping encryption.
 *
 * `sslmode=disable` in production throws rather than being quietly upgraded. Upgrading it would
 * hide a misconfigured deployment until something else broke; refusing to start names the problem
 * at the moment it can still be fixed.
 */
export function resolveSsl(connectionString: string, isProduction: boolean): SslDecision {
  if (!wantsSslDisabled(connectionString)) return { ssl: { rejectUnauthorized: true } }
  if (isProduction) throw new InsecureDatabaseConnectionError()
  return { ssl: false }
}

function wantsSslDisabled(connectionString: string): boolean {
  try {
    // A Postgres URL is not a valid WHATWG URL in every form, so a parse failure falls through to
    // the string check below rather than being treated as an answer.
    const parsed = new URL(connectionString)
    if (parsed.searchParams.get('sslmode') === 'disable') return true
  } catch {
    // Fall through.
  }
  return /[?&]sslmode=disable(&|$)/.test(connectionString)
}

/**
 * TLS parameters node-postgres reads out of a connection string.
 *
 * node-postgres merges the parameters it parses from the URL OVER the options passed beside it, so
 * `sslmode=no-verify` in DATABASE_URL replaced the `{ rejectUnauthorized: true }` decided above and
 * turned certificate verification off, with nothing here noticing: only `disable` was looked for.
 * The same merge is why pg warns that `require` will mean less in its next major version. Taking
 * these out of the string leaves the `ssl` option decided by resolveSsl as the only TLS setting.
 */
const TLS_PARAMETERS = ['sslmode', 'ssl', 'sslcert', 'sslkey', 'sslrootcert', 'sslpassword', 'uselibpqcompat']

/** Modes that ask for a connection whose certificate is not verified, or not encrypted at all. */
const UNVERIFIED_MODES = new Set(['no-verify', 'allow'])

export class UnverifiedDatabaseConnectionError extends Error {
  constructor(mode: string) {
    super(`DATABASE_URL asks for sslmode=${mode}, which is refused in production: the database certificate must be verified.`)
    this.name = 'UnverifiedDatabaseConnectionError'
  }
}

/**
 * The connection string to hand to node-postgres: the same database, without the TLS parameters
 * (see TLS_PARAMETERS). In production a mode that skips verification is refused, as `disable` is,
 * rather than silently upgraded; elsewhere it is simply overridden by full verification.
 */
export function poolConnectionString(connectionString: string, isProduction: boolean): string {
  let url: URL
  try {
    url = new URL(connectionString)
  } catch {
    // Not a URL (a socket path, say): nothing to strip, and resolveSsl has already decided.
    return connectionString
  }
  const mode = url.searchParams.get('sslmode')?.toLowerCase()
  if (mode && UNVERIFIED_MODES.has(mode) && isProduction) throw new UnverifiedDatabaseConnectionError(mode)
  for (const name of TLS_PARAMETERS) url.searchParams.delete(name)
  return url.toString()
}

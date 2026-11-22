import { Pool, type QueryResult, type QueryResultRow } from 'pg'
import { poolConnectionString, resolveSsl } from './lib/dbSsl.js'

// The subset of Pool/PoolClient that route handlers actually need — lets tests inject a single
// client wrapped in a rolled-back transaction (see test/helpers/testDb.ts) instead of the real
// pool, per CONTRIBUTING.md's testing baseline (injected dependencies, so tests substitute fakes
// rather than reaching real services).
export interface Queryable {
  query<T extends QueryResultRow = QueryResultRow>(text: string, params?: unknown[]): Promise<QueryResult<T>>
}

let pool: Pool | undefined

// Deliberately reads DATABASE_URL directly rather than through env.ts: scripts/migrate.ts and
// seed/seed.ts only ever need this one variable and must keep working without the HTTP server's
// other config (PORT, COOKIE_SECRET, …) being set.
// TLS is decided from the connection string by lib/dbSsl.ts: full verification everywhere, with
// one explicit exception for a Postgres that does not speak TLS at all — a container on the test
// runner's own machine. Production refuses that exception rather than quietly upgrading it.
export function getPool(): Pool {
  if (!pool) {
    const connectionString = process.env.DATABASE_URL
    if (!connectionString) {
      throw new Error('DATABASE_URL is not set — copy server/.env.example to server/.env and fill it in.')
    }
    pool = createPool(connectionString, process.env.NODE_ENV === 'production')
  }
  return pool
}

/**
 * How long an unused connection is kept. Below Neon's scale-to-zero delay (five minutes on the free
 * plan), so the pool lets go of its connections before the database drops them, and a request after
 * a quiet spell opens a fresh one instead of picking up a dead one.
 */
export const POOL_IDLE_TIMEOUT_MS = 30_000

/**
 * How long a request waits to get a connection, so a database that does not answer — waking from
 * suspension, or unreachable — turns into an error the caller sees, not a request hanging forever.
 * A cold Neon compute wakes in well under this.
 */
export const POOL_CONNECTION_TIMEOUT_MS = 15_000

/**
 * The pool, with the two things node-postgres does not do by default and production needs:
 *
 * - An `error` listener. When the server or the network drops a connection the pool is holding
 *   idle — Neon does exactly that when it scales to zero — the pool emits `error`; with no
 *   listener, Node treats it as uncaught and the whole API process exits. The connection is
 *   discarded either way; this only keeps the process alive and says what happened.
 * - Timeouts, above.
 *
 * Logged as an event with the error's code, never the connection string or a query.
 */
export function createPool(connectionString: string, isProduction: boolean, log: (line: string) => void = console.error): Pool {
  const { ssl } = resolveSsl(connectionString, isProduction)
  const created = new Pool({
    // Without its TLS parameters, so the `ssl` decided above is the one that applies (lib/dbSsl.ts).
    connectionString: poolConnectionString(connectionString, isProduction),
    ssl,
    idleTimeoutMillis: POOL_IDLE_TIMEOUT_MS,
    connectionTimeoutMillis: POOL_CONNECTION_TIMEOUT_MS,
    keepAlive: true,
  })
  created.on('error', (err: Error & { code?: string }) => {
    log(JSON.stringify({ level: 'error', msg: 'an idle database connection was lost', code: err.code ?? null }))
  })
  return created
}

import { Pool, type QueryResult, type QueryResultRow } from 'pg'
import { resolveSsl } from './lib/dbSsl.js'

// The subset of Pool/PoolClient that route handlers actually need — lets tests inject a single
// client wrapped in a rolled-back transaction (see test/helpers/testDb.ts) instead of the real
// pool, per CLAUDE.md's testing baseline ("dependency injection ... so tests can substitute
// fakes ... instead of hitting real services").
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
    const { ssl } = resolveSsl(connectionString, process.env.NODE_ENV === 'production')
    pool = new Pool({ connectionString, ssl })
  }
  return pool
}

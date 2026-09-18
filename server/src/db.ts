import { Pool, type QueryResult, type QueryResultRow } from 'pg'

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
// Neon always requires TLS; rejectUnauthorized stays true (Neon's certs are CA-signed, no
// self-signed exception needed) — see CLAUDE.md's ASVS baseline, "TLS everywhere".
export function getPool(): Pool {
  if (!pool) {
    const connectionString = process.env.DATABASE_URL
    if (!connectionString) {
      throw new Error('DATABASE_URL is not set — copy server/.env.example to server/.env and fill it in.')
    }
    pool = new Pool({ connectionString, ssl: { rejectUnauthorized: true } })
  }
  return pool
}

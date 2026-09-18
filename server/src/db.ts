import { Pool } from 'pg'

let pool: Pool | undefined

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

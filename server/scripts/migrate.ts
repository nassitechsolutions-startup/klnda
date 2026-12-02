import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { getPool } from '../src/db.js'
import { appRoleGrantStatements } from '../src/lib/appRole.js'

// Minimal, dependency-free migration runner: applies numbered .sql files from ./migrations in
// order, once each, tracked in schema_migrations. No down-migrations — this is a brand-new
// schema with no production data yet; a rollback is a hand-written SQL statement run once, not
// a generalized feature worth building now.
const MIGRATIONS_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'migrations')

async function main() {
  const pool = getPool()
  const client = await pool.connect()
  try {
    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        filename   text PRIMARY KEY,
        applied_at timestamptz NOT NULL DEFAULT now()
      )
    `)

    const appliedResult = await client.query<{ filename: string }>('SELECT filename FROM schema_migrations')
    const applied = new Set(appliedResult.rows.map((row) => row.filename))

    const files = readdirSync(MIGRATIONS_DIR)
      .filter((name) => name.endsWith('.sql'))
      .sort()

    let appliedCount = 0
    for (const file of files) {
      if (applied.has(file)) continue

      const sql = readFileSync(join(MIGRATIONS_DIR, file), 'utf8')
      console.log(`Applying ${file}...`)
      await client.query('BEGIN')
      try {
        await client.query(sql)
        await client.query('INSERT INTO schema_migrations (filename) VALUES ($1)', [file])
        await client.query('COMMIT')
        appliedCount += 1
      } catch (err) {
        await client.query('ROLLBACK')
        throw new Error(`Migration ${file} failed, rolled back: ${(err as Error).message}`, { cause: err })
      }
    }

    console.log(appliedCount > 0 ? `Applied ${appliedCount} migration(s).` : 'Already up to date.')

    // Production runs the API as a role that can only read and write rows (src/lib/appRole.ts).
    // Re-granted after every run, so a table a migration just added is covered too.
    const appRole = process.env.APP_DB_ROLE?.trim()
    if (appRole) {
      const me = await client.query<{ user: string }>('SELECT current_user AS user')
      // Narrowing the migration role's own rights would lock the next migration out.
      if (me.rows[0]?.user === appRole) {
        throw new Error(`APP_DB_ROLE is ${appRole}, the role running the migrations: it must name the API's own role.`)
      }
      await client.query('BEGIN')
      try {
        for (const statement of appRoleGrantStatements(appRole)) await client.query(statement)
        await client.query('COMMIT')
      } catch (err) {
        await client.query('ROLLBACK')
        throw new Error(`Granting the API role failed, rolled back: ${(err as Error).message}`, { cause: err })
      }
      console.log(`Granted row access to ${appRole}.`)
    }
  } finally {
    client.release()
    await pool.end()
  }
}

main().catch((err) => {
  console.error(err)
  process.exitCode = 1
})

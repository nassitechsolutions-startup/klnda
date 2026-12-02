/**
 * Creates the API's least-privilege database role, or rotates its password (src/lib/appRole.ts).
 *
 *   node scripts/appRole.js <role> <output file>
 *
 * Run once per database with the OWNER's connection string in DATABASE_URL. It:
 *   1. generates a random password on this machine;
 *   2. creates the role, or changes its password if it exists;
 *   3. grants it row access, as scripts/migrate.ts does after every run with APP_DB_ROLE set;
 *   4. writes `DATABASE_URL=<the role's connection string>` to the output file, readable by its
 *      owner only, and refuses to overwrite a file that exists.
 *
 * It prints nothing secret: the password exists only in that file. Put the line into the
 * platform's secret settings for the API, then delete the file.
 *
 * Rotating: run it again with a new output file, update the API's DATABASE_URL, redeploy. The old
 * password stops working the moment this runs, so do it just before the redeploy.
 */
import { randomBytes } from 'node:crypto'
import { unlinkSync, writeFileSync } from 'node:fs'
import { getPool } from '../src/db.js'
import { appRoleGrantStatements, assertRoleName, connectionStringFor, upsertRoleStatement } from '../src/lib/appRole.js'

const [roleArg, outputPath] = process.argv.slice(2)
if (!roleArg || !outputPath) {
  console.error('Usage: node scripts/appRole.js <role> <output file>')
  process.exit(2)
}
const role = assertRoleName(roleArg)
const ownerUrl = process.env.DATABASE_URL
if (!ownerUrl) throw new Error('DATABASE_URL (the owner role) is not set.')

const password = randomBytes(32).toString('base64url')
const pool = getPool()
const client = await pool.connect()
let written = false
try {
  await client.query('BEGIN')
  const me = await client.query<{ user: string }>('SELECT current_user AS user')
  // Granting the API's narrow rights to the role running this would revoke its own ownership rights.
  if (me.rows[0]?.user === role) throw new Error(`${role} is the role running this script: the API needs a role of its own.`)
  const existing = await client.query('SELECT 1 FROM pg_roles WHERE rolname = $1', [role])
  await client.query(upsertRoleStatement(role, password, (existing.rowCount ?? 0) > 0))
  for (const statement of appRoleGrantStatements(role)) await client.query(statement)
  // Written before the commit: if the file cannot be written, the role keeps its old password.
  writeFileSync(outputPath, `DATABASE_URL=${connectionStringFor(ownerUrl, role, password)}\n`, { flag: 'wx', mode: 0o600 })
  written = true
  await client.query('COMMIT')
  console.log(JSON.stringify({ role, created: existing.rowCount === 0, written: outputPath }))
} catch (err) {
  await client.query('ROLLBACK').catch(() => undefined)
  // A file holding a password that never took effect would be mistaken for a working one.
  if (written) unlinkSync(outputPath)
  console.error(JSON.stringify({ error: err instanceof Error ? err.message : String(err) }))
  process.exitCode = 1
} finally {
  client.release()
  await pool.end()
}

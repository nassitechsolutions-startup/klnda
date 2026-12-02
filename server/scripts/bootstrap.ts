/**
 * Prepares a freshly migrated production database (src/lib/bootstrap.ts): categories, platform
 * settings with a random superadmin code, and one superadmin with a temporary password.
 *
 *   BOOTSTRAP_SUPERADMIN_EMAIL=… BOOTSTRAP_SUPERADMIN_NAME=… \
 *   BOOTSTRAP_CONTACT_PHONE=+237… BOOTSTRAP_CONTACT_EMAIL=… BOOTSTRAP_CONTACT_ADDRESS=… \
 *   node scripts/bootstrap.js <credentials file>
 *
 * The production counterpart of seed/seed.ts, which must never run there. Safe to run again: it
 * creates only what is missing and never overwrites anything.
 *
 * The superadmin code and the temporary password are written to the credentials file, readable by
 * its owner only, and never printed. The script refuses to overwrite that file. Hand the two values
 * to the superadmin through a channel of their choosing, then delete the file: the password expires
 * after 72 hours and must be changed at first sign-in.
 */
import { writeFileSync } from 'node:fs'
import { getPool } from '../src/db.js'
import { bootstrapPlatform } from '../src/lib/bootstrap.js'

const outputPath = process.argv[2]
if (!outputPath) {
  console.error('Usage: node scripts/bootstrap.js <credentials file>')
  process.exit(2)
}

const input = {
  superadminEmail: process.env.BOOTSTRAP_SUPERADMIN_EMAIL ?? '',
  superadminName: process.env.BOOTSTRAP_SUPERADMIN_NAME ?? '',
  contactPhone: process.env.BOOTSTRAP_CONTACT_PHONE ?? '',
  contactEmail: process.env.BOOTSTRAP_CONTACT_EMAIL ?? '',
  contactAddress: process.env.BOOTSTRAP_CONTACT_ADDRESS ?? '',
}

const pool = getPool()
const client = await pool.connect()
try {
  await client.query('BEGIN')
  const result = await bootstrapPlatform(client, input)

  const lines: string[] = []
  if (result.superadminCode) lines.push(`SUPERADMIN_CODE=${result.superadminCode}`)
  if (result.superadmin) {
    lines.push(`SUPERADMIN_EMAIL=${result.superadmin.email}`)
    lines.push(`SUPERADMIN_TEMPORARY_PASSWORD=${result.superadmin.temporaryPassword}`)
    lines.push(`# The temporary password expires ${result.superadmin.expiresInHours} hours after this run.`)
  }
  // Written before the commit: if the file cannot be written, nothing is created, rather than an
  // account whose only password was lost.
  if (lines.length > 0) writeFileSync(outputPath, lines.join('\n') + '\n', { flag: 'wx', mode: 0o600 })
  await client.query('COMMIT')

  console.log(
    JSON.stringify({
      categoriesAdded: result.categories,
      settingsCreated: Boolean(result.superadminCode),
      superadminCreated: Boolean(result.superadmin),
      credentials: lines.length > 0 ? outputPath : null,
    }),
  )
} catch (err) {
  await client.query('ROLLBACK')
  console.error(JSON.stringify({ error: err instanceof Error ? err.message : String(err) }))
  process.exitCode = 1
} finally {
  client.release()
  await pool.end()
}

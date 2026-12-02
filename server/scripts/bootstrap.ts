/**
 * Prepares a freshly migrated production database (src/lib/bootstrap.ts): categories, platform
 * settings with a random superadmin code, and one superadmin with a temporary password.
 *
 *   npm run bootstrap -- <credentials file> [--reset-superadmin-code]    (from the source tree)
 *   node scripts/bootstrap.js <credentials file> [...]                    (from the built image)
 *
 * with BOOTSTRAP_SUPERADMIN_EMAIL, BOOTSTRAP_SUPERADMIN_NAME, BOOTSTRAP_CONTACT_PHONE (+237…),
 * BOOTSTRAP_CONTACT_EMAIL and BOOTSTRAP_CONTACT_ADDRESS set, and DATABASE_URL pointing at the
 * production database.
 *
 * The production counterpart of seed/seed.ts, which must never run there. Safe to run again: it
 * creates only what is missing and never overwrites anything, except the superadmin code when
 * --reset-superadmin-code asks for a new one (the recovery path if it was lost).
 *
 * Run it from the operator's own machine, never as a platform job: the credentials go to a local
 * file, and a job's container takes the file with it when it exits, losing the only copy. It
 * refuses to run where a hosting platform's variables say it is inside one.
 *
 * The file is created readable by its owner only on Linux and macOS. Windows ignores that mode:
 * write it to a folder only you can read, outside anything synced (OneDrive, Dropbox). Hand the
 * values to the superadmin, then delete the file. The password expires after 72 hours and must be
 * changed at first sign-in; a lost one is recovered with « Mot de passe oublié ».
 */
import { unlinkSync, writeFileSync } from 'node:fs'
import { getPool } from '../src/db.js'
import { runBootstrap } from '../src/lib/bootstrap.js'

const args = process.argv.slice(2)
const outputPath = args.find((arg) => !arg.startsWith('--'))
const resetSuperadminCode = args.includes('--reset-superadmin-code')
if (!outputPath) {
  console.error('Usage: node scripts/bootstrap.js <credentials file> [--reset-superadmin-code]')
  process.exit(2)
}

// Cloud Run services and jobs, and Render, set these in every container they start.
const platform = ['K_SERVICE', 'CLOUD_RUN_JOB', 'RENDER'].find((name) => process.env[name])
if (platform) {
  console.error(JSON.stringify({ error: `Refusing to run on a hosting platform (${platform} is set): the credentials file would leave with the container.` }))
  process.exit(1)
}
if (process.platform === 'win32') {
  console.error(JSON.stringify({ warning: 'Windows ignores the owner-only file mode: write the credentials file to a private, unsynced folder.' }))
}

const pool = getPool()
const client = await pool.connect()
try {
  const summary = await runBootstrap(
    client,
    {
      superadminEmail: process.env.BOOTSTRAP_SUPERADMIN_EMAIL ?? '',
      superadminName: process.env.BOOTSTRAP_SUPERADMIN_NAME ?? '',
      contactPhone: process.env.BOOTSTRAP_CONTACT_PHONE ?? '',
      contactEmail: process.env.BOOTSTRAP_CONTACT_EMAIL ?? '',
      contactAddress: process.env.BOOTSTRAP_CONTACT_ADDRESS ?? '',
    },
    { resetSuperadminCode },
    {
      write: (content) => writeFileSync(outputPath, content, { flag: 'wx', mode: 0o600 }),
      remove: () => unlinkSync(outputPath),
    },
  )
  console.log(JSON.stringify({ ...summary, credentials: summary.credentialsWritten ? outputPath : null }))
} catch (err) {
  console.error(JSON.stringify({ error: err instanceof Error ? err.message : String(err) }))
  process.exitCode = 1
} finally {
  client.release()
  await pool.end()
}

/**
 * One-off runner for the scheduled work of the spec.
 *
 * A one-off process in the same codebase and environment as the app (Twelve-Factor, factor 12),
 * invoked by whatever the host provides — a platform cron, a systemd timer, an external
 * scheduler. Deliberately not an interval inside the web process: that would tie the jobs to a
 * web dyno staying alive, run them once per instance when the app scales out, and stop entirely
 * the moment the process is recycled.
 *
 *   npm run jobs
 *
 * Every job is idempotent, so overlapping or late runs are safe. §7.8 asks for a quarter-hourly
 * cadence, which also serves the reminders of §15 and the daily checks of §10.2 and §10.5 well
 * enough: a fifteen-minute granularity on a J-1 reminder is invisible to the recipient.
 *
 * Nothing here sends a message. The jobs queue, and the worker drains the queue.
 */
import { runScheduledJobs } from '../src/lib/jobs/runJobs.js'
import { getPool } from '../src/db.js'
import { env } from '../src/env.js'
import { kycDocumentStoreFor } from '../src/lib/kycDocuments.js'

const pool = getPool()
// The KYC retention jobs delete documents from the private bucket, so this process — unlike the
// worker and the reconciliation — needs the storage settings, and refuses to run in production
// without them rather than skip the retention rule silently.
const kycDocumentStore = kycDocumentStoreFor(env.storage)

try {
  const started = Date.now()
  const results = await runScheduledJobs(pool, kycDocumentStore)

  // One line per job, to stdout, as an event stream rather than a log file (factor 11).
  for (const result of results) {
    console.log(JSON.stringify({ job: result.name, processed: result.processed }))
  }
  console.log(JSON.stringify({ job: 'runScheduledJobs', durationMs: Date.now() - started }))
} catch (err) {
  // Exit non-zero so the scheduler notices. A job that fails silently is worse than one that
  // does not run: the reminders stop and nothing says so.
  console.error(JSON.stringify({ error: err instanceof Error ? err.message : String(err) }))
  process.exitCode = 1
} finally {
  await pool.end()
}

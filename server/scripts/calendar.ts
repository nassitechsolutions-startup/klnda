/**
 * One-off runner for the Google Calendar sync (spec §8.5), meant to run every 15 minutes:
 *
 *   npm run calendar
 *
 * 1. drains calendar_outbox: brings each changed appointment's Google event in line (klnda -> Google);
 * 2. re-imports the busy events of every linked calendar and keeps the "watch" channels alive
 *    (Google -> klnda). This is §8.5's full catch-up, which also covers a missed push notification.
 *
 * Its own process, like the worker: it talks to an external provider and must never hold up the
 * database-only jobs. Safe to overlap: the outbox is claimed with SKIP LOCKED and the import
 * replaces a business's blocks in one statement. Without the calendar configuration it says so
 * and exits 0, so a deployment that does not offer the sync can still schedule it harmlessly.
 */
import { defaultCalendarFeature } from '../src/lib/google/calendarFeature.js'
import { getPool } from '../src/db.js'

const pool = getPool()
const log = { warn: (details: Record<string, unknown>, message: string) => console.log(JSON.stringify({ level: 'warn', msg: message, ...details })) }
const feature = defaultCalendarFeature(pool, log)

if (!feature) {
  console.log(JSON.stringify({ job: 'calendar', skipped: 'Google Calendar sync is not configured' }))
  await pool.end()
  process.exit(0)
}

try {
  const started = Date.now()
  const outbox = await feature.sync.drainOutbox()
  console.log(JSON.stringify({ job: 'calendarOutbox', ...outbox }))
  const imported = await feature.sync.syncAll()
  console.log(JSON.stringify({ job: 'calendarImport', ...imported, durationMs: Date.now() - started }))
} catch (err) {
  // Non-zero so the scheduler notices. The message only: never a token or a response body.
  console.error(JSON.stringify({ job: 'calendar', error: err instanceof Error ? err.message : String(err) }))
  process.exitCode = 1
} finally {
  await pool.end()
}

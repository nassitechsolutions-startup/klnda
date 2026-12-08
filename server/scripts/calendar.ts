/**
 * One-off runner for the Google Calendar sync (spec §8.5), meant to run every 30 minutes (lib/scheduled/cadence.ts):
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
 *
 * The work itself lives in src/lib/scheduled/tasks.ts, shared with POST /internal/tasks/calendar.
 */
import { runTaskAsProcess } from '../src/lib/scheduled/process.js'

await runTaskAsProcess('calendar')

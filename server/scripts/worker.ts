/**
 * One-off runner that drains the notification queue.
 *
 * A separate process from scripts/jobs.ts on purpose. The jobs decide what to send and are fast
 * and database-only; this one talks to two external providers and paces itself deliberately, so a
 * slow or unavailable provider must not delay a reminder from being queued. Different failure
 * modes, different cadence, different process.
 *
 *   npm run worker
 *
 * Safe to run on any cadence and safe to overlap: claimDue takes rows with FOR UPDATE SKIP
 * LOCKED, so a second instance picks up different work rather than the same work twice.
 *
 * It refuses to run with the console providers, because draining the queue against them would
 * mark every notification sent while delivering nothing — the queue would empty and no client
 * would hear anything. Failing loudly is the only safe behaviour.
 *
 * The work itself lives in src/lib/scheduled/tasks.ts, shared with POST /internal/tasks/notifications.
 */
import { runTaskAsProcess } from '../src/lib/scheduled/process.js'

await runTaskAsProcess('notifications')

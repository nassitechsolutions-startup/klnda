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
 * cadence; it runs every thirty minutes (lib/scheduled/cadence.ts), which still serves the
 * reminders of §15 and the daily checks of §10.2 and §10.5: a J-1 reminder half an hour late is
 * invisible to the recipient, and an H-2 one leaves at least an hour and a half ahead.
 *
 * Nothing here sends a message. The jobs queue, and the worker drains the queue.
 *
 * The work itself lives in src/lib/scheduled/tasks.ts, shared with POST /internal/tasks/jobs.
 */
import { runTaskAsProcess } from '../src/lib/scheduled/process.js'

await runTaskAsProcess('jobs')

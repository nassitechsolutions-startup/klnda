import type { TaskName } from './tasks.js'

/**
 * Which tasks an external cron that fires every five minutes starts at a given time (UTC).
 *
 * One cron, not one per task: Cloudflare's free plan allows five per account. The cadences:
 *   - notifications: every run. The queue carries reminders and invitations; five minutes is the
 *     longest a message waits. Calling the API this often also keeps a host that sleeps after
 *     fifteen idle minutes (Render's free plan) awake.
 *   - jobs, payments, calendar: every fifteen minutes, the quarter-hour cadence of spec §7.8 that the
 *     one-off processes were written for (scripts/jobs.ts, reconcile.ts, calendar.ts).
 */
export const CRON_EXPRESSION = '*/5 * * * *'

export function tasksDueAt(at: Date): TaskName[] {
  const quarterHour = at.getUTCMinutes() % 15 === 0
  return quarterHour ? ['notifications', 'jobs', 'payments', 'calendar'] : ['notifications']
}

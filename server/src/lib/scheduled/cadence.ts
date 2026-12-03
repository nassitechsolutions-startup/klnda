import type { TaskName } from './tasks.js'

/**
 * Which tasks an external cron that fires every minute starts at a given time (UTC).
 *
 * One cron, not one per task: Cloudflare's free plan allows five per account. The cadences:
 *   - notifications: every run. The queue carries reminders, invitations and password-reset links;
 *     a minute is the longest a message waits, which matters for a reset link someone is waiting
 *     for. Calling the API this often also keeps it warm on hosts that scale to zero.
 *   - jobs, payments, calendar: every fifteen minutes, the quarter-hour cadence of spec §7.8 that the
 *     one-off processes were written for (scripts/jobs.ts, reconcile.ts, calendar.ts).
 */
export const CRON_EXPRESSION = '* * * * *'

export function tasksDueAt(at: Date): TaskName[] {
  const quarterHour = at.getUTCMinutes() % 15 === 0
  return quarterHour ? ['notifications', 'jobs', 'payments', 'calendar'] : ['notifications']
}

import type { TaskName } from './tasks.js'

/**
 * Which tasks an external cron that fires every fifteen minutes starts at a given time (UTC).
 *
 * One cron, not one per task: Cloudflare's free plan allows five per account. The cadences:
 *   - all four tasks, every fifteen minutes: the quarter-hour cadence of spec §7.8 that the one-off
 *     processes were written for (scripts/jobs.ts, reconcile.ts, calendar.ts).
 *
 * The queue (reminders, invitations, password-reset links) was drained every minute for a while. On
 * Neon's free plan that kept the database awake around the clock, since it only sleeps after five
 * idle minutes, and spent the month's 100 compute hours in days (2026-12-06). Every fifteen minutes
 * it sleeps most of the time. The cost: a queued message waits up to fifteen minutes. The phone
 * verification code is not queued and leaves at once.
 *
 * Five minutes past, not on the quarter hour: on the hour the free database was unreachable for
 * more than 35 s, night after night (2026-12-06 19:00 to 2026-12-07 00:00 UTC), while the runs at
 * :15, :30 and :45 connected in about a second. Off the hour, every run lands in a quiet minute.
 */
export const OFFSET_MINUTES = 5
export const CRON_EXPRESSION = '5,20,35,50 * * * *'

export function tasksDueAt(at: Date): TaskName[] {
  const quarterHour = at.getUTCMinutes() % 15 === OFFSET_MINUTES
  // A tick off the quarter hour (a manual run, a delayed cron) still drains the queue.
  return quarterHour ? ['notifications', 'jobs', 'payments', 'calendar'] : ['notifications']
}

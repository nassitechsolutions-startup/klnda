import type { TaskName } from './tasks.js'

/**
 * Which tasks an external cron that fires every thirty minutes starts at a given time (UTC).
 *
 * One cron, not one per task: Cloudflare's free plan allows five per account. The cadences:
 *   - all four tasks, every thirty minutes. Spec §7.8 and §8.5 say every fifteen; this is a
 *     deliberate departure (below), not an oversight.
 *
 * The queue (reminders, invitations, password-reset links) was drained every minute for a while. On
 * Neon's free plan that kept the database awake around the clock, since it only sleeps after five
 * idle minutes, and spent the month's 100 compute hours in days (2026-12-06). Every fifteen minutes
 * it slept most of the time; every thirty (decision of 2026-12-08, to keep the free plan's hours in
 * hand) it sleeps longer still. The cost: a timed message (a reminder, a trial or arrears warning)
 * leaves up to thirty minutes after its moment, an appointment shows as finished up to thirty
 * minutes later, and a busy slot added in Google Calendar blocks klnda's slots up to thirty minutes
 * later when Google's push is not configured. Messages triggered by an action leave at once
 * (worker.ts deliverNow), and so does the phone verification code, which is not queued. A paid Neon
 * plan would allow going back to fifteen.
 *
 * Five minutes past, not on the hour: on the hour the free database was unreachable for
 * more than 35 s, night after night (2026-12-06 19:00 to 2026-12-07 00:00 UTC), while the runs at
 * :15, :30 and :45 connected in about a second. Off the hour, every run lands in a quiet minute.
 *
 * The Better Stack heartbeat of the jobs expects a beat every thirty minutes (period 1800 s) to
 * match: a longer cadence than the heartbeat's period plus grace reads as jobs that stopped.
 */
export const OFFSET_MINUTES = 5
export const INTERVAL_MINUTES = 30
export const CRON_EXPRESSION = '5,35 * * * *'

export function tasksDueAt(at: Date): TaskName[] {
  const onCadence = at.getUTCMinutes() % INTERVAL_MINUTES === OFFSET_MINUTES
  // A tick off the cadence (a manual run, a delayed cron) still drains the queue.
  return onCadence ? ['notifications', 'jobs', 'payments', 'calendar'] : ['notifications']
}

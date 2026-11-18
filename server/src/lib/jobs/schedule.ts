// Pure scheduling arithmetic for the time-triggered jobs of the spec. Separated from the queries
// that act on it so the intervals can be tested without a database and without waiting.

/** §7.8: a confirmed appointment becomes TERMINE once it ended more than this long ago. */
export const COMPLETION_GRACE_MINUTES = 15

/** §15: the two reminder offsets, fixed. "Aucun réglage n'est exposé" (§18.5). */
export const REMINDER_OFFSETS = [
  { templateKey: 'appt_reminder_24h', hoursBefore: 24 },
  { templateKey: 'appt_reminder_h2', hoursBefore: 2 },
] as const

/** §10.2: trial-end warnings go out three days and one day before expiry. */
export const TRIAL_WARNING_DAYS_BEFORE = [3, 1] as const

/** §10.5: automatic cut seven days after a subscription goes unpaid. */
export const CUT_AFTER_UNPAID_DAYS = 7

/**
 * How long an untouched onboarding draft is kept.
 *
 * Not a rule from the spec, which only asks for the draft to exist (§9.0/§16). It is here because
 * of what a draft holds: step 2 is the RCCM and the NIU, up to 5 MB each, so an abandoned signup
 * would keep about 14 MB of someone's legal documents indefinitely. Thirty days is long enough
 * that nobody loses work they would still come back to, and keeping the documents past that
 * serves no one (ASVS L3 V14: keep personal data no longer than it is needed).
 */
export const ONBOARDING_DRAFT_TTL_DAYS = 30

/**
 * How long a KYC document is kept once nothing needs it any more: one year, decided with the client
 * (CONTRIBUTING.md: anything holding identity documents gets a retention limit and a job enforcing it).
 *
 * "Nothing needs it" means the dossier was rejected and never sent again, the document was replaced
 * by a newer one, or the business was closed. A document of a business under review or approved is
 * still in use and kept. The clock starts at that event — the rejection, the replacement, the
 * closure — not at the upload.
 */
export const KYC_RETENTION_DAYS = 365

/**
 * How old a stored KYC file with no row pointing at it must be before the sweep deletes it.
 *
 * A submission stores its files before it writes its rows (routes/proOnboarding.ts), so for a few
 * seconds a legitimate file has no row yet. A day is far beyond any submission in flight.
 */
export const KYC_ORPHAN_GRACE_HOURS = 24

/** Documents purged per run, so one pass stays short; the next run picks up the rest. */
export const KYC_PURGE_BATCH_SIZE = 500

/**
 * When a reminder should leave for an appointment starting at `startsAt`.
 *
 * Computed from the appointment rather than from "now" so rescheduling an appointment moves its
 * reminders with it: §15 requires reprogramming when `starts_at` changes, and deriving the
 * instant from the appointment makes that automatic rather than something a caller must remember.
 */
export function reminderInstant(startsAt: Date, hoursBefore: number): Date {
  return new Date(startsAt.getTime() - hoursBefore * 3_600_000)
}

/**
 * Whether a reminder is still worth queuing.
 *
 * An appointment booked for tomorrow afternoon has already missed its own J-1 reminder, and an
 * appointment booked an hour ahead has missed both. Queuing a reminder whose moment has passed
 * would send it immediately, so the client would get "your appointment is tomorrow" minutes after
 * booking it. Skipped instead.
 */
export function reminderIsStillUseful(startsAt: Date, hoursBefore: number, now: Date): boolean {
  return reminderInstant(startsAt, hoursBefore).getTime() > now.getTime()
}

/** The logical key of a reminder (§5.8's own example). */
export function reminderLogicalKey(appointmentId: string, templateKey: string): string {
  return `appt:${appointmentId}:${templateKey.replace(/^appt_/, '')}`
}

/**
 * The cutoff below which a confirmed appointment is considered finished (§7.8).
 *
 * The grace period matters: an appointment that ends at 17:00 should not flip to TERMINE at
 * 17:00:01, while the business may still be finishing up and could still mark a no-show.
 */
export function completionCutoff(now: Date): Date {
  return new Date(now.getTime() - COMPLETION_GRACE_MINUTES * 60_000)
}

/**
 * Whether a trial-end warning is due today for a trial ending at `trialEndsAt`.
 *
 * Compared on whole days rather than on an exact instant, because a warning is either sent today
 * or it is not: an hourly job must not send the same warning every hour of the day it falls due.
 * Idempotency in the queue would catch that anyway, but relying on a uniqueness constraint to
 * paper over a wrong schedule hides the mistake.
 */
export function trialWarningDueDays(trialEndsAt: Date, now: Date): number | null {
  const days = wholeDaysBetween(now, trialEndsAt)
  return (TRIAL_WARNING_DAYS_BEFORE as readonly number[]).includes(days) ? days : null
}

/** Logical key for a trial warning, one per offset so both can be sent. */
export function trialWarningLogicalKey(subscriptionId: string, daysBefore: number): string {
  return `sub:${subscriptionId}:trial_ending_j${daysBefore}`
}

/**
 * Whether an unpaid subscription has reached the automatic cut (§10.5).
 *
 * Counted in whole days from `past_due_since`, so the cut lands on the same calendar day
 * regardless of what time the job happens to run.
 */
export function cutIsDue(pastDueSince: Date, now: Date): boolean {
  return wholeDaysBetween(pastDueSince, now) >= CUT_AFTER_UNPAID_DAYS
}

/**
 * Whole days between two instants, floored.
 *
 * Deliberately not calendar-aware: both callers compare a stored timestamp against now, and a
 * timezone-correct day boundary would need the business's own zone for a figure that only ever
 * decides "is it time yet". The spec's own intervals are durations, not dates.
 */
export function wholeDaysBetween(from: Date, to: Date): number {
  return Math.floor((to.getTime() - from.getTime()) / 86_400_000)
}

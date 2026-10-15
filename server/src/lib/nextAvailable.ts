import type { Queryable } from '../db.js'
import { computeAvailabilityDays, type BusinessRow } from './businesses.js'
import { timeToMinutes } from './availability.js'
import { localPartsToUtc, offsetMinutesForTimezone, todayDateKey } from './timezone.js'

/**
 * How far ahead to look for a free slot.
 *
 * Fourteen days covers both availability filters of §11.1, "Aujourd'hui" and "Cette semaine",
 * with a week of margin so a business that is fully booked this week still gets a usable
 * `next_available_at` rather than a null that reads as "never available".
 */
export const NEXT_AVAILABLE_HORIZON_DAYS = 14

/**
 * Computes `businesses.next_available_at` (spec §11.3).
 *
 * The duration used is that of the business's **shortest active service**, on purpose. The
 * search filter asks "does this business have anything free today", not "does it have a slot for
 * one particular service": the shortest service is the one most likely to fit, so using it
 * answers the question the filter is actually asking. A longer service may well have no slot on
 * the same day, which is why the booking page recomputes per service rather than trusting this
 * column.
 *
 * Returns null when the business has no active service, or nothing free within the horizon.
 */
export async function computeNextAvailableAt(db: Queryable, business: BusinessRow): Promise<Date | null> {
  const shortest = await db.query<{ duration_minutes: number }>(
    `SELECT duration_minutes FROM services
     WHERE business_id = $1 AND archived_at IS NULL
     ORDER BY duration_minutes ASC
     LIMIT 1`,
    [business.id],
  )
  const durationMinutes = shortest.rows[0]?.duration_minutes
  if (durationMinutes === undefined) return null

  const offsetMinutes = offsetMinutesForTimezone(business.timezone)
  const from = todayDateKey(offsetMinutes)
  const days = await computeAvailabilityDays(db, business, durationMinutes, from, NEXT_AVAILABLE_HORIZON_DAYS, offsetMinutes)

  const now = Date.now()
  for (const day of days) {
    if (day.isClosed) continue
    for (const slot of day.slots) {
      if (!slot.available) continue
      const instant = localPartsToUtc(day.date, timeToMinutes(slot.time), offsetMinutes)
      // A slot earlier today is free in the grid but cannot be booked, so it is not "next".
      if (instant.getTime() > now) return instant
    }
  }

  return null
}

/** Recomputes the column and returns the stored value. */
export async function refreshNextAvailableAt(db: Queryable, business: BusinessRow): Promise<Date | null> {
  const nextAvailableAt = await computeNextAvailableAt(db, business)
  await db.query('UPDATE businesses SET next_available_at = $2 WHERE id = $1', [business.id, nextAvailableAt])
  return nextAvailableAt
}

/**
 * Whether a stored value needs recomputing before it can be trusted.
 *
 * This is trigger (c) of §11.3, "au franchissement de l'instant stocké". A null has never been
 * computed, and a value in the past describes a slot that has since come and gone. Either way the
 * column cannot answer the filter, so it is recomputed on read.
 *
 * Triggers (a), on every change to appointments, hours, closures or services, and (b), the
 * nightly job, keep this from being the common path. They are separate work; without them this
 * lazy refresh alone is correct but does more recomputing than it should.
 */
export function isNextAvailableStale(storedValue: Date | null, now: Date = new Date()): boolean {
  if (storedValue === null) return true
  return storedValue.getTime() <= now.getTime()
}

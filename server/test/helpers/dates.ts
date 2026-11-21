/**
 * Dates for tests that book, propose or query slots.
 *
 * Bookable dates have to be in the future, and a fixed "future" date is only future until the
 * calendar reaches it: '2026-08-10' was written as a known future Monday, the suite kept booking it
 * after it had passed, and it took the slots-in-the-past defect to notice. These are computed from
 * today instead, in Africa/Douala time (UTC+1 all year, no daylight saving).
 */
const DOUALA_OFFSET_MS = 60 * 60_000

function doualaToday(now: Date): Date {
  const local = new Date(now.getTime() + DOUALA_OFFSET_MS)
  return new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate()))
}

function toKey(date: Date): string {
  return date.toISOString().slice(0, 10)
}

/** A Monday at least three weeks ahead: far enough that no booking rule about notice can bite. */
export function futureMonday(now: Date = new Date()): string {
  const day = doualaToday(now)
  day.setUTCDate(day.getUTCDate() + 21)
  const sinceMonday = (day.getUTCDay() + 6) % 7
  day.setUTCDate(day.getUTCDate() + ((7 - sinceMonday) % 7))
  return toKey(day)
}

/** Yesterday in Douala: every slot of it has started. */
export function yesterday(now: Date = new Date()): string {
  const day = doualaToday(now)
  day.setUTCDate(day.getUTCDate() - 1)
  return toKey(day)
}

// klnda-spec.md §12 — the availability engine, "le cœur du produit". Reimplemented literally
// from the mockups' reference `fitsAt` (§12.2), not redesigned: this file is the one place every
// consumer (public grid, alternative-slot proposals, next_available_at) must go through.

export const SLOT_STEP_MINUTES = 30

export interface BookedInterval {
  startMinutes: number
  durationMinutes: number
}

// A departure `start` is bookable for `durationMinutes` iff all four spec §12.2 conditions hold.
// The buffer is counted on both sides of an existing booking — after it ends, and before the
// candidate's own end — and must also fit before closing time (§17 subtlety #2). The lunch break
// cannot be overlapped even partially (§17 subtlety #3).
export function fitsAt(
  startMinutes: number,
  durationMinutes: number,
  opensAtMinutes: number,
  closesAtMinutes: number,
  lunchStartMinutes: number,
  lunchEndMinutes: number,
  bufferMinutes: number,
  booked: BookedInterval[],
): boolean {
  const from = startMinutes
  const to = from + durationMinutes

  if (from < opensAtMinutes || to + bufferMinutes > closesAtMinutes) return false
  if (to > lunchStartMinutes && from < lunchEndMinutes) return false

  return booked.every((b) => {
    const bFrom = b.startMinutes
    const bTo = b.startMinutes + b.durationMinutes + bufferMinutes
    return to + bufferMinutes <= bFrom || from >= bTo
  })
}

export interface DaySlot {
  time: string
  available: boolean
}

// Grid starts at the 30-minute mark at or before opening — fitsAt's own opens_at check rejects
// any step that lands before opening, so an odd opening time (e.g. 07:45) just costs one
// always-unavailable slot rather than needing special-cased rounding.
export function buildDaySlots(params: {
  opensAtMinutes: number
  closesAtMinutes: number
  lunchStartMinutes: number
  lunchEndMinutes: number
  bufferMinutes: number
  serviceDurationMinutes: number
  booked: BookedInterval[]
  /**
   * Departures at or before this minute of the day are not offered: the day is today and they have
   * already started. Infinity for a day entirely in the past, undefined for a day in the future.
   */
  notAfterMinutes?: number
}): DaySlot[] {
  const { opensAtMinutes, closesAtMinutes, lunchStartMinutes, lunchEndMinutes, bufferMinutes, serviceDurationMinutes, booked, notAfterMinutes } = params
  const firstSlot = Math.floor(opensAtMinutes / SLOT_STEP_MINUTES) * SLOT_STEP_MINUTES

  const slots: DaySlot[] = []
  for (let start = firstSlot; start < closesAtMinutes; start += SLOT_STEP_MINUTES) {
    const started = notAfterMinutes !== undefined && start <= notAfterMinutes
    const available =
      !started && fitsAt(start, serviceDurationMinutes, opensAtMinutes, closesAtMinutes, lunchStartMinutes, lunchEndMinutes, bufferMinutes, booked)
    slots.push({ time: minutesToTime(start), available })
  }
  return slots
}

/**
 * The fifth condition the spec's four take for granted (§12.2, §18.1: "un créneau passé n'étant
 * jamais proposé"): a departure must still be in the future. Expressed as the last minute of
 * `dateKey` that is no longer bookable, in the business's own local time.
 */
export function startedUpTo(dateKey: string, now: { dateKey: string; minutesOfDay: number }): number | undefined {
  if (dateKey < now.dateKey) return Number.POSITIVE_INFINITY
  if (dateKey > now.dateKey) return undefined
  return now.minutesOfDay
}

export function minutesToTime(minutes: number): string {
  const h = Math.floor(minutes / 60)
    .toString()
    .padStart(2, '0')
  const m = (minutes % 60).toString().padStart(2, '0')
  return `${h}:${m}`
}

// Postgres `time` columns come back as 'HH:MM:SS' strings through pg's default parsing.
export function timeToMinutes(time: string): number {
  const [h = '0', m = '0'] = time.split(':')
  return Number(h) * 60 + Number(m)
}

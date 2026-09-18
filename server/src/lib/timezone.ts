// V1 only ever operates in Cameroon (klnda-spec.md §17 subtlety #24: "Africa/Douala, UTC+1, pas
// d'heure d'été") — every business shares one fixed offset, so a full IANA timezone database is
// unneeded complexity. This throws rather than silently miscalculating if that assumption is
// ever violated (a business row with an unsupported timezone).
const FIXED_OFFSETS_MINUTES: Record<string, number> = { 'Africa/Douala': 60 }

export function offsetMinutesForTimezone(timezone: string): number {
  const offset = FIXED_OFFSETS_MINUTES[timezone]
  if (offset === undefined) throw new Error(`Unsupported business timezone: ${timezone}`)
  return offset
}

export interface LocalParts {
  dateKey: string // 'YYYY-MM-DD'
  minutesOfDay: number
}

// Wall-clock components a business would read off a clock on its wall, from a UTC instant —
// never store "14:00" as an instant (§17 #24), this is the one place that instant becomes a
// local reading again.
export function utcToLocalParts(instant: Date, offsetMinutes: number): LocalParts {
  const shifted = new Date(instant.getTime() + offsetMinutes * 60_000)
  return { dateKey: shifted.toISOString().slice(0, 10), minutesOfDay: shifted.getUTCHours() * 60 + shifted.getUTCMinutes() }
}

function parseDateKey(dateKey: string): { year: number; month: number; day: number } {
  const [yearStr, monthStr, dayStr] = dateKey.split('-')
  return { year: Number(yearStr), month: Number(monthStr), day: Number(dayStr) }
}

export function localPartsToUtc(dateKey: string, minutesOfDay: number, offsetMinutes: number): Date {
  const { year, month, day } = parseDateKey(dateKey)
  return new Date(Date.UTC(year, month - 1, day, 0, minutesOfDay, 0) - offsetMinutes * 60_000)
}

export function addDays(dateKey: string, days: number): string {
  const { year, month, day } = parseDateKey(dateKey)
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10)
}

// business_hours.weekday: 0 = lundi … 6 = dimanche (klnda-spec.md §5.4) — JS getUTCDay() is
// Sunday-first (0-6), so shift it.
export function weekdayMondayFirst(dateKey: string): number {
  const { year, month, day } = parseDateKey(dateKey)
  const jsDay = new Date(Date.UTC(year, month - 1, day)).getUTCDay()
  return (jsDay + 6) % 7
}

const DATE_KEY_RE = /^\d{4}-\d{2}-\d{2}$/

export function isValidDateKey(value: string): boolean {
  if (!DATE_KEY_RE.test(value)) return false
  const { year, month, day } = parseDateKey(value)
  const d = new Date(Date.UTC(year, month - 1, day))
  return d.getUTCFullYear() === year && d.getUTCMonth() === month - 1 && d.getUTCDate() === day
}

export function todayDateKey(offsetMinutes: number): string {
  return utcToLocalParts(new Date(), offsetMinutes).dateKey
}

// pg parses a `date` column into a JS Date built from local y/m/d components (no time-of-day),
// via the local Date constructor — not UTC. Reading it back with .toISOString() would shift the
// day whenever the server's local timezone is negative, so this uses the matching local getters
// instead of UTC ones.
export function pgDateToKey(date: Date): string {
  const year = date.getFullYear()
  const month = (date.getMonth() + 1).toString().padStart(2, '0')
  const day = date.getDate().toString().padStart(2, '0')
  return `${year}-${month}-${day}`
}

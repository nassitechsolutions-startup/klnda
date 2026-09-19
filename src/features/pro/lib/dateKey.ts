// Africa/Douala is a fixed UTC+1 offset, no DST (klnda-spec.md §17 #24) — the calendar date a
// business reads off a wall clock, used to drive the agenda's prev/next day-or-week navigation
// without any manual offset math.
const BUSINESS_TIMEZONE = 'Africa/Douala'

export function todayDateKey(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: BUSINESS_TIMEZONE }).format(new Date())
}

export function addDaysKey(dateKey: string, days: number): string {
  const [year, month, day] = dateKey.split('-').map(Number)
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10)
}

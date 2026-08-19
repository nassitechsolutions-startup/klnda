function startOfDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate())
}

export function daysBetween(today: Date, target: Date): number {
  const msPerDay = 24 * 60 * 60 * 1000
  return Math.round((startOfDay(target).getTime() - startOfDay(today).getTime()) / msPerDay)
}

// Finds the next occurrence of `weekday` (0=Sunday..6=Saturday) strictly after today —
// used for demo slots like "next Thursday" so they never collide with the today/tomorrow case.
export function nextWeekday(today: Date, weekday: number, hour: number, minute: number): Date {
  const date = new Date(today.getFullYear(), today.getMonth(), today.getDate(), hour, minute)
  let daysAhead = (weekday - today.getDay() + 7) % 7
  if (daysAhead === 0) daysAhead = 7
  date.setDate(date.getDate() + daysAhead)
  return date
}

export function relativeSlot(today: Date, daysFromToday: number, hour: number, minute: number): Date {
  return new Date(today.getFullYear(), today.getMonth(), today.getDate() + daysFromToday, hour, minute)
}

function capitalize(value: string): string {
  return value.charAt(0).toUpperCase() + value.slice(1)
}

export function formatNextSlot(
  date: Date,
  today: Date,
  locale: string,
  labels: { today: string; tomorrow: string },
): string {
  const time = new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit' }).format(date)
  const dayDiff = daysBetween(today, date)
  if (dayDiff === 0) return `${labels.today} ${time}`
  if (dayDiff === 1) return `${labels.tomorrow} ${time}`
  return `${capitalize(new Intl.DateTimeFormat(locale, { weekday: 'long' }).format(date))} ${time}`
}

export function formatNextSlotShort(date: Date, today: Date, locale: string, tomorrow: string): string {
  const time = new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit' }).format(date)
  const dayDiff = daysBetween(today, date)
  if (dayDiff === 0) return time
  if (dayDiff === 1) return `${tomorrow} ${time}`
  return `${new Intl.DateTimeFormat(locale, { weekday: 'short' }).format(date)} ${time}`
}

function startOfDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate())
}

export function daysBetween(today: Date, target: Date): number {
  const msPerDay = 24 * 60 * 60 * 1000
  return Math.round((startOfDay(target).getTime() - startOfDay(today).getTime()) / msPerDay)
}

function capitalize(value: string): string {
  return value.charAt(0).toUpperCase() + value.slice(1)
}

/**
 * `date` is null when the server found no bookable slot. The caller passes the copy for that case
 * rather than this module inventing one, so it stays translatable.
 */
export function formatNextSlot(
  date: Date | null,
  today: Date,
  locale: string,
  labels: { today: string; tomorrow: string; none: string },
): string {
  if (!date) return labels.none
  const time = new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit' }).format(date)
  const dayDiff = daysBetween(today, date)
  if (dayDiff === 0) return `${labels.today} ${time}`
  if (dayDiff === 1) return `${labels.tomorrow} ${time}`
  return `${capitalize(new Intl.DateTimeFormat(locale, { weekday: 'long' }).format(date))} ${time}`
}

export function formatNextSlotShort(date: Date | null, today: Date, locale: string, labels: { tomorrow: string; none: string }): string {
  if (!date) return labels.none
  const time = new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit' }).format(date)
  const dayDiff = daysBetween(today, date)
  if (dayDiff === 0) return time
  if (dayDiff === 1) return `${labels.tomorrow} ${time}`
  return `${new Intl.DateTimeFormat(locale, { weekday: 'short' }).format(date)} ${time}`
}

export function daysInMonth(year: number, monthIndex: number): number {
  return new Date(year, monthIndex + 1, 0).getDate()
}

// JS getDay() is Sunday-first (0-6); the calendar grid is Monday-first, so shift it.
export function startOffsetMonday(year: number, monthIndex: number): number {
  const jsDay = new Date(year, monthIndex, 1).getDay()
  return (jsDay + 6) % 7
}

export function defaultSelectedDay(year: number, monthIndex: number, today: Date): number {
  const total = daysInMonth(year, monthIndex)
  const isCurrentMonth = today.getFullYear() === year && today.getMonth() === monthIndex
  let day = isCurrentMonth ? today.getDate() : 1
  while (day <= total && new Date(year, monthIndex, day).getDay() === 0) day += 1
  return Math.min(day, total)
}

export function isPastMonth(year: number, monthIndex: number, today: Date): boolean {
  return year < today.getFullYear() || (year === today.getFullYear() && monthIndex < today.getMonth())
}

export function formatBookingDate(date: Date, locale: string): string {
  return new Intl.DateTimeFormat(locale, { weekday: 'long', day: 'numeric', month: 'long' }).format(date)
}

export function formatMonthLabel(date: Date, locale: string): string {
  const label = new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric' }).format(date)
  return label.charAt(0).toUpperCase() + label.slice(1)
}

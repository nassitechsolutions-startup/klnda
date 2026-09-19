// Africa/Douala is a fixed UTC+1 offset, no DST (klnda-spec.md §17 #24) — Intl's own timeZone
// option handles the conversion correctly regardless of the viewer's own local timezone, so
// there's no manual offset math needed on the frontend.
const BUSINESS_TIMEZONE = 'Africa/Douala'

export function formatApptWhen(iso: string, locale: string): string {
  const date = new Date(iso)
  const datePart = new Intl.DateTimeFormat(locale, { weekday: 'short', day: '2-digit', month: 'short', timeZone: BUSINESS_TIMEZONE }).format(date)
  return `${datePart} · ${formatApptTime(iso, locale)}`
}

export function formatApptTime(iso: string, locale: string): string {
  return new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit', timeZone: BUSINESS_TIMEZONE, hour12: false }).format(new Date(iso))
}

export function formatDate(iso: string, locale: string): string {
  return new Intl.DateTimeFormat(locale, { day: '2-digit', month: 'long', year: 'numeric', timeZone: BUSINESS_TIMEZONE }).format(new Date(iso))
}

export function formatRelativeTime(iso: string, locale: string): string {
  const diffMs = new Date(iso).getTime() - Date.now()
  const diffMin = Math.round(diffMs / 60_000)
  const rtf = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' })
  if (Math.abs(diffMin) < 60) return rtf.format(diffMin, 'minute')
  const diffHour = Math.round(diffMin / 60)
  if (Math.abs(diffHour) < 24) return rtf.format(diffHour, 'hour')
  return rtf.format(Math.round(diffHour / 24), 'day')
}

/** "Africa/Douala" → "Douala": the place a client recognises, rather than the IANA zone name. */
export function timezoneCity(timezone: string): string {
  return (timezone.split('/').pop() ?? timezone).replace(/_/g, ' ')
}

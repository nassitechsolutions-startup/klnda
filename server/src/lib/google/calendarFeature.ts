import type { Queryable } from '../../db.js'
import { env } from '../../env.js'
import { AesGcmTokenCipher, parseTokenKeys } from '../tokenCipher.js'
import { HttpGoogleCalendarApi } from './calendarApi.js'
import type { GoogleCalendarConfig, GoogleOAuthConfig } from './config.js'
import { CalendarSync } from './calendarSync.js'
import { HttpGoogleOAuthClient } from './oauth.js'

export interface CalendarFeature {
  oauth: GoogleOAuthConfig
  calendar: GoogleCalendarConfig
  sync: CalendarSync
}

/**
 * The calendar sync as configured in the environment, or nothing.
 *
 * Its own module so scripts/calendar.ts can build it without importing the HTTP app (Fastify, every
 * route, and the settings only the server needs, such as COOKIE_SECRET). A scheduled process gets
 * the configuration it uses and nothing else.
 */
export function defaultCalendarFeature(db: Queryable, log?: { warn: (details: Record<string, unknown>, message: string) => void }): CalendarFeature | undefined {
  const oauth = env.google
  const calendar = env.googleCalendar
  if (!oauth || !calendar) return undefined
  const sync = new CalendarSync({
    db,
    cipher: new AesGcmTokenCipher(parseTokenKeys(calendar.tokenKeys)),
    tokens: new HttpGoogleOAuthClient({ clientId: oauth.clientId, clientSecret: oauth.clientSecret }),
    api: new HttpGoogleCalendarApi(),
    webhookUrl: calendar.webhookUrl,
    log,
  })
  return { oauth, calendar, sync }
}

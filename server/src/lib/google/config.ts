// Google OAuth client settings (spec §6.2 sign-in, §8.5 Calendar).
//
// One OAuth client, created in the client's own Google Cloud project, serves both flows; each flow
// has its own redirect URI registered on that client. Everything is optional as a whole: unset, the
// Google button reports itself unavailable and the Calendar panel stays hidden. Half a
// configuration is refused at start-up, because it would fail on the first real attempt instead.

export interface GoogleOAuthConfig {
  clientId: string
  clientSecret: string
  /** Where Google sends the browser back after sign-in: …/api/auth/google/callback. */
  signInRedirectUri: string
}

const NAMES = ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'GOOGLE_SIGNIN_REDIRECT_URI'] as const

export class GoogleConfigError extends Error {}

export function parseGoogleConfig(read: (name: string) => string | undefined, isProduction: boolean): GoogleOAuthConfig | undefined {
  const values = NAMES.map((name) => read(name))
  const set = values.filter((v) => v !== undefined).length
  if (set === 0) return undefined
  if (set !== NAMES.length) {
    const missing = NAMES.filter((_, i) => values[i] === undefined)
    throw new GoogleConfigError(`Google OAuth is partly configured: ${missing.join(', ')} missing. Set all of ${NAMES.join(', ')} or none.`)
  }
  const [clientId, clientSecret, signInRedirectUri] = values as [string, string, string]
  checkRedirectUri('GOOGLE_SIGNIN_REDIRECT_URI', signInRedirectUri, isProduction)
  return { clientId, clientSecret, signInRedirectUri }
}

/**
 * A redirect URI carries the authorisation code. Over plain HTTP anyone on the path could read it,
 * so production refuses anything but HTTPS; development may use http://localhost.
 */
function checkRedirectUri(name: string, value: string, isProduction: boolean): void {
  let url: URL
  try {
    url = new URL(value)
  } catch {
    throw new GoogleConfigError(`${name} is not a valid URL.`)
  }
  const isLocal = url.hostname === 'localhost' || url.hostname === '127.0.0.1'
  if (url.protocol === 'https:') return
  if (url.protocol === 'http:' && isLocal && !isProduction) return
  throw new GoogleConfigError(`${name} must use https${isProduction ? '' : ' (or http://localhost in development)'}.`)
}

export interface GoogleCalendarConfig {
  /** Where Google sends the browser back after the calendar consent: …/api/pro/calendar/callback. */
  redirectUri: string
  /** TOKEN_ENCRYPTION_KEYS, `id:base64key[,…]`: seals the stored OAuth tokens (lib/tokenCipher.ts). */
  tokenKeys: string
  /**
   * Public HTTPS address of POST /api/webhooks/google-calendar. Optional: without it, busy times are
   * imported by the scheduled pass alone (every 30 minutes) instead of also on Google's push.
   */
  webhookUrl?: string
}

/**
 * Calendar sync (§8.5) on top of the OAuth client. Off unless GOOGLE_CALENDAR_REDIRECT_URI is set;
 * then the encryption keys are mandatory, because tokens are never stored in the clear.
 */
export function parseGoogleCalendarConfig(
  read: (name: string) => string | undefined,
  isProduction: boolean,
  oauth: GoogleOAuthConfig | undefined,
): GoogleCalendarConfig | undefined {
  const redirectUri = read('GOOGLE_CALENDAR_REDIRECT_URI')
  if (!redirectUri) return undefined
  if (!oauth) throw new GoogleConfigError('GOOGLE_CALENDAR_REDIRECT_URI is set but the Google OAuth client (GOOGLE_CLIENT_ID, …) is not.')
  const tokenKeys = read('TOKEN_ENCRYPTION_KEYS')
  if (!tokenKeys) throw new GoogleConfigError('TOKEN_ENCRYPTION_KEYS is required with GOOGLE_CALENDAR_REDIRECT_URI: calendar tokens are stored encrypted.')
  checkRedirectUri('GOOGLE_CALENDAR_REDIRECT_URI', redirectUri, isProduction)
  const webhookUrl = read('GOOGLE_CALENDAR_WEBHOOK_URL')
  if (webhookUrl && new URL(webhookUrl).protocol !== 'https:') throw new GoogleConfigError('GOOGLE_CALENDAR_WEBHOOK_URL must use https (Google refuses anything else).')
  return { redirectUri, tokenKeys, webhookUrl }
}

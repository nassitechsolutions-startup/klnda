/**
 * What the request log may show of a URL.
 *
 * Fastify logs every request's URL, query string included. The Google callbacks (sign-in and
 * Calendar, routes/googleAuth.ts and proCalendar.ts) receive the authorization code and the state
 * in the query string, so both were written to the logs in clear (found 2026-12-07). The code is
 * single-use and bound to a PKCE verifier, but a log is no place for a credential (ASVS V14:
 * sensitive data never logged). Values of these parameters are replaced; the parameter names stay,
 * so the log still says what kind of request it was.
 */
const SENSITIVE_PARAMS = new Set(['code', 'state', 'token', 'id_token', 'access_token', 'refresh_token', 'key', 'secret', 'password'])

export function redactUrl(url: string): string {
  const queryStart = url.indexOf('?')
  if (queryStart === -1) return url
  const path = url.slice(0, queryStart)
  const parts = url
    .slice(queryStart + 1)
    .split('&')
    .map((part) => {
      const equals = part.indexOf('=')
      const name = equals === -1 ? part : part.slice(0, equals)
      let decoded = name
      try {
        decoded = decodeURIComponent(name)
      } catch {
        // A malformed name is logged as it is: it carries no value of ours.
      }
      return equals !== -1 && SENSITIVE_PARAMS.has(decoded.toLowerCase()) ? `${name}=[redacted]` : part
    })
  return `${path}?${parts.join('&')}`
}

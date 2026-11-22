import { z } from 'zod'
import { generateToken } from '../tokens.js'

// One OAuth round trip, held between /start and /callback in a cookie on the API's origin.
//
// The cookie is httpOnly, signed with COOKIE_SECRET (so it cannot be forged or edited), limited to
// the Google routes, and lives ten minutes. It carries:
// - `state`, compared with what Google sends back: a callback this browser did not start is refused,
//   which is what stops an attacker logging a victim into the attacker's account (login CSRF);
// - `nonce`, which must come back inside the signed ID token, binding the token to this attempt;
// - the PKCE verifier, so an intercepted authorisation code is useless on its own.
// It is cleared on the callback, success or not, so it cannot be replayed.

export const GOOGLE_OAUTH_COOKIE = 'klnda_google_oauth'
export const GOOGLE_OAUTH_TTL_SECONDS = 600

const transactionSchema = z.object({
  state: z.string().min(32),
  nonce: z.string().min(32),
  verifier: z.string().min(43).max(128),
  intent: z.enum(['client', 'pro', 'calendar']),
  from: z.string().optional(),
  /** For a calendar connection: the business it was started for, checked again on return. */
  businessId: z.string().optional(),
  createdAt: z.number(),
})

export type GoogleIntent = 'client' | 'pro'
export type GoogleTransactionIntent = GoogleIntent | 'calendar'
export type GoogleTransaction = z.infer<typeof transactionSchema>

export function newTransaction(
  intent: GoogleTransactionIntent,
  from: string | undefined,
  now = Date.now(),
  businessId?: string,
): GoogleTransaction {
  return { state: generateToken(), nonce: generateToken(), verifier: generateToken() + generateToken(), intent, from, businessId, createdAt: now }
}

export function encodeTransaction(transaction: GoogleTransaction): string {
  return Buffer.from(JSON.stringify(transaction)).toString('base64url')
}

/** The transaction, or undefined when the value is malformed or older than its lifetime. */
export function decodeTransaction(value: string, now = Date.now()): GoogleTransaction | undefined {
  try {
    const parsed = transactionSchema.safeParse(JSON.parse(Buffer.from(value, 'base64url').toString('utf8')))
    if (!parsed.success) return undefined
    if (now - parsed.data.createdAt > GOOGLE_OAUTH_TTL_SECONDS * 1000 || parsed.data.createdAt > now + 60_000) return undefined
    return parsed.data
  } catch {
    return undefined
  }
}

/**
 * A path inside the web app to return to after sign-in, or undefined.
 *
 * Only a same-site path: it must start with a single "/" and contain no backslash, scheme or
 * control character. "//evil.example" and "/\evil.example" are both read by browsers as another
 * host, which would make the sign-in flow an open redirect.
 */
export function safeReturnPath(raw: unknown): string | undefined {
  if (typeof raw !== 'string' || raw.length === 0 || raw.length > 200) return undefined
  if (!raw.startsWith('/') || raw.startsWith('//')) return undefined
  if (/[\\\s\u0000-\u001f\u007f]/.test(raw)) return undefined
  return raw
}

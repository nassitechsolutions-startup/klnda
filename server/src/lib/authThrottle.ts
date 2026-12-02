/**
 * Brute-force protection for credential endpoints (klnda-spec.md §5.2's `auth_throttle`).
 *
 * This table has been in the schema from the start, with `login:aicha@klnda.cm` and
 * `reset:ip:1.2.3.4` as its documented example keys, and nothing used it. The password login was
 * therefore protected by nothing but the global rate limit — 300 requests a minute per address,
 * which is 18,000 password guesses an hour against one account. bcrypt at 12 rounds slows each
 * attempt, it does not bound how many there are.
 *
 * Counted in Postgres rather than in memory, for the same reason the contact form's ceiling is:
 * the limit has to survive a restart and hold across instances, since the app processes are meant
 * to be stateless (Twelve-Factor, factor 6).
 *
 * Two keys per login attempt, both required to pass:
 *
 *   - `login:<email>` — stops one account being ground down from many addresses, which is what a
 *     botnet or a residential proxy pool gives an attacker for free.
 *   - `login:ip:<ip>` — stops one address spraying one password across many accounts, which the
 *     per-account key cannot see at all.
 *
 * Neither alone is enough, and that is the point: they fail in opposite directions.
 */
import type { Queryable } from '../db.js'

/** Attempts allowed inside the window before the key is locked. */
export const LOGIN_MAX_ATTEMPTS_PER_EMAIL = 10
export const LOGIN_MAX_ATTEMPTS_PER_IP = 30
export const RESET_MAX_ATTEMPTS_PER_IP = 10
/**
 * Wrong superadmin codes allowed per admin session's user before the code is locked for them.
 *
 * Lower than the login limit: the person typing it already holds a back-office session, knows the
 * code if they are entitled to it, and has no reason to miss it five times in a quarter of an hour.
 */
export const SUPERADMIN_CODE_MAX_ATTEMPTS = 5

/**
 * The counting window, and the lockout once it is exceeded.
 *
 * Fifteen minutes of lockout is long enough to make an online attack pointless — ten guesses a
 * quarter of an hour is nothing against any password with a shred of entropy — and short enough
 * that a person who genuinely forgot theirs is not locked out for the day. A lockout that
 * punishes the legitimate user harder than the attacker gets disabled by whoever owns the
 * product, which is worse than a shorter one.
 */
export const THROTTLE_WINDOW_SECONDS = 15 * 60
export const THROTTLE_BLOCK_SECONDS = 15 * 60

export interface ThrottleRule {
  key: string
  maxAttempts: number
}

/** §5.2's own key shapes, in one place so the two call sites cannot invent variants. */
export function loginThrottleRules(email: string, ip: string): ThrottleRule[] {
  return [loginEmailThrottleRule(email), { key: `login:ip:${ip}`, maxAttempts: LOGIN_MAX_ATTEMPTS_PER_IP }]
}

/** The per-address half of the login throttle, on its own for the code that must clear it. */
export function loginEmailThrottleRule(email: string): ThrottleRule {
  // Lowercased: addresses are compared case-insensitively at login, so the counter must be too,
  // or `Aicha@` and `aicha@` would each get their own quota against the same account.
  return { key: `login:${email.trim().toLowerCase()}`, maxAttempts: LOGIN_MAX_ATTEMPTS_PER_EMAIL }
}

/**
 * Keyed on the signed-in admin rather than the address: the code is checked only behind an admin
 * session, and the threat is that session (or a stolen one) guessing it.
 */
export function superadminCodeThrottleRules(actorUserId: string): ThrottleRule[] {
  return [{ key: `superadmin-code:${actorUserId}`, maxAttempts: SUPERADMIN_CODE_MAX_ATTEMPTS }]
}

export function resetThrottleRules(ip: string): ThrottleRule[] {
  return [{ key: `reset:ip:${ip}`, maxAttempts: RESET_MAX_ATTEMPTS_PER_IP }]
}

/**
 * Whether any of these keys is currently locked.
 *
 * Checked before the credential is verified, so a locked key costs no bcrypt comparison and no
 * database read of the user — a lockout that still did the expensive work would leave the
 * endpoint usable as a CPU exhaustion lever.
 */
export async function isThrottled(db: Queryable, rules: ThrottleRule[]): Promise<boolean> {
  if (rules.length === 0) return false
  const result = await db.query<{ blocked: boolean }>(
    `SELECT true AS blocked FROM auth_throttle
      WHERE key = ANY($1::text[]) AND blocked_until IS NOT NULL AND blocked_until > now()
      LIMIT 1`,
    [rules.map((rule) => rule.key)],
  )
  return result.rows.length > 0
}

/**
 * Records a failed attempt against every key, and locks the ones that have gone over.
 *
 * One statement per key, and the whole thing is a single upsert rather than a read followed by a
 * write: two attempts arriving together would otherwise both read the same count and both write
 * the same incremented value, and an attacker running requests in parallel is the expected case,
 * not an unlucky one.
 *
 * The window rolls forward only when it has fully elapsed. Resetting it on every attempt would
 * let an attacker keep the count at one by pacing requests just inside the window.
 */
export async function recordFailure(db: Queryable, rules: ThrottleRule[]): Promise<void> {
  for (const rule of rules) {
    await db.query(
      `INSERT INTO auth_throttle (key, hits, window_start)
       VALUES ($1, 1, now())
       ON CONFLICT (key) DO UPDATE SET
         hits = CASE
                  WHEN auth_throttle.window_start < now() - ($2 || ' seconds')::interval THEN 1
                  ELSE auth_throttle.hits + 1
                END,
         window_start = CASE
                          WHEN auth_throttle.window_start < now() - ($2 || ' seconds')::interval THEN now()
                          ELSE auth_throttle.window_start
                        END,
         blocked_until = CASE
                           WHEN auth_throttle.window_start < now() - ($2 || ' seconds')::interval THEN NULL
                           WHEN auth_throttle.hits + 1 >= $3 THEN now() + ($4 || ' seconds')::interval
                           ELSE auth_throttle.blocked_until
                         END`,
      [rule.key, String(THROTTLE_WINDOW_SECONDS), rule.maxAttempts, String(THROTTLE_BLOCK_SECONDS)],
    )
  }
}

/**
 * Counts an attempt BEFORE it is checked, and says whether it may go ahead.
 *
 * isThrottled-then-recordFailure leaves a gap the length of a bcrypt comparison: every request
 * already in flight passes the check before the first failure is written, so a burst of parallel
 * guesses all get compared. Here the slot is taken in the same upsert that reads the count, so at
 * most `maxAttempts` attempts per window ever reach the comparison, however many arrive at once.
 *
 * A successful attempt calls clearThrottle afterwards, which gives the slots back.
 */
export async function reserveAttempt(db: Queryable, rule: ThrottleRule): Promise<boolean> {
  const result = await db.query<{ hits: number }>(
    `INSERT INTO auth_throttle (key, hits, window_start)
     VALUES ($1, 1, now())
     ON CONFLICT (key) DO UPDATE SET
       hits = CASE
                WHEN auth_throttle.window_start < now() - ($2 || ' seconds')::interval THEN 1
                ELSE auth_throttle.hits + 1
              END,
       window_start = CASE
                        WHEN auth_throttle.window_start < now() - ($2 || ' seconds')::interval THEN now()
                        ELSE auth_throttle.window_start
                      END
     RETURNING hits`,
    [rule.key, String(THROTTLE_WINDOW_SECONDS)],
  )
  return Number(result.rows[0]?.hits ?? Infinity) <= rule.maxAttempts
}

/**
 * Clears the counters after a successful authentication.
 *
 * Only the keys that belong to this attempt, so a legitimate sign-in cannot be used to wipe the
 * counter an attacker is accumulating against a *different* account. The shared address key is
 * cleared too: an address that just proved it has a valid credential is not the one being
 * throttled for.
 */
export async function clearThrottle(db: Queryable, rules: ThrottleRule[]): Promise<void> {
  if (rules.length === 0) return
  await db.query('DELETE FROM auth_throttle WHERE key = ANY($1::text[])', [rules.map((rule) => rule.key)])
}

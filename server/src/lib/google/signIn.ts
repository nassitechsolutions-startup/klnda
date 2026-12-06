import type { Queryable } from '../../db.js'
import { isUniqueViolation } from '../pgErrors.js'
import type { GoogleIdentity } from './oauth.js'
import type { GoogleIntent } from './transaction.js'

// spec §6.2: "Continuer avec Google → compte créé/relié via google_sub".
//
// Linking, deliberately narrow: an account is found by its `google_sub` only. A Google identity
// whose e-mail already belongs to a klnda account WITHOUT that `google_sub` is refused rather than
// silently attached. Attaching it would hand the existing account (its appointments, its business)
// to whoever controls that Google account, on the strength of the address alone; the person signs
// in with their password instead. This is stricter than "relié" could be read to allow, on purpose.
//
// One account, one role. Someone whose Google account is already a CLIENT account and who starts
// from the pro signup is not signed into their client space as if nothing happened (they asked for
// a business account and would land, unexplained, on their appointments): the attempt is refused
// with `client_account`, and the page tells them to use another address for the business. The
// same intent on an e-mail that already has an account answers `email_taken_pro`, which says the
// same thing without saying which kind of account the address holds.

export type GoogleSignInNext = 'done' | 'profile' | 'pro-onboarding'

export type GoogleSignInOutcome =
  | { kind: 'signed-in'; userId: string; next: GoogleSignInNext; created: boolean }
  | { kind: 'refused'; reason: 'email_unverified' | 'email_taken' | 'email_taken_pro' | 'client_account' | 'banned' | 'not_allowed' }

interface UserRow {
  id: string
  role: string
  status: string
  phone_verified_at: Date | null
}

/** Terms version accepted by continuing with Google; the button states it (§6.1). */
export const GOOGLE_CGU_VERSION = 'v1'

function nextFor(row: Pick<UserRow, 'role' | 'phone_verified_at'>, created: boolean): GoogleSignInNext {
  if (row.role === 'business_owner') return created ? 'pro-onboarding' : 'done'
  // §6.3 / §17 #20: the phone number is a toll for a client, Google or not.
  return row.phone_verified_at ? 'done' : 'profile'
}

function displayName(identity: GoogleIdentity): string {
  const name = identity.name?.trim()
  if (name) return name.slice(0, 120)
  return identity.email.split('@')[0]?.slice(0, 120) || 'Client'
}

export async function resolveGoogleSignIn(db: Queryable, identity: GoogleIdentity, intent: GoogleIntent): Promise<GoogleSignInOutcome> {
  // An address Google has not verified proves nothing about who owns it.
  if (!identity.emailVerified) return { kind: 'refused', reason: 'email_unverified' }

  for (let attempt = 0; attempt < 2; attempt++) {
    const existing = await db.query<UserRow>(
      'SELECT id, role, status, phone_verified_at FROM users WHERE google_sub = $1 AND deleted_at IS NULL',
      [identity.sub],
    )
    const user = existing.rows[0]
    if (user) {
      if (user.status === 'banned') return { kind: 'refused', reason: 'banned' }
      // Back-office accounts are created by a superadmin with a password (§6.5) and never sign in
      // through a third party: their protection must not depend on someone's Google account.
      if (user.role !== 'client' && user.role !== 'business_owner') return { kind: 'refused', reason: 'not_allowed' }
      if (intent === 'pro' && user.role === 'client') return { kind: 'refused', reason: 'client_account' }
      await db.query('UPDATE users SET last_login_at = now() WHERE id = $1', [user.id])
      return { kind: 'signed-in', userId: user.id, next: nextFor(user, false), created: false }
    }

    const byEmail = await db.query('SELECT 1 FROM users WHERE email = $1 AND deleted_at IS NULL', [identity.email])
    if (byEmail.rows.length > 0) return { kind: 'refused', reason: intent === 'pro' ? 'email_taken_pro' : 'email_taken' }

    const role = intent === 'pro' ? 'business_owner' : 'client'
    try {
      const created = await db.query<UserRow>(
        `INSERT INTO users (role, full_name, email, google_sub, cgu_accepted_at, cgu_version)
         VALUES ($1, $2, $3, $4, now(), $5)
         RETURNING id, role, status, phone_verified_at`,
        [role, displayName(identity), identity.email, identity.sub, GOOGLE_CGU_VERSION],
      )
      const row = created.rows[0]
      if (!row) throw new Error('INSERT ... RETURNING returned no row')
      await db.query('UPDATE users SET last_login_at = now() WHERE id = $1', [row.id])
      return { kind: 'signed-in', userId: row.id, next: nextFor(row, true), created: true }
    } catch (err) {
      // Two callbacks for the same new identity at once: the loser looks again and finds the
      // winner's row by google_sub. An e-mail taken in the meantime is refused like above.
      if (isUniqueViolation(err, 'users_email_uniq')) return { kind: 'refused', reason: intent === 'pro' ? 'email_taken_pro' : 'email_taken' }
      if (isUniqueViolation(err, 'users_google_sub_key') && attempt === 0) continue
      throw err
    }
  }
  throw new Error('google sign-in: could not resolve the account')
}

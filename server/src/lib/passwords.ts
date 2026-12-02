import bcrypt from 'bcryptjs'

// Slow, salted hash for human-chosen secrets an attacker could brute-force offline from a
// leaked DB — passwords only. OTP codes and session/reset tokens use sha256Hex (lib/tokens.ts)
// instead: they're either high-entropy random or already rate-limited, so a fast hash is
// correct there and bcrypt would just waste CPU on every request.
const BCRYPT_ROUNDS = 12

export function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, BCRYPT_ROUNDS)
}

export function verifyPassword(password: string, hash: string): Promise<boolean> {
  return bcrypt.compare(password, hash)
}

/**
 * A real bcrypt hash of a value nothing will ever match.
 *
 * Compared against when the account does not exist, so the unknown-account path costs the same
 * bcrypt round trip as the real one. Without it, identical error wording still leaked the
 * account's existence through response time.
 *
 * A constant rather than a hash computed on the fly: hashing is the expensive half, and doing it
 * per request would hand an attacker a way to spend our CPU by naming accounts at random.
 */
export const ABSENT_USER_PASSWORD_HASH = '$2a$12$C6UzMDM.H6dfI/f/IKcEe.Nn4ptQBXnuLNgfcPbS4HJgrCdPo2tUK'

/**
 * Whether an issued temporary password may still be used (spec §6.5): there is one, and it has an
 * expiry that has not passed. A temporary password without an expiry is NOT usable: failing closed,
 * so a row written without one (a manual fix, a future insert path) cannot open an account forever.
 * Shared by sign-in and change-password, so the two can never disagree on it.
 */
export function temporaryPasswordUsable(hash: string | null, expiresAt: string | Date | null, now: Date = new Date()): hash is string {
  return Boolean(hash) && expiresAt !== null && new Date(expiresAt) > now
}

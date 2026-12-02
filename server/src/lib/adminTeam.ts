import { randomInt } from 'node:crypto'

export type AdminRole = 'superadmin' | 'admin'

export interface AdminAccountRow {
  id: string
  full_name: string
  email: string
  role: string
  last_login_at: Date | null
  invite_pending: boolean
}

export interface AdminAccountView {
  id: string
  fullName: string
  email: string
  role: AdminRole
  /** Null until the first sign-in — the list shows "jamais connecté" (§6.5). */
  lastLoginAt: string | null
  /**
   * An admin who has not chosen their own password yet: the invitation can be sent again with a
   * fresh temporary password (§6.5). Never true for a superadmin.
   */
  invitePending: boolean
}

export function adminAccountView(row: AdminAccountRow): AdminAccountView {
  return {
    id: row.id,
    fullName: row.full_name,
    email: row.email,
    role: row.role === 'superadmin' ? 'superadmin' : 'admin',
    lastLoginAt: row.last_login_at?.toISOString() ?? null,
    invitePending: row.invite_pending,
  }
}

/**
 * Whether an account may be removed from the back-office UI.
 *
 * §6.5: "Un superadmin ne peut pas être retiré depuis l'UI." Enforced here as well as hidden in
 * the frontend, because a hidden button is not an access control.
 */
export function canRemoveAdmin(role: string): boolean {
  return role !== 'superadmin'
}

/**
 * Alphabet for the temporary password.
 *
 * Excludes the characters that are read wrong when a password is dictated over the phone or
 * copied from an e-mail: 0/O, 1/l/I, and the pairs that look alike in a condensed font. An admin
 * who mistypes their one-time password has no way to retry it.
 */
const TEMP_PASSWORD_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789'

/**
 * Length of the generated temporary password.
 *
 * Longer than the 12 characters §6.5 requires of the password the admin then chooses, because
 * this one is machine-generated and travels by e-mail: there is no usability reason to keep it
 * short, and every extra character is free entropy against a stolen mailbox.
 */
const TEMP_PASSWORD_LENGTH = 16

/**
 * A one-time password for a newly created admin (§6.5).
 *
 * Uses randomInt, which draws from the platform CSPRNG, rather than Math.random: this value is
 * the only thing standing between an e-mail and back-office access until it is changed.
 */
export function generateTemporaryPassword(): string {
  let password = ''
  for (let i = 0; i < TEMP_PASSWORD_LENGTH; i++) {
    password += TEMP_PASSWORD_ALPHABET[randomInt(0, TEMP_PASSWORD_ALPHABET.length)]
  }
  return password
}

/** How long a temporary password stays usable before the admin has to be re-invited. */
export const TEMP_PASSWORD_TTL_HOURS = 72

/**
 * Minimum gap between two invitations to the same admin.
 *
 * It serialises concurrent resends (see the reinvite route) and keeps a double click, or a script,
 * from flooding the admin's mailbox with passwords that each cancel the last.
 */
export const REINVITE_COOLDOWN_SECONDS = 60

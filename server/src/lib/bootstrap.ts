import type { Queryable } from '../db.js'
import { generateTemporaryPassword, TEMP_PASSWORD_TTL_HOURS } from './adminTeam.js'
import { CATEGORIES } from './categories.js'
import { hashPassword } from './passwords.js'
import { validateEmailField } from './validation.js'

/**
 * What a production database needs before anyone can use the platform, and nothing more.
 *
 * The migrations create an empty schema. The dev seed fills it with demo businesses and demo
 * passwords, which must never reach production. This is the production counterpart:
 *
 *   - the business categories (reference data);
 *   - the platform settings row: the client's contact details, and a random superadmin code (§6.5);
 *   - one superadmin account, with a random temporary password that expires and must be changed at
 *     first sign-in, exactly like an admin invited from the back office.
 *
 * Safe to run again: it never overwrites settings, never resets a code, and never creates a second
 * superadmin or touches an existing one. Secrets are generated only for what it creates, and are
 * returned to the caller once; only their bcrypt hashes are stored.
 */

export type BootstrapInput = {
  superadminEmail: string
  superadminName: string
  contactPhone: string
  contactEmail: string
  contactAddress: string
}

export type BootstrapResult = {
  categories: number
  /** Present only when this run created the settings row. */
  superadminCode?: string
  /** Present only when this run created the superadmin. */
  superadmin?: { email: string; temporaryPassword: string; expiresInHours: number }
}

/** The input checks, run before anything is written. Throws with the first problem found. */
export function validateBootstrapInput(input: BootstrapInput): BootstrapInput {
  const trimmed = Object.fromEntries(Object.entries(input).map(([k, v]) => [k, typeof v === 'string' ? v.trim() : v])) as BootstrapInput
  if (validateEmailField(trimmed.superadminEmail)) throw new Error('BOOTSTRAP_SUPERADMIN_EMAIL is not a valid e-mail address.')
  if (!trimmed.superadminName) throw new Error('BOOTSTRAP_SUPERADMIN_NAME is required.')
  if (!/^\+[1-9]\d{7,14}$/.test(trimmed.contactPhone)) throw new Error('BOOTSTRAP_CONTACT_PHONE must be in international form, e.g. +2376XXXXXXXX.')
  if (validateEmailField(trimmed.contactEmail)) throw new Error('BOOTSTRAP_CONTACT_EMAIL is not a valid e-mail address.')
  if (!trimmed.contactAddress) throw new Error('BOOTSTRAP_CONTACT_ADDRESS is required.')
  return trimmed
}

/** Runs inside the caller's transaction, so a failure part-way leaves nothing behind. */
export async function bootstrapPlatform(db: Queryable, rawInput: BootstrapInput): Promise<BootstrapResult> {
  const input = validateBootstrapInput(rawInput)
  const result: BootstrapResult = { categories: 0 }

  for (const category of CATEGORIES) {
    // DO NOTHING rather than the seed's DO UPDATE: an admin may have renamed a category since.
    const inserted = await db.query(
      `INSERT INTO business_categories (slug, name_fr, name_en, icon, position)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (slug) DO NOTHING`,
      [category.slug, category.nameFr, category.nameEn, category.icon, category.position],
    )
    result.categories += inserted.rowCount ?? 0
  }

  const superadminCode = generateTemporaryPassword()
  const settings = await db.query(
    `INSERT INTO platform_settings (id, contact_phone, contact_email, contact_address, superadmin_code_hash)
     VALUES (1, $1, $2, $3, $4)
     ON CONFLICT (id) DO NOTHING`,
    [input.contactPhone, input.contactEmail, input.contactAddress, await hashPassword(superadminCode)],
  )
  if (settings.rowCount === 1) result.superadminCode = superadminCode

  // Any superadmin, whatever its state: a second one is never created behind the first one's back.
  const existing = await db.query(`SELECT 1 FROM users WHERE role = 'superadmin' LIMIT 1`)
  if (existing.rowCount === 0) {
    const temporaryPassword = generateTemporaryPassword()
    const hash = await hashPassword(temporaryPassword)
    // The same shape as an admin invited from the back office (routes/adminTeam.ts): no real
    // password until the forced first change, so the temporary one stops working after
    // TEMP_PASSWORD_TTL_HOURS, and the back office stays closed until it has been replaced
    // (lib/adminAuth.ts).
    await db.query(
      `INSERT INTO users (
         role, full_name, email, password_hash, temp_password_hash, temp_password_expires_at,
         must_change_password, cgu_accepted_at
       )
       VALUES ('superadmin', $1, $2, NULL, $3, now() + interval '${TEMP_PASSWORD_TTL_HOURS} hours', true, now())`,
      [input.superadminName, input.superadminEmail, hash],
    )
    result.superadmin = { email: input.superadminEmail, temporaryPassword, expiresInHours: TEMP_PASSWORD_TTL_HOURS }
  }

  return result
}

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

export interface BootstrapOptions {
  /**
   * Replace the superadmin code even though the settings exist: the recovery path when the code was
   * lost. Nothing else in the platform can reset it.
   */
  resetSuperadminCode?: boolean
}

/** Serialises concurrent runs, so two of them can never both find no superadmin and both create one. */
export const BOOTSTRAP_LOCK_SQL = "SELECT pg_advisory_xact_lock(hashtext('klnda:bootstrap'))"

/** Runs inside the caller's transaction, so a failure part-way leaves nothing behind. */
export async function bootstrapPlatform(db: Queryable, rawInput: BootstrapInput, options: BootstrapOptions = {}): Promise<BootstrapResult> {
  const input = validateBootstrapInput(rawInput)
  // Taken first and held to the end of the transaction: every check below reads, then writes, and
  // only this makes the pair atomic against a second run (CONTRIBUTING, idempotency in the database).
  await db.query(BOOTSTRAP_LOCK_SQL)
  const result: BootstrapResult = { categories: 0 }

  // Only into an empty catalog. Once there is one, the back-office owns it (routes/adminCategories.ts):
  // a re-run, such as resetting a lost superadmin code, must not bring back a category an admin
  // deleted, nor stop on a name an admin gave to another one.
  const catalog = await db.query('SELECT 1 FROM business_categories LIMIT 1')
  if (catalog.rows.length === 0) {
    for (const category of CATEGORIES) {
      // No conflict target: a slug or a name already taken is skipped, whichever it is.
      const inserted = await db.query(
        `INSERT INTO business_categories (slug, name_fr, name_en, icon, position)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT DO NOTHING`,
        [category.slug, category.nameFr, category.nameEn, category.icon, category.position],
      )
      result.categories += inserted.rowCount ?? 0
    }
  }

  // A code is generated only when it is stored: never one that matches nothing.
  const settingsExist = ((await db.query('SELECT 1 FROM platform_settings WHERE id = 1')).rowCount ?? 0) > 0
  if (!settingsExist) {
    const superadminCode = generateTemporaryPassword()
    await db.query(
      `INSERT INTO platform_settings (id, contact_phone, contact_email, contact_address, superadmin_code_hash)
       VALUES (1, $1, $2, $3, $4)`,
      [input.contactPhone, input.contactEmail, input.contactAddress, await hashPassword(superadminCode)],
    )
    result.superadminCode = superadminCode
  } else if (options.resetSuperadminCode) {
    const superadminCode = generateTemporaryPassword()
    await db.query('UPDATE platform_settings SET superadmin_code_hash = $1 WHERE id = 1', [await hashPassword(superadminCode)])
    result.superadminCode = superadminCode
  }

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

/** The credentials file's content: what this run generated, and nothing when it generated nothing. */
export function credentialsFileContent(result: BootstrapResult): string | undefined {
  const lines: string[] = []
  if (result.superadminCode) lines.push(`SUPERADMIN_CODE=${result.superadminCode}`)
  if (result.superadmin) {
    lines.push(`SUPERADMIN_EMAIL=${result.superadmin.email}`)
    lines.push(`SUPERADMIN_TEMPORARY_PASSWORD=${result.superadmin.temporaryPassword}`)
    lines.push(`# The temporary password expires ${result.superadmin.expiresInHours} hours after this run.`)
  }
  return lines.length > 0 ? lines.join('\n') + '\n' : undefined
}

/** Where the credentials go. Injected so the ordering against the commit is tested. */
export interface CredentialsFile {
  /** Creates the file; must fail if it already exists rather than overwrite it. */
  write(content: string): void
  remove(): void
}

/** What the run prints: what happened, never a secret. */
export interface BootstrapSummary {
  categoriesAdded: number
  settingsCreatedOrCodeReset: boolean
  superadminCreated: boolean
  credentialsWritten: boolean
}

/**
 * The whole run, in one transaction on a dedicated connection.
 *
 * The credentials are written BEFORE the commit: if the file cannot be written (it exists, the disk
 * is full), nothing is created, rather than an account whose only password is lost. If the commit
 * then fails, the file is removed, so it never holds credentials that do not exist.
 */
export async function runBootstrap(
  client: Queryable,
  input: BootstrapInput,
  options: BootstrapOptions,
  file: CredentialsFile,
): Promise<BootstrapSummary> {
  let written = false
  try {
    await client.query('BEGIN')
    const result = await bootstrapPlatform(client, input, options)
    const content = credentialsFileContent(result)
    if (content) {
      file.write(content)
      written = true
    }
    await client.query('COMMIT')
    return {
      categoriesAdded: result.categories,
      settingsCreatedOrCodeReset: Boolean(result.superadminCode),
      superadminCreated: Boolean(result.superadmin),
      credentialsWritten: written,
    }
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined)
    if (written) file.remove()
    throw err
  }
}

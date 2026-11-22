// A suspension of "7 jours" or "30 jours" ends on its own (§9.4, §9.5 point 4), and nothing used to
// end it: `suspended_until` was written and never read, so every timed suspension lasted forever.
//
// The rule is read from the date, not from the status a job may or may not have moved yet (the
// same principle as lib/entitlement.ts): once `suspended_until` has passed, the account or business
// is treated as no longer suspended everywhere access is decided, even if the job that settles the
// stored status (liftExpiredSuspensions) has not run. A NULL `suspended_until` is "jusqu'à
// révision" and only an admin lifts it.

/**
 * The business's KYC status as access should read it: SUSPENDU past its end date reads VALIDE.
 *
 * VALIDE is the right state to return to because a suspension can only be placed on a VALIDE
 * business (routes/adminBusinesses.ts), so lifting it never grants a validation nobody gave.
 */
export function effectiveKycStatusSql(alias: string): string {
  return `(CASE WHEN ${alias}.kyc_status = 'SUSPENDU' AND ${alias}.suspended_until IS NOT NULL AND ${alias}.suspended_until <= now()
                THEN 'VALIDE' ELSE ${alias}.kyc_status::text END)`
}

/** The account's status as access should read it: suspended past its end date reads active. */
export function effectiveUserStatusSql(alias: string): string {
  return `(CASE WHEN ${alias}.status = 'suspended' AND ${alias}.suspended_until IS NOT NULL AND ${alias}.suspended_until <= now()
                THEN 'active' ELSE ${alias}.status::text END)`
}

/** The same rule in TypeScript, for the tests that pin it and any caller holding a row already. */
export function isSuspensionOver(suspendedUntil: Date | null, now: Date = new Date()): boolean {
  return suspendedUntil !== null && suspendedUntil.getTime() <= now.getTime()
}

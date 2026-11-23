import type { Queryable } from '../db.js'

// Ban evasion at review time (spec §9.4, §9.6): a business banned under one account can come back
// under a new account and a new e-mail, but not with a new RCCM or NIU. The admin's file view shows
// every other business that declared the same number, and the queue flags files that share one
// with a banned or suspended business.
//
// Sharing a number is not wrong in itself: §2 says a second outlet opens a second account, under
// the same company and so the same RCCM/NIU. Only a match with a banned or suspended business is an
// alert; the others are shown as information. The decision stays the admin's.

/** Upper case, letters and digits only: how a registry number is compared. */
export function normalizeRegistryNumber(value: string | null | undefined): string {
  return (value ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '')
}

/** The same normalisation in SQL. Must match migration 0017's index expressions exactly. */
export const normalizedSql = (column: string) => `upper(regexp_replace(${column}, '[^A-Za-z0-9]', '', 'g'))`

/** Below this length a "number" is a placeholder or a typo and matches far too much to mean anything. */
const MIN_COMPARABLE_LENGTH = 5

/** Statuses that make a shared number an alert rather than information. */
export const ALERT_STATUSES = ['BANNI', 'SUSPENDU'] as const

export interface RegistryMatch {
  id: string
  publicRef: string
  legalName: string
  kycStatus: string
  /** Which of the numbers is shared. */
  shared: ('RCCM' | 'NIU')[]
  /** A banned or suspended business: the admin should look twice. */
  alert: boolean
}

/** Other businesses (deleted ones excepted) that declared the same RCCM or NIU as this one. */
export async function findRegistryMatches(db: Queryable, businessId: string): Promise<RegistryMatch[]> {
  const result = await db.query<{ id: string; public_ref: string; legal_name: string; kyc_status: string; banned: boolean; same_rccm: boolean; same_niu: boolean }>(
    `WITH self AS (
       SELECT ${normalizedSql('rccm')} AS rccm, ${normalizedSql('niu')} AS niu FROM businesses WHERE id = $1
     )
     SELECT b.id, b.public_ref, b.legal_name, b.kyc_status::text AS kyc_status, b.banned_at IS NOT NULL AS banned,
            (length(self.rccm) >= $2 AND ${normalizedSql('b.rccm')} = self.rccm) AS same_rccm,
            (length(self.niu) >= $2 AND ${normalizedSql('b.niu')} = self.niu) AS same_niu
       FROM businesses b, self
      WHERE b.id <> $1 AND b.deleted_at IS NULL
        AND ((length(self.rccm) >= $2 AND ${normalizedSql('b.rccm')} = self.rccm)
          OR (length(self.niu) >= $2 AND ${normalizedSql('b.niu')} = self.niu))
      ORDER BY (b.banned_at IS NOT NULL OR b.kyc_status IN ('BANNI', 'SUSPENDU')) DESC, b.created_at DESC
      LIMIT 20`,
    [businessId, MIN_COMPARABLE_LENGTH],
  )
  return result.rows.map((row) => ({
    id: row.id,
    publicRef: row.public_ref,
    legalName: row.legal_name,
    kycStatus: row.kyc_status,
    shared: [...(row.same_rccm ? (['RCCM'] as const) : []), ...(row.same_niu ? (['NIU'] as const) : [])],
    alert: row.banned || (ALERT_STATUSES as readonly string[]).includes(row.kyc_status),
  }))
}

/**
 * SQL boolean, for the queue: whether business \`alias\` shares a number with a banned or suspended
 * business. One EXISTS per row, served by migration 0017's indexes.
 */
export function sharesNumberWithBannedSql(alias: string, minLengthParam: string): string {
  return `EXISTS (
    SELECT 1 FROM businesses other
     WHERE other.id <> ${alias}.id AND other.deleted_at IS NULL
       AND (other.banned_at IS NOT NULL OR other.kyc_status IN ('BANNI', 'SUSPENDU'))
       AND ((length(${normalizedSql(`${alias}.rccm`)}) >= ${minLengthParam} AND ${normalizedSql('other.rccm')} = ${normalizedSql(`${alias}.rccm`)})
         OR (length(${normalizedSql(`${alias}.niu`)}) >= ${minLengthParam} AND ${normalizedSql('other.niu')} = ${normalizedSql(`${alias}.niu`)})))`
}

export const REGISTRY_MIN_COMPARABLE_LENGTH = MIN_COMPARABLE_LENGTH

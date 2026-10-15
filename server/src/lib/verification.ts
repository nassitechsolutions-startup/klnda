// Business-facing view of the KYC file (spec §9.3).

export type VerificationStatus = 'ATTENTE' | 'VALIDE' | 'REJETE' | 'SUSPENDU'

/**
 * Whether a status is one the espace pro can show.
 *
 * `BANNI` is absent on purpose: a banned business has no espace pro at all (§9.7), so it can
 * never reach this endpoint. Narrowing the type here means a future `BANNI` row cannot silently
 * fall through to a rendered state.
 */
export function isBusinessFacingStatus(status: string): status is VerificationStatus {
  return status === 'ATTENTE' || status === 'VALIDE' || status === 'REJETE' || status === 'SUSPENDU'
}

/**
 * Which statuses may resubmit (§9.3).
 *
 * Only a rejection. A suspension is lifted by an admin (§9.4), so offering resubmission there
 * would promise a route out that does not exist, and resubmitting an approved or pending file
 * would reopen a settled case for no reason. The frontend enforces the same table; this is the
 * half that actually counts.
 */
export function canResubmit(status: VerificationStatus): boolean {
  return status === 'REJETE'
}

/**
 * Which date the status line shows.
 *
 * A pending file shows when it was sent, because that is what the 48-working-hour promise of
 * §9.3 is counted from. Every resolved status shows when it was reviewed.
 */
export function statusDateFor(
  status: VerificationStatus,
  submittedAt: Date | null,
  reviewedAt: Date | null,
): Date | null {
  return status === 'ATTENTE' ? submittedAt : (reviewedAt ?? submittedAt)
}

/**
 * Whether the motive is shown to the business.
 *
 * Only on the two statuses where an admin had to supply one (§9.4). On an approved file the
 * column may still hold the reason for an earlier rejection, and showing that next to "Validé"
 * would be baffling.
 */
export function showsReason(status: VerificationStatus): boolean {
  return status === 'REJETE' || status === 'SUSPENDU'
}

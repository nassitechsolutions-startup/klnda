import type { IconName } from '@/components/Icon'
import type { ProVerificationStatus } from './proApi'

/**
 * Which actions each verification state offers, taken from the table in klnda-spec.md §9.3.
 *
 * The mockup draws all three buttons on every state because it is a single static screen with a
 * state switcher. The spec narrows them per state, and the spec wins: offering "renvoyer mon
 * dossier" on a suspended account would promise a route out that does not exist, and offering it
 * on an approved one invites a business to reopen a settled file for no reason.
 */
export interface VerificationStateView {
  icon: IconName
  badgeClassName: string
  iconClassName: string
  canResubmit: boolean
  canViewDocuments: boolean
  canContactSupport: boolean
  showsReason: boolean
}

const STATES: Record<ProVerificationStatus, VerificationStateView> = {
  VALIDE: {
    icon: 'shield-check',
    badgeClassName: 'bg-status-success-bg text-status-success-fg',
    iconClassName: 'bg-status-success-bg text-status-success-fg',
    canResubmit: false,
    canViewDocuments: true,
    canContactSupport: false,
    showsReason: false,
  },
  ATTENTE: {
    icon: 'file-search',
    badgeClassName: 'bg-amber-100 text-amber-700',
    iconClassName: 'bg-amber-100 text-amber-700',
    canResubmit: false,
    canViewDocuments: true,
    canContactSupport: false,
    showsReason: false,
  },
  REJETE: {
    icon: 'alert-circle',
    badgeClassName: 'bg-status-danger-bg text-status-danger-fg',
    iconClassName: 'bg-status-danger-bg text-status-danger-fg',
    canResubmit: true,
    canViewDocuments: true,
    canContactSupport: true,
    showsReason: true,
  },
  SUSPENDU: {
    icon: 'shield-alert',
    badgeClassName: 'bg-violet-100 text-violet-700',
    iconClassName: 'bg-violet-100 text-violet-700',
    // A suspension is lifted by an admin, never by the business re-sending its file (§9.4).
    canResubmit: false,
    canViewDocuments: false,
    canContactSupport: true,
    showsReason: true,
  },
}

export function verificationStateView(status: ProVerificationStatus): VerificationStateView {
  return STATES[status]
}

/**
 * Whether the pro area shows the "dossier en cours d'examen" banner on every screen.
 *
 * Only while the file is unresolved. §9.7 makes the consequence concrete: in ATTENTE and REJETE
 * the business is not in search results and takes no bookings, which is worth repeating
 * everywhere rather than only on the page the business may never open.
 */
export function showsKycBanner(status: ProVerificationStatus): boolean {
  return status === 'ATTENTE' || status === 'REJETE'
}

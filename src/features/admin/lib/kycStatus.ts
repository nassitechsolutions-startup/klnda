import type { KycStatus } from './adminBusinessesApi'

// Colors mirror the reference mockup's ST palette (amber/pending, green/approved, red/rejected
// or banned, violet/suspended) — see subscriptionStatus.ts on the pro side for the same pattern.
const STATUS_CLASSES: Record<KycStatus, string> = {
  ATTENTE: 'bg-amber-100 text-amber-700',
  VALIDE: 'bg-status-success-bg text-status-success-fg',
  REJETE: 'bg-status-danger-bg text-status-danger-fg',
  SUSPENDU: 'bg-violet-100 text-violet-700',
  BANNI: 'bg-status-danger-bg text-status-danger-fg',
}

export function kycStatusClassName(status: KycStatus): string {
  return STATUS_CLASSES[status]
}

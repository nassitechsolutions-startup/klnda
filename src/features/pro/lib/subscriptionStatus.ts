import type { SubscriptionStatus } from './proApi'

// Colors mirror the reference mockup's per-state palette (rose/trial, green/active,
// amber/overdue, red/cut, grey/cancelled or ended).
const STATUS_CLASSES: Record<SubscriptionStatus, string> = {
  ESSAI: 'bg-status-info-bg text-status-info-fg',
  ACTIF: 'bg-status-success-bg text-status-success-fg',
  IMPAYE: 'bg-amber-100 text-amber-700',
  COUPE: 'bg-status-danger-bg text-status-danger-fg',
  RESILIE: 'bg-grey-100 text-grey-700',
  EXPIRE: 'bg-grey-100 text-grey-700',
}

export function subscriptionStatusClassName(status: SubscriptionStatus): string {
  return STATUS_CLASSES[status]
}

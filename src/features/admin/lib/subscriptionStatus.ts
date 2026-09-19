import type { SubStatus } from './adminSubscriptionsApi'

// Colors mirror the reference mockup's ST palette for subscriptions specifically (green/active,
// blue/trial, red/overdue, grey/cut or cancelled) — distinct from the pro side's own palette
// (src/features/pro/lib/subscriptionStatus.ts), which the mockup colors this same enum
// differently for that other audience.
const STATUS_CLASSES: Record<SubStatus, string> = {
  ESSAI: 'bg-status-info-bg text-status-info-fg',
  ACTIF: 'bg-status-success-bg text-status-success-fg',
  IMPAYE: 'bg-status-danger-bg text-status-danger-fg',
  COUPE: 'bg-grey-100 text-grey-700',
  RESILIE: 'bg-grey-100 text-grey-700',
  EXPIRE: 'bg-grey-100 text-grey-700',
}

export function adminSubscriptionStatusClassName(status: SubStatus): string {
  return STATUS_CLASSES[status]
}

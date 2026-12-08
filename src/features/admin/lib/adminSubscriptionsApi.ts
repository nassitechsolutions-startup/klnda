import { apiFetch } from '@/lib/api'

export type SubStatus = 'ESSAI' | 'ACTIF' | 'IMPAYE' | 'COUPE' | 'RESILIE' | 'EXPIRE'
export type SubPlan = 'trial' | 'monthly' | 'yearly'
export type PaymentStatus = 'PENDING' | 'PAYE' | 'ECHEC'

export interface AdminSubscriptionListItem {
  id: string
  businessId: string
  businessName: string
  /** The business's logo (public URL), null until it uploads one. */
  businessLogoUrl?: string | null
  city: string
  plan: SubPlan
  status: SubStatus
  amountXaf: number
  nextDueOn: string | null
  lateDays: number | null
}

export interface AdminSubscriptionListResponse {
  subscriptions: AdminSubscriptionListItem[]
  counts: Partial<Record<SubStatus | 'all', number>>
  kpis: {
    recurringMonthlyXaf: number
    activeCount: number
    impayeCount: number
    trialCount: number
    trialEndingThisWeekCount: number
  }
}

export interface AdminSubscriptionPayment {
  date: string
  ref: string | null
  amountXaf: number
  periodLabel: string
  status: PaymentStatus
}

export interface AdminSubscriptionDetail extends AdminSubscriptionListItem {
  payments: AdminSubscriptionPayment[]
}

export function getSubscriptions(status?: SubStatus | 'all') {
  const query = status && status !== 'all' ? `?status=${status}` : ''
  return apiFetch<AdminSubscriptionListResponse>(`/api/admin/subscriptions${query}`)
}

export function getSubscriptionDetail(id: string) {
  return apiFetch<AdminSubscriptionDetail>(`/api/admin/subscriptions/${id}`)
}

export function relaunchSubscription(id: string) {
  return apiFetch<{ id: string }>(`/api/admin/subscriptions/${id}/relance`, { method: 'POST' })
}

export function cutSubscriptionAccess(id: string, reason: string) {
  return apiFetch<{ id: string; status: SubStatus }>(`/api/admin/subscriptions/${id}/cut-access`, {
    method: 'POST',
    body: JSON.stringify({ reason }),
  })
}

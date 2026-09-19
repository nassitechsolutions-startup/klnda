import { apiFetch } from '@/lib/api'

export type AdminPeriod = 'day' | 'week' | 'month'

export interface AdminOverview {
  period: AdminPeriod
  kpis: {
    activeBusinesses: number
    pendingKyc: number
    appointmentsInPeriod: number
    mobileMoneyCollectedXaf: number
    impayeCount: number
  }
  chart: { buckets: { label: string; appointments: number; signups: number }[] }
  actionsRequired: {
    kycPending: { count: number; oldestDays: number | null }
    impaye: { count: number; oldestDays: number | null }
  }
}

export function getOverview(period: AdminPeriod) {
  return apiFetch<AdminOverview>(`/api/admin/overview?period=${period}`)
}

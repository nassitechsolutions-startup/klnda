import { apiFetch } from '@/lib/api'

export type AccountType = 'business' | 'client'
export type AccountStatus = 'ATTENTE' | 'VALIDE' | 'REJETE' | 'SUSPENDU' | 'BANNI'

export interface AdminAccount {
  id: string
  accountType: AccountType
  name: string
  contact: string
  status: AccountStatus
}

export interface ModerationLogEntry {
  actorName: string
  action: string
  targetType: string
  targetLabel: string
  reason: string | null
  createdAt: string
}

export function searchAccounts(q: string) {
  return apiFetch<{ accounts: AdminAccount[] }>(`/api/admin/accounts?q=${encodeURIComponent(q)}`)
}

export function getModerationLog() {
  return apiFetch<{ entries: ModerationLogEntry[] }>('/api/admin/accounts/moderation-log')
}

export type SuspendDuration = '7' | '30' | 'inf'

export function suspendClient(id: string, reason: string, duration: SuspendDuration) {
  return apiFetch<{ id: string; status: AccountStatus }>(`/api/admin/accounts/clients/${id}/suspend`, {
    method: 'POST',
    body: JSON.stringify({ reason, duration }),
  })
}

/** §9.5 point 4: an admin lifts a suspension; the account can book again with nothing to do. */
export function reactivateClient(id: string) {
  return apiFetch<{ id: string; status: AccountStatus }>(`/api/admin/accounts/clients/${id}/reactivate`, { method: 'POST' })
}

export function reactivateBusiness(id: string) {
  return apiFetch<{ id: string; kycStatus: AccountStatus }>(`/api/admin/businesses/${id}/reactivate`, { method: 'POST' })
}

export function banClient(id: string) {
  return apiFetch<{ id: string; status: AccountStatus }>(`/api/admin/accounts/clients/${id}/ban`, { method: 'POST' })
}

export function banBusiness(id: string) {
  return apiFetch<{ id: string; kycStatus: AccountStatus }>(`/api/admin/businesses/${id}/ban`, { method: 'POST' })
}

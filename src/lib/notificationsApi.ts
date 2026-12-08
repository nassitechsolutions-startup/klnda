import { apiFetch } from './api'

export interface InAppNotification {
  id: string
  kind: string
  payload: Record<string, string | number>
  createdAt: string
  readAt: string | null
}

export function getNotifications() {
  return apiFetch<{ items: InAppNotification[]; unread: number }>('/api/me/notifications')
}

/** Some ids, or none to mark everything read. */
export function markNotificationsRead(ids?: string[]) {
  return apiFetch<{ marked: number }>('/api/me/notifications/read', { method: 'POST', body: JSON.stringify(ids ? { ids } : {}) })
}

/** Where a notification leads: the page where the person acts on it. */
export function notificationLink(kind: string): string {
  if (kind === 'admin_kyc_submitted') return '/admin/entreprises'
  if (kind.startsWith('appt_') && (kind.endsWith('_client') || kind === 'appt_requested_client')) return '/mes-rendez-vous'
  if (kind.startsWith('appt_')) return '/pro/demandes'
  if (kind.startsWith('sub_')) return '/pro/abonnement'
  if (kind === 'gcal_sync_error') return '/pro/profil'
  if (kind.startsWith('kyc_') || kind.startsWith('biz_')) return '/pro/vue-ensemble'
  return '/'
}

import { apiFetch } from '@/lib/api'
import type { SocialLinks } from '@/lib/settingsApi'

export type TrialUnit = 'days' | 'weeks' | 'months'
export type PlatformStatus = 'normal' | 'maintenance'

/**
 * The editable half of the `platform_settings` singleton (klnda-spec.md §5.7, §13.3).
 *
 * `superadmin_code_hash` and the audit columns are absent on purpose: the code is never readable,
 * only supplied when creating an admin (§6.5), and the audit trail belongs to the moderation log.
 */
export interface AdminSettings {
  priceMonthlyXaf: number
  priceYearlyXaf: number
  /**
   * Displayed as a badge, never recalculated from the two prices (§10.4). The back-office shows
   * the real gap beside it and lets the two diverge rather than forcing them to agree.
   */
  yearlyDiscountPct: number
  trialLength: number
  trialUnit: TrialUnit
  contactPhone: string
  contactEmail: string
  contactAddress: string
  platformStatus: PlatformStatus
  maintenanceMessage: string | null
  maintenanceEta: string | null
  /** The footer's links (server lib/socialLinks.ts checks each one). */
  socials: SocialLinks
}

export function getSettings() {
  return apiFetch<AdminSettings>('/api/admin/settings')
}

export function updateSettings(body: AdminSettings) {
  return apiFetch<AdminSettings>('/api/admin/settings', { method: 'PUT', body: JSON.stringify(body) })
}

// --- Admin team (spec §6.5, §16 /api/admin/admins) ---------------------------------------------

export type AdminRole = 'superadmin' | 'admin'

export interface AdminAccount {
  id: string
  fullName: string
  email: string
  role: AdminRole
  /** Null until the account's first sign-in — the list shows "jamais connecté" (§6.5). */
  lastLoginAt: string | null
  /** Invited but has not chosen a password yet: the invitation can be sent again (§6.5). */
  invitePending: boolean
}

export function getAdmins() {
  return apiFetch<{ admins: AdminAccount[] }>('/api/admin/admins')
}

/**
 * Creates an admin. The superadmin code is a platform secret (§6.5): it is never returned by the
 * API and only ever travels in this request body. The server replies with the new account only;
 * the temporary password goes out by e-mail and is never exposed here.
 */
export function createAdmin(body: { fullName: string; email: string; superadminCode: string }) {
  return apiFetch<{ admin: AdminAccount }>('/api/admin/admins', { method: 'POST', body: JSON.stringify(body) })
}

/**
 * Sends an invited admin a fresh temporary password by e-mail, valid 72 hours, and retires the
 * previous one. Needs the superadmin code, like the creation; the password is never returned.
 */
export function reinviteAdmin(id: string, body: { superadminCode: string }) {
  return apiFetch<{ admin: AdminAccount }>(`/api/admin/admins/${id}/reinvite`, { method: 'POST', body: JSON.stringify(body) })
}

/** Revokes access immediately, sessions included (§6.5). A superadmin cannot be removed. */
export function removeAdmin(id: string) {
  return apiFetch<void>(`/api/admin/admins/${id}`, { method: 'DELETE' })
}

// --- Contact messages (spec §13.3, §5.7, §16 /api/admin/contact-messages) ------------------------

export type ContactMessageStatus = 'new' | 'read' | 'done'

export interface ContactMessage {
  id: string
  name: string
  email: string
  body: string
  status: ContactMessageStatus
  /** Pre-formatted for display, e.g. "14 juil. 2026". */
  receivedAt: string
}

export function getContactMessages(status: ContactMessageStatus | 'all' = 'all') {
  const query = status === 'all' ? '' : `?status=${status}`
  return apiFetch<{ messages: ContactMessage[]; unreadCount: number }>(`/api/admin/contact-messages${query}`)
}

/** Every status change is journalled server-side (§13.3). */
export function updateContactMessage(id: string, status: Extract<ContactMessageStatus, 'read' | 'done'>) {
  return apiFetch<ContactMessage>(`/api/admin/contact-messages/${id}`, {
    method: 'PATCH',
    body: JSON.stringify({ status }),
  })
}

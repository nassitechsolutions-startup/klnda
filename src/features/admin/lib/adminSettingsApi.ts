import { apiFetch } from '@/lib/api'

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
}

export function getSettings() {
  return apiFetch<AdminSettings>('/api/admin/settings')
}

export function updateSettings(body: AdminSettings) {
  return apiFetch<AdminSettings>('/api/admin/settings', { method: 'PUT', body: JSON.stringify(body) })
}

// GET /api/settings/public (klnda-spec.md §10.4/§13.3) — the single row an admin edits in the
// back-office and that the public side must read rather than hardcode: subscription prices, trial
// length, the platform's own contact details, and whether the site is in maintenance.
//
// §10.4 is explicit that the landing page, the businesses page and the espace pro all read this
// one row, which is exactly why none of them may carry its own copy of a price.
import { apiFetch } from './api'

export type TrialUnit = 'days' | 'weeks' | 'months'
export type PlatformStatus = 'normal' | 'maintenance'

export interface PublicSettings {
  pricing: { monthlyXaf: number; yearlyXaf: number; yearlyDiscountPct: number }
  trial: { length: number; unit: TrialUnit }
  contact: { phone: string; email: string; address: string }
  platformStatus: PlatformStatus
  // Withheld by the server unless maintenance is actually on, so a drafted outage notice is not
  // readable in advance.
  maintenanceMessage: string | null
  maintenanceEta: string | null
}

export function fetchPublicSettings(): Promise<PublicSettings> {
  return apiFetch<PublicSettings>('/api/settings/public')
}

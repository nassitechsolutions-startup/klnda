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
import { apiFetch } from '@/lib/api'

// Public mirror of the `platform_settings` singleton (klnda-spec.md §5.7): only the fields a
// visitor is allowed to see. The superadmin code hash and the audit columns stay server-side.
export interface PublicSettings {
  pricing: {
    monthlyXaf: number
    yearlyXaf: number
    yearlyDiscountPct: number
  }
  trial: {
    // All three values of the trial_unit enum (spec §5.1). The admin Général tab offers the three,
    // so narrowing this to two would make a legitimately saved setting unrepresentable here.
    length: number
    unit: 'days' | 'weeks' | 'months'
  }
  contact: {
    phone: string
    email: string
    address: string
  }
  platformStatus: 'normal' | 'maintenance'
  /** Admin-authored copy shown on the maintenance page (§13.3/§13.4). Null outside maintenance. */
  maintenanceMessage: string | null
  /** Free text, e.g. "aujourd'hui 22:00" — deliberately not a timestamp (§5.7). */
  maintenanceEta: string | null
}

export function getPublicSettings() {
  return apiFetch<PublicSettings>('/api/settings/public')
}

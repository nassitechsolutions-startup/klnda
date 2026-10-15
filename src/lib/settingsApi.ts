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

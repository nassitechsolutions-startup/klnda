// GET /api/settings/public — the public mirror of the `platform_settings` singleton
// (klnda-spec.md §5.7/§10.4/§13.3): the single row an admin edits in the back-office, holding only
// the fields a visitor is allowed to see. The superadmin code hash and the audit columns stay
// server-side.
//
// §10.4 is explicit that the landing page, the businesses page and the espace pro all read this
// one row, which is exactly why none of them may carry its own copy of a price.
import { apiFetch } from './api'

/** All three values of the trial_unit enum (§5.1). The admin Général tab offers the three, so
 *  narrowing this to two would make a legitimately saved setting unrepresentable here. */
export type TrialUnit = 'days' | 'weeks' | 'months'
export type PlatformStatus = 'normal' | 'maintenance'

/** The networks the footer can link to, in the order it shows them (server lib/socialLinks.ts). */
export const SOCIAL_NETWORKS = ['facebook', 'instagram', 'tiktok', 'linkedin', 'youtube', 'x', 'whatsapp'] as const
export type SocialNetwork = (typeof SOCIAL_NETWORKS)[number]
export type SocialLinks = Record<SocialNetwork, string | null>

/** The form's courtesy check: the API also requires the network's own domain. */
export function hasHttpsScheme(value: string): boolean {
  return value.trim().toLowerCase().startsWith('https://')
}

export interface PublicSettings {
  pricing: { monthlyXaf: number; yearlyXaf: number; yearlyDiscountPct: number }
  trial: { length: number; unit: TrialUnit }
  contact: { phone: string; email: string; address: string }
  platformStatus: PlatformStatus
  /** Admin-authored copy shown on the maintenance page (§13.3/§13.4). Withheld by the server
   *  unless maintenance is actually on, so a drafted outage notice is not readable in advance. */
  maintenanceMessage: string | null
  /** Free text, e.g. "aujourd'hui 22:00" — deliberately not a timestamp (§5.7). */
  maintenanceEta: string | null
  /**
   * "test" while payments go through SasPay's sandbox and no real money moves (server
   * lib/paymentsMode.ts). Absent from an older API: treated as live.
   */
  paymentsMode?: 'live' | 'test'
  /** Set in the back-office; a network set to null is not shown. Absent from an older API. */
  socials?: SocialLinks
}

export function getPublicSettings(): Promise<PublicSettings> {
  return apiFetch<PublicSettings>('/api/settings/public')
}

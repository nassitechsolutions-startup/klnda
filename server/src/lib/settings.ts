// Shapes the `platform_settings` singleton (spec §5.7) into the two views the API exposes, and
// diffs a write for the audit trail. Pure functions, no database access, so the mapping and the
// redaction rules are testable on their own.

import { SOCIAL_NETWORKS, socialColumn, type SocialLinks } from './socialLinks.js'

export type TrialUnit = 'days' | 'weeks' | 'months'
export type PlatformStatus = 'normal' | 'maintenance'

/** The subset of columns both views read. Deliberately excludes superadmin_code_hash. */
export interface SettingsRow {
  price_monthly_xaf: number
  price_yearly_xaf: number
  yearly_discount_pct: number
  trial_length: number
  trial_unit: TrialUnit
  contact_phone: string
  contact_email: string
  contact_address: string
  platform_status: PlatformStatus
  maintenance_message: string | null
  maintenance_eta: string | null
  social_facebook: string | null
  social_instagram: string | null
  social_tiktok: string | null
  social_linkedin: string | null
  social_youtube: string | null
  social_x: string | null
  social_whatsapp: string | null
}

/** The social links of a row, by network: null where none is set. */
export function socialLinksFrom(row: SettingsRow): SocialLinks {
  return Object.fromEntries(SOCIAL_NETWORKS.map((network) => [network, row[socialColumn(network) as keyof SettingsRow] ?? null])) as SocialLinks
}

export interface PublicSettings {
  pricing: { monthlyXaf: number; yearlyXaf: number; yearlyDiscountPct: number }
  trial: { length: number; unit: TrialUnit }
  contact: { phone: string; email: string; address: string }
  platformStatus: PlatformStatus
  maintenanceMessage: string | null
  maintenanceEta: string | null
  /** Shown in the footer; a network set to null is not shown. */
  socials: SocialLinks
}

/**
 * The world-readable view.
 *
 * The maintenance copy is withheld unless maintenance is actually on. An admin drafts that
 * message in the Général tab while the site is still up, and a draft explanation of an outage
 * — or its planned time — is not something a visitor should be able to read in advance.
 */
export function publicSettingsFrom(row: SettingsRow): PublicSettings {
  const maintenance = row.platform_status === 'maintenance'
  return {
    pricing: {
      monthlyXaf: row.price_monthly_xaf,
      yearlyXaf: row.price_yearly_xaf,
      yearlyDiscountPct: row.yearly_discount_pct,
    },
    trial: { length: row.trial_length, unit: row.trial_unit },
    contact: { phone: row.contact_phone, email: row.contact_email, address: row.contact_address },
    platformStatus: row.platform_status,
    maintenanceMessage: maintenance ? row.maintenance_message : null,
    maintenanceEta: maintenance ? row.maintenance_eta : null,
    socials: socialLinksFrom(row),
  }
}

export interface AdminSettings {
  priceMonthlyXaf: number
  priceYearlyXaf: number
  yearlyDiscountPct: number
  trialLength: number
  trialUnit: TrialUnit
  contactPhone: string
  contactEmail: string
  contactAddress: string
  platformStatus: PlatformStatus
  maintenanceMessage: string | null
  maintenanceEta: string | null
  socials: SocialLinks
}

/** The editing view. Carries the maintenance draft, which the public view withholds. */
export function adminSettingsFrom(row: SettingsRow): AdminSettings {
  return {
    priceMonthlyXaf: row.price_monthly_xaf,
    priceYearlyXaf: row.price_yearly_xaf,
    yearlyDiscountPct: row.yearly_discount_pct,
    trialLength: row.trial_length,
    trialUnit: row.trial_unit,
    contactPhone: row.contact_phone,
    contactEmail: row.contact_email,
    contactAddress: row.contact_address,
    platformStatus: row.platform_status,
    maintenanceMessage: row.maintenance_message,
    maintenanceEta: row.maintenance_eta,
    socials: socialLinksFrom(row),
  }
}

export type SettingsDiff = Record<string, { from: unknown; to: unknown }>

/**
 * Field-level diff for `platform_settings_history` (§5.7).
 *
 * Only changed fields appear, so the trail answers "what did this admin change" rather than
 * restating the whole row on every save.
 */
export function settingsDiff(before: SettingsRow, after: SettingsRow): SettingsDiff {
  const diff: SettingsDiff = {}
  for (const key of Object.keys(before) as (keyof SettingsRow)[]) {
    if (before[key] !== after[key]) diff[key] = { from: before[key], to: after[key] }
  }
  return diff
}

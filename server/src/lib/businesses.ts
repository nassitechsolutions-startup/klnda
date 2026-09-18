import type { Queryable } from '../db.js'

// A business only shows a public profile / takes bookings once KYC-validated and not banned
// (klnda-spec.md §9.7's status truth table) — ATTENTE, REJETE and BANNI all read as "doesn't
// exist" to the public API, matching "sa fiche n'est ni visible ni réservable" (§9.0) and
// bannissement's literal requirement of a 404 (§9.6).
const VISIBLE_KYC_STATUSES = ['VALIDE', 'SUSPENDU']

export interface BusinessRow {
  id: string
  slug: string
  legal_name: string
  about: string | null
  address: string
  area: string
  city: string
  phone_e164: string
  email: string
  logo_url: string | null
  banner_url: string | null
  amenities: string[]
  timezone: string
  buffer_minutes: number
  lunch_start: string
  lunch_end: string
  kyc_status: string
  category_slug: string
  category_name_fr: string
  category_name_en: string
  category_icon: string
  subscription_status: string | null
}

export async function loadVisibleBusiness(db: Queryable, slug: string): Promise<BusinessRow | undefined> {
  const result = await db.query<BusinessRow>(
    `SELECT b.id, b.slug, b.legal_name, b.about, b.address, b.area, b.city, b.phone_e164, b.email,
            b.logo_url, b.banner_url, b.amenities, b.timezone, b.buffer_minutes,
            b.lunch_start, b.lunch_end, b.kyc_status,
            c.slug AS category_slug, c.name_fr AS category_name_fr, c.name_en AS category_name_en, c.icon AS category_icon,
            s.status AS subscription_status
     FROM businesses b
     JOIN business_categories c ON c.id = b.category_id
     LEFT JOIN subscriptions s ON s.business_id = b.id
     WHERE b.slug = $1 AND b.deleted_at IS NULL AND b.banned_at IS NULL`,
    [slug],
  )
  const row = result.rows[0]
  if (!row || !VISIBLE_KYC_STATUSES.includes(row.kyc_status)) return undefined
  return row
}

// §9.7's truth table: VALIDE with a non-COUPE subscription takes bookings; SUSPENDU and
// VALIDE+COUPE keep the page online but stop taking new requests (§17 subtlety #12).
export function isBookable(row: BusinessRow): boolean {
  return row.kyc_status === 'VALIDE' && row.subscription_status !== 'COUPE'
}

export interface ActiveServiceRow {
  id: string
  name: string
  duration_minutes: number
  price_xaf: number
}

export async function loadActiveService(db: Queryable, businessId: string, serviceId: string): Promise<ActiveServiceRow | undefined> {
  const result = await db.query<ActiveServiceRow>(
    `SELECT id, name, duration_minutes, price_xaf FROM services
     WHERE id = $1 AND business_id = $2 AND is_active = true AND archived_at IS NULL`,
    [serviceId, businessId],
  )
  return result.rows[0]
}

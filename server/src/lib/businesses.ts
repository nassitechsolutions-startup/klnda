import type { Queryable } from '../db.js'
import { buildDaySlots, fitsAt, startedUpTo, timeToMinutes, type BookedInterval } from './availability.js'
import { hasPaidEntitlement, type EntitlementFacts } from './entitlement.js'
import { isUuid } from './ids.js'
import type { SubscriptionStatus } from './payments.js'
import { effectiveKycStatusSql } from './suspension.js'
import { addDays, localPartsToUtc, pgDateToKey, utcToLocalParts, weekdayMondayFirst } from './timezone.js'
import { shownCategorySql } from './categories.js'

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
  // The dates that bound the entitlement. Selected alongside the status because access is decided
  // from them, not from the status having been advanced by a job — see lib/entitlement.ts.
  trial_ends_at: Date | null
  current_period_end: Date | null
  past_due_since: Date | null
  access_ends_at: Date | null
}

const BUSINESS_SELECT = `
  SELECT b.id, b.slug, b.legal_name, b.about, b.address, b.area, b.city, b.phone_e164, b.email,
         b.logo_url, b.banner_url, b.amenities, b.timezone, b.buffer_minutes,
         b.lunch_start, b.lunch_end,
         -- Effective, not stored: a timed suspension past its end no longer suspends anything,
         -- whether or not the job that settles the column has run (lib/suspension.ts).
         ${effectiveKycStatusSql('b')} AS kyc_status,
         c.slug AS category_slug, ${shownCategorySql('b', 'c', 'name_fr')} AS category_name_fr, ${shownCategorySql('b', 'c', 'name_en')} AS category_name_en, c.icon AS category_icon,
         s.status AS subscription_status,
         s.trial_ends_at, s.current_period_end, s.past_due_since, s.access_ends_at
  FROM businesses b
  JOIN business_categories c ON c.id = b.category_id
  LEFT JOIN subscriptions s ON s.business_id = b.id
`

export async function loadVisibleBusiness(db: Queryable, slug: string): Promise<BusinessRow | undefined> {
  const result = await db.query<BusinessRow>(
    `${BUSINESS_SELECT} WHERE b.slug = $1 AND b.deleted_at IS NULL AND b.banned_at IS NULL`,
    [slug],
  )
  const row = result.rows[0]
  if (!row || !VISIBLE_KYC_STATUSES.includes(row.kyc_status)) return undefined
  return row
}

function entitlementOf(row: BusinessRow): EntitlementFacts {
  return {
    status: (row.subscription_status as SubscriptionStatus | null) ?? null,
    trialEndsAt: row.trial_ends_at,
    currentPeriodEnd: row.current_period_end,
    pastDueSince: row.past_due_since,
    accessEndsAt: row.access_ends_at,
  }
}

/**
 * §9.7's truth table: VALIDE with a live subscription takes bookings; SUSPENDU and VALIDE+COUPE
 * keep the page online but stop taking new requests (§17 subtlety #12).
 *
 * "A live subscription" used to read `status !== 'COUPE'`, which granted bookings to every status
 * no job had moved yet — an expired trial, a cancelled subscription past its paid period, and a
 * renewal that simply lapsed all took bookings indefinitely. It is now the entitlement itself, so
 * the answer stays correct even if no scheduled job has run.
 */
export function isBookable(row: BusinessRow, now: Date = new Date()): boolean {
  return row.kyc_status === 'VALIDE' && hasPaidEntitlement(entitlementOf(row), now)
}

/**
 * Same truth table, from the espace pro side: SUSPENDU and a subscription past its access are
 * read-only there too ("lecture seule") — ATTENTE and REJETE still allow managing what few
 * appointments could exist (in practice none, since neither state was ever bookable).
 *
 * ATTENTE deserves a word: a business whose KYC is still pending has no subscription at all
 * (§10.2 starts the trial at validation), so asking for an entitlement would make the onboarding
 * read-only and lock it out of the very screens it has to fill in. Write access is therefore
 * withheld only once there was something to lose.
 */
export function isWritable(row: BusinessRow, now: Date = new Date()): boolean {
  if (row.kyc_status === 'SUSPENDU') return false
  if (row.kyc_status !== 'VALIDE') return true
  return hasPaidEntitlement(entitlementOf(row), now)
}

// One account owns exactly one business in V1 (§17 subtlety #31) — every /api/pro/* route needs
// this same lookup: the caller's own business, or undefined if they don't have one / it's banned
// (klnda-spec.md §9.7: a banned business has no espace pro access at all).
export async function loadOwnedBusiness(db: Queryable, ownerUserId: string): Promise<BusinessRow | undefined> {
  const result = await db.query<BusinessRow>(
    // Ordered, so the answer never depends on the order Postgres happens to return rows in. The
    // database allows one non-deleted business per owner (migration 0016); this keeps the lookup
    // deterministic even for data written before that rule existed.
    `${BUSINESS_SELECT} WHERE b.owner_user_id = $1 AND b.deleted_at IS NULL AND b.banned_at IS NULL ORDER BY b.created_at, b.id LIMIT 1`,
    [ownerUserId],
  )
  return result.rows[0]
}

/**
 * Whether the account already has a business, BANNED ONES INCLUDED (§17 #31: one account, one
 * business). loadOwnedBusiness hides banned businesses, which is right for the espace pro and wrong
 * here: used as the onboarding guard, it let the owner of a banned business register a new one.
 */
export async function ownerHasBusiness(db: Queryable, ownerUserId: string): Promise<boolean> {
  const result = await db.query('SELECT 1 FROM businesses WHERE owner_user_id = $1 AND deleted_at IS NULL LIMIT 1', [ownerUserId])
  return result.rows.length > 0
}

export interface ActiveServiceRow {
  id: string
  name: string
  duration_minutes: number
  price_xaf: number
}

export async function loadActiveService(db: Queryable, businessId: string, serviceId: string): Promise<ActiveServiceRow | undefined> {
  // The id comes from a request body or query string: one that is not a uuid names no service.
  if (!isUuid(serviceId)) return undefined
  const result = await db.query<ActiveServiceRow>(
    `SELECT id, name, duration_minutes, price_xaf FROM services
     WHERE id = $1 AND business_id = $2 AND is_active = true AND archived_at IS NULL`,
    [serviceId, businessId],
  )
  return result.rows[0]
}

// Re-validates one exact slot against live data — a much narrower query than the public grid
// endpoint, which needs a whole date range; this only ever needs one day. Used both when a
// client creates a request (spec §7.2: "Le serveur doit revalider la disponibilité au moment de
// l'insertion") and when a business proposes an alternative slot (§7.5, same requirement) — the
// latter excludes the appointment's own current row, since moving it shouldn't conflict with
// itself.
export async function isSlotStillAvailable(
  db: Queryable,
  business: BusinessRow,
  durationMinutes: number,
  dateKey: string,
  startMinutes: number,
  offsetMinutes: number,
  excludeAppointmentId?: string,
  now: Date = new Date(),
): Promise<boolean> {
  // A departure that has already started is never bookable, whatever the grid shows (§12.2).
  if (localPartsToUtc(dateKey, startMinutes, offsetMinutes).getTime() <= now.getTime()) return false

  const weekday = weekdayMondayFirst(dateKey)
  const hoursResult = await db.query<{ is_closed: boolean; opens_at: string | null; closes_at: string | null }>(
    'SELECT is_closed, opens_at, closes_at FROM business_hours WHERE business_id = $1 AND weekday = $2',
    [business.id, weekday],
  )
  const hours = hoursResult.rows[0]
  if (!hours || hours.is_closed || !hours.opens_at || !hours.closes_at) return false

  const closureResult = await db.query(
    'SELECT 1 FROM business_closures WHERE business_id = $1 AND starts_on <= $2 AND ends_on >= $2 LIMIT 1',
    [business.id, dateKey],
  )
  if (closureResult.rows.length > 0) return false

  const dayStart = localPartsToUtc(dateKey, 0, offsetMinutes)
  const dayEnd = localPartsToUtc(dateKey, 24 * 60, offsetMinutes)
  const [appointmentsResult, busyBlocksResult] = await Promise.all([
    db.query<{ starts_at: Date; ends_at: Date }>(
      `SELECT starts_at, ends_at FROM appointments
       WHERE business_id = $1 AND status IN ('EN_ATTENTE','CONFIRME','MODIFIE') AND starts_at < $3 AND ends_at > $2
             AND ($4::uuid IS NULL OR id != $4)`,
      [business.id, dayStart, dayEnd, excludeAppointmentId ?? null],
    ),
    db.query<{ starts_at: Date; ends_at: Date }>(
      `SELECT cbb.starts_at, cbb.ends_at FROM calendar_busy_blocks cbb
       JOIN calendar_integrations ci ON ci.id = cbb.integration_id
       WHERE cbb.business_id = $1 AND ci.status = 'on' AND cbb.starts_at < $3 AND cbb.ends_at > $2`,
      [business.id, dayStart, dayEnd],
    ),
  ])
  const booked: BookedInterval[] = [...appointmentsResult.rows, ...busyBlocksResult.rows].map((row) => ({
    startMinutes: Math.round((row.starts_at.getTime() - dayStart.getTime()) / 60_000),
    durationMinutes: Math.round((row.ends_at.getTime() - row.starts_at.getTime()) / 60_000),
  }))

  return fitsAt(
    startMinutes,
    durationMinutes,
    timeToMinutes(hours.opens_at),
    timeToMinutes(hours.closes_at),
    timeToMinutes(business.lunch_start),
    timeToMinutes(business.lunch_end),
    business.buffer_minutes,
    booked,
  )
}

export interface AvailabilityDay {
  date: string
  weekday: number
  isClosed: boolean
  closureReason: string | null
  freeCount: number
  slots: { time: string; available: boolean }[]
}

// The day-by-day grid behind both GET /api/businesses/:slug/availability (client-facing, one
// service) and the pro-side "propose an alternative slot" flow (one appointment's own snapshotted
// duration) — same computation either way, just a different reason for asking.
export async function computeAvailabilityDays(
  db: Queryable,
  business: BusinessRow,
  durationMinutes: number,
  from: string,
  days: number,
  offsetMinutes: number,
  now: Date = new Date(),
): Promise<AvailabilityDay[]> {
  const bufferMinutes = business.buffer_minutes
  const localNow = utcToLocalParts(now, offsetMinutes)
  const lunchStartMinutes = timeToMinutes(business.lunch_start)
  const lunchEndMinutes = timeToMinutes(business.lunch_end)

  const windowStart = localPartsToUtc(from, 0, offsetMinutes)
  const windowEnd = localPartsToUtc(addDays(from, days), 0, offsetMinutes)

  const [hoursResult, closuresResult, appointmentsResult, busyBlocksResult] = await Promise.all([
    db.query<{ weekday: number; is_closed: boolean; opens_at: string | null; closes_at: string | null }>(
      'SELECT weekday, is_closed, opens_at, closes_at FROM business_hours WHERE business_id = $1',
      [business.id],
    ),
    db.query<{ starts_on: Date; ends_on: Date; reason: string | null }>(
      'SELECT starts_on, ends_on, reason FROM business_closures WHERE business_id = $1 AND starts_on <= $3 AND ends_on >= $2',
      [business.id, from, addDays(from, days - 1)],
    ),
    db.query<{ starts_at: Date; ends_at: Date }>(
      `SELECT starts_at, ends_at FROM appointments
       WHERE business_id = $1 AND status IN ('EN_ATTENTE','CONFIRME','MODIFIE') AND starts_at < $3 AND ends_at > $2`,
      [business.id, windowStart, windowEnd],
    ),
    db.query<{ starts_at: Date; ends_at: Date }>(
      `SELECT cbb.starts_at, cbb.ends_at FROM calendar_busy_blocks cbb
       JOIN calendar_integrations ci ON ci.id = cbb.integration_id
       WHERE cbb.business_id = $1 AND ci.status = 'on' AND cbb.starts_at < $3 AND cbb.ends_at > $2`,
      [business.id, windowStart, windowEnd],
    ),
  ])

  const hoursByWeekday = new Map(hoursResult.rows.map((h) => [h.weekday, h]))
  const closures = closuresResult.rows.map((c) => ({ startsOn: pgDateToKey(c.starts_on), endsOn: pgDateToKey(c.ends_on), reason: c.reason }))

  const bookedByDate = new Map<string, BookedInterval[]>()
  for (const row of [...appointmentsResult.rows, ...busyBlocksResult.rows]) {
    const { dateKey, minutesOfDay } = utcToLocalParts(row.starts_at, offsetMinutes)
    const rowDurationMinutes = Math.round((row.ends_at.getTime() - row.starts_at.getTime()) / 60_000)
    const list = bookedByDate.get(dateKey) ?? []
    list.push({ startMinutes: minutesOfDay, durationMinutes: rowDurationMinutes })
    bookedByDate.set(dateKey, list)
  }

  const responseDays: AvailabilityDay[] = []
  for (let i = 0; i < days; i++) {
    const date = addDays(from, i)
    const weekday = weekdayMondayFirst(date)
    const hours = hoursByWeekday.get(weekday)
    const closure = closures.find((c) => c.startsOn <= date && c.endsOn >= date)

    if (!hours || hours.is_closed || !hours.opens_at || !hours.closes_at || closure) {
      responseDays.push({ date, weekday, isClosed: true, closureReason: closure?.reason ?? null, freeCount: 0, slots: [] })
      continue
    }

    const slots = buildDaySlots({
      opensAtMinutes: timeToMinutes(hours.opens_at),
      closesAtMinutes: timeToMinutes(hours.closes_at),
      lunchStartMinutes,
      lunchEndMinutes,
      bufferMinutes,
      serviceDurationMinutes: durationMinutes,
      booked: bookedByDate.get(date) ?? [],
      notAfterMinutes: startedUpTo(date, localNow),
    })
    responseDays.push({
      date,
      weekday,
      isClosed: false,
      closureReason: null,
      freeCount: slots.filter((s) => s.available).length,
      slots,
    })
  }

  return responseDays
}

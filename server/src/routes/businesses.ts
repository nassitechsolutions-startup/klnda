import type { FastifyInstance, FastifyPluginOptions, FastifyReply, FastifyRequest } from 'fastify'
import type { Queryable } from '../db.js'
import { buildDaySlots, timeToMinutes, type BookedInterval } from '../lib/availability.js'
import { Errors } from '../lib/errors.js'
import {
  addDays,
  isValidDateKey,
  localPartsToUtc,
  offsetMinutesForTimezone,
  pgDateToKey,
  todayDateKey,
  utcToLocalParts,
  weekdayMondayFirst,
} from '../lib/timezone.js'

// A business only shows a public profile / takes bookings once KYC-validated and not banned
// (klnda-spec.md §9.7's status truth table) — ATTENTE, REJETE and BANNI all read as "doesn't
// exist" to the public API, matching "sa fiche n'est ni visible ni réservable" (§9.0) and
// bannissement's literal requirement of a 404 (§9.6).
const VISIBLE_KYC_STATUSES = ['VALIDE', 'SUSPENDU']

const DEFAULT_AVAILABILITY_DAYS = 7
const MAX_AVAILABILITY_DAYS = 31

interface AvailabilityQuery {
  service_id?: string
  from?: string
  days?: string
}

interface BusinessRow {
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

interface BusinessRoutesOptions extends FastifyPluginOptions {
  db: Queryable
}

export async function businessRoutes(fastify: FastifyInstance, opts: BusinessRoutesOptions) {
  const { db } = opts

  async function loadVisibleBusiness(slug: string): Promise<BusinessRow | undefined> {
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
  function isBookable(row: BusinessRow): boolean {
    return row.kyc_status === 'VALIDE' && row.subscription_status !== 'COUPE'
  }

  fastify.get('/:slug', async (request: FastifyRequest<{ Params: { slug: string } }>, reply: FastifyReply) => {
    const business = await loadVisibleBusiness(request.params.slug)
    if (!business) throw Errors.notFound()

    const servicesResult = await db.query<{
      id: string
      name: string
      description: string | null
      duration_minutes: number
      price_xaf: number
    }>(
      `SELECT id, name, description, duration_minutes, price_xaf FROM services
       WHERE business_id = $1 AND is_active = true AND archived_at IS NULL
       ORDER BY position, created_at`,
      [business.id],
    )

    reply.send({
      slug: business.slug,
      name: business.legal_name,
      about: business.about,
      address: business.address,
      area: business.area,
      city: business.city,
      phone: business.phone_e164,
      email: business.email,
      logoUrl: business.logo_url,
      bannerUrl: business.banner_url,
      amenities: business.amenities,
      timezone: business.timezone,
      bookable: isBookable(business),
      category: {
        slug: business.category_slug,
        nameFr: business.category_name_fr,
        nameEn: business.category_name_en,
        icon: business.category_icon,
      },
      services: servicesResult.rows.map((s) => ({
        id: s.id,
        name: s.name,
        description: s.description,
        durationMinutes: s.duration_minutes,
        priceXaf: s.price_xaf,
      })),
    })
  })

  fastify.get(
    '/:slug/availability',
    async (request: FastifyRequest<{ Params: { slug: string }; Querystring: AvailabilityQuery }>, reply: FastifyReply) => {
      const business = await loadVisibleBusiness(request.params.slug)
      if (!business) throw Errors.notFound()

      const serviceId = request.query.service_id
      if (!serviceId) throw Errors.validation('serviceId', 'REQUIRED')

      const serviceResult = await db.query<{ id: string; duration_minutes: number }>(
        `SELECT id, duration_minutes FROM services
         WHERE id = $1 AND business_id = $2 AND is_active = true AND archived_at IS NULL`,
        [serviceId, business.id],
      )
      const service = serviceResult.rows[0]
      if (!service) throw Errors.notFound()

      const offsetMinutes = offsetMinutesForTimezone(business.timezone)
      const from = request.query.from ?? todayDateKey(offsetMinutes)
      if (!isValidDateKey(from)) throw Errors.validation('from', 'INVALID_DATE')

      const requestedDays = Number(request.query.days ?? DEFAULT_AVAILABILITY_DAYS)
      const days = Number.isFinite(requestedDays) ? Math.min(Math.max(Math.trunc(requestedDays), 1), MAX_AVAILABILITY_DAYS) : DEFAULT_AVAILABILITY_DAYS

      const bufferMinutes = business.buffer_minutes
      const lunchStartMinutes = timeToMinutes(business.lunch_start)
      const lunchEndMinutes = timeToMinutes(business.lunch_end)

      if (!isBookable(business)) {
        reply.send({
          timezone: business.timezone,
          service: { id: service.id, durationMinutes: service.duration_minutes, bufferMinutes },
          bookable: false,
          days: [],
        })
        return
      }

      const windowStart = localPartsToUtc(from, 0, offsetMinutes)
      const windowEnd = localPartsToUtc(addDays(from, days), 0, offsetMinutes)

      // Statuses that hold a slot (§17 subtlety #5), plus Google Calendar "busy" events from an
      // active sync (§17 subtlety #36) — that table is always empty until §8.5 lands, but the
      // query is correct from day one rather than needing a behavior change later.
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
        const durationMinutes = Math.round((row.ends_at.getTime() - row.starts_at.getTime()) / 60_000)
        const list = bookedByDate.get(dateKey) ?? []
        list.push({ startMinutes: minutesOfDay, durationMinutes })
        bookedByDate.set(dateKey, list)
      }

      const responseDays = []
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
          serviceDurationMinutes: service.duration_minutes,
          booked: bookedByDate.get(date) ?? [],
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

      reply.send({
        timezone: business.timezone,
        service: { id: service.id, durationMinutes: service.duration_minutes, bufferMinutes },
        bookable: true,
        days: responseDays,
      })
    },
  )
}

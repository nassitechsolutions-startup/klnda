import type { FastifyInstance, FastifyPluginOptions, FastifyReply, FastifyRequest } from 'fastify'
import type { Queryable } from '../db.js'
import { computeAvailabilityDays, isBookable, loadActiveService, loadVisibleBusiness } from '../lib/businesses.js'
import { Errors } from '../lib/errors.js'
import { isValidDateKey, offsetMinutesForTimezone, todayDateKey } from '../lib/timezone.js'
import { publiclyVisibleSql } from '../lib/visibility.js'

const DEFAULT_AVAILABILITY_DAYS = 7
const MAX_AVAILABILITY_DAYS = 31

interface AvailabilityQuery {
  service_id?: string
  from?: string
  days?: string
}

interface BusinessRoutesOptions extends FastifyPluginOptions {
  db: Queryable
}

export async function businessRoutes(fastify: FastifyInstance, opts: BusinessRoutesOptions) {
  const { db } = opts

  // Public and unauthenticated — the onboarding wizard's category picker and the search filters
  // both need the real catalog rather than a hardcoded copy of it (klnda-spec.md §9.0).
  //
  // The landing page's category cards read it too: the photo an admin set, and how many businesses
  // a visitor would find there (lib/visibility.ts, the search's own rule), never an invented figure.
  // The counts only when asked (?counts=1, the landing page): they scan the businesses, and the
  // sign-up and the search, which read this list far more often, do not show them.
  fastify.get('/categories', async (request: FastifyRequest<{ Querystring: { counts?: string } }>, reply: FastifyReply) => {
    const withCounts = request.query.counts === '1'
    const result = await db.query<{ id: number; slug: string; name_fr: string; name_en: string; icon: string; image_url: string | null; visible_count: string | null }>(
      `SELECT c.id, c.slug, c.name_fr, c.name_en, c.icon, c.image_url,
              CASE WHEN $1 THEN (SELECT count(*) FROM businesses b LEFT JOIN subscriptions sub ON sub.business_id = b.id
                WHERE b.category_id = c.id AND ${publiclyVisibleSql('b', 'sub')}) END AS visible_count
         FROM business_categories c
        WHERE c.is_active = true
        ORDER BY c.position, c.id`,
      [withCounts],
    )
    reply.send({
      categories: result.rows.map((c) => ({
        id: c.id,
        slug: c.slug,
        nameFr: c.name_fr,
        nameEn: c.name_en,
        icon: c.icon,
        imageUrl: c.image_url,
        ...(c.visible_count === null ? {} : { businessCount: Number(c.visible_count) }),
      })),
    })
  })

  fastify.get('/:slug', async (request: FastifyRequest<{ Params: { slug: string } }>, reply: FastifyReply) => {
    const business = await loadVisibleBusiness(db, request.params.slug)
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
      const business = await loadVisibleBusiness(db, request.params.slug)
      if (!business) throw Errors.notFound()

      const serviceId = request.query.service_id
      if (!serviceId) throw Errors.validation('serviceId', 'REQUIRED')

      const service = await loadActiveService(db, business.id, serviceId)
      if (!service) throw Errors.notFound()

      const offsetMinutes = offsetMinutesForTimezone(business.timezone)
      const from = request.query.from ?? todayDateKey(offsetMinutes)
      if (!isValidDateKey(from)) throw Errors.validation('from', 'INVALID_DATE')

      const requestedDays = Number(request.query.days ?? DEFAULT_AVAILABILITY_DAYS)
      const days = Number.isFinite(requestedDays) ? Math.min(Math.max(Math.trunc(requestedDays), 1), MAX_AVAILABILITY_DAYS) : DEFAULT_AVAILABILITY_DAYS

      if (!isBookable(business)) {
        reply.send({
          timezone: business.timezone,
          service: { id: service.id, durationMinutes: service.duration_minutes, bufferMinutes: business.buffer_minutes },
          bookable: false,
          days: [],
        })
        return
      }

      const availabilityDays = await computeAvailabilityDays(db, business, service.duration_minutes, from, days, offsetMinutes)

      reply.send({
        timezone: business.timezone,
        service: { id: service.id, durationMinutes: service.duration_minutes, bufferMinutes: business.buffer_minutes },
        bookable: true,
        days: availabilityDays,
      })
    },
  )
}

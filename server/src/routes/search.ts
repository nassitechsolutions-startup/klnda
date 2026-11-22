import type { FastifyInstance, FastifyPluginOptions, FastifyReply, FastifyRequest } from 'fastify'
import { z } from 'zod'
import type { Queryable } from '../db.js'
import { loadVisibleBusiness } from '../lib/businesses.js'
import { entitledSql } from '../lib/entitlement.js'
import { isNextAvailableStale, refreshNextAvailableAt } from '../lib/nextAvailable.js'
import {
  centroidOf,
  compareResults,
  decodeCursor,
  encodeCursor,
  haversineKm,
  pageSizeFor,
  relevanceScore,
  type Coordinates,
  type SearchAvailability,
  type SearchSort,
} from '../lib/searchQuery.js'
import { effectiveKycStatusSql } from '../lib/suspension.js'
import { addDays, offsetMinutesForTimezone, todayDateKey } from '../lib/timezone.js'

const searchQuerySchema = z.object({
  q: z.string().trim().max(120).optional(),
  city: z.string().trim().max(80).optional(),
  area: z.string().trim().max(80).optional(),
  category: z.string().trim().max(60).optional(),
  availability: z.enum(['all', 'today', 'week']).optional(),
  sort: z.enum(['proximity', 'relevance', 'name']).optional(),
  cursor: z.string().max(200).optional(),
  // Optional client position (§11.2). Absent, distances are measured from the city centroid.
  lat: z.coerce.number().min(-90).max(90).optional(),
  lng: z.coerce.number().min(-180).max(180).optional(),
})

interface CandidateRow {
  id: string
  slug: string
  legal_name: string
  area: string
  city: string
  lat: string | null
  lng: string | null
  logo_url: string | null
  banner_url: string | null
  timezone: string
  next_available_at: Date | null
  category_slug: string
  category_name_fr: string
  category_name_en: string
  service_names: string[]
}

/**
 * The indexing rule of §11.2, verbatim: "Seules les entreprises VALIDE non bannies, avec
 * abonnement non coupé et au moins un service actif, sont indexées."
 *
 * All four conditions are in SQL rather than filtered in memory, so a business that must not be
 * discoverable cannot leak through a later change to the sorting or pagination code.
 */
const CANDIDATES_SQL = `
  SELECT
    b.id, b.slug, b.legal_name, b.area, b.city, b.lat, b.lng,
    b.logo_url, b.banner_url, b.timezone, b.next_available_at,
    c.slug AS category_slug, c.name_fr AS category_name_fr, c.name_en AS category_name_en,
    COALESCE(
      (SELECT array_agg(s.name ORDER BY s.duration_minutes ASC)
         FROM services s
        WHERE s.business_id = b.id AND s.archived_at IS NULL),
      ARRAY[]::text[]
    ) AS service_names
  FROM businesses b
  JOIN business_categories c ON c.id = b.category_id
  LEFT JOIN subscriptions sub ON sub.business_id = b.id
  WHERE b.deleted_at IS NULL
    AND b.banned_at IS NULL
    AND ${effectiveKycStatusSql('b')} = 'VALIDE'
    -- Not "status <> 'COUPE'", which is what this used to say: that granted search prominence to
    -- every state no scheduled job had moved yet — an expired trial, a cancelled subscription past
    -- its paid period, a renewal that simply lapsed. The entitlement is read from the dates, so a
    -- job that is late cannot keep a business discoverable for free (lib/entitlement.ts).
    AND ${entitledSql('sub')}
    AND EXISTS (SELECT 1 FROM services s WHERE s.business_id = b.id AND s.archived_at IS NULL)
    -- unaccent on both sides so "Yaounde" finds Yaoundé. Migration 0001 enables the extension
    -- with that exact case in its comment; a phone keyboard rarely produces the accent.
    AND ($1::text IS NULL OR unaccent(b.city) ILIKE unaccent($1))
    AND ($2::text IS NULL OR unaccent(b.area) ILIKE unaccent($2))
    AND ($3::text IS NULL OR c.slug = $3)
`

function coordinatesOf(row: CandidateRow): Coordinates | null {
  if (row.lat === null || row.lng === null) return null
  const lat = Number(row.lat)
  const lng = Number(row.lng)
  return Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : null
}

/** How many representative services a card shows (§11.2: "2-3 services représentatifs"). */
const SERVICES_PER_CARD = 3

export interface SearchRoutesOptions extends FastifyPluginOptions {
  db: Queryable
}

export async function searchRoutes(fastify: FastifyInstance, opts: SearchRoutesOptions) {
  const { db } = opts

  fastify.get('/', async (request: FastifyRequest, reply: FastifyReply) => {
    const query = searchQuerySchema.parse(request.query)
    const sort: SearchSort = query.sort ?? 'proximity'
    const availability: SearchAvailability = query.availability ?? 'all'
    const offset = decodeCursor(query.cursor)
    const pageSize = pageSizeFor(offset)

    const candidates = await db.query<CandidateRow>(CANDIDATES_SQL, [
      query.city ?? null,
      query.area ?? null,
      // "Tout" is the default category chip (§11.1) and means no filter, not a category named all.
      query.category && query.category !== 'all' ? query.category : null,
    ])

    // Trigger (c) of §11.3: a null or elapsed value cannot answer the filter, so it is recomputed
    // on read. Only for the candidates actually in play, and only when the filter needs it or the
    // card will show it, which is always — the card shows the next slot either way.
    const rows = await Promise.all(
      candidates.rows.map(async (row) => {
        if (!isNextAvailableStale(row.next_available_at)) return row
        const business = await loadVisibleBusiness(db, row.slug)
        if (!business) return row
        const refreshed = await refreshNextAvailableAt(db, business)
        return { ...row, next_available_at: refreshed }
      }),
    )

    const origin: Coordinates | null =
      query.lat !== undefined && query.lng !== undefined
        ? { lat: query.lat, lng: query.lng }
        : centroidOf(rows.map(coordinatesOf))

    const enriched = rows.map((row) => {
      const point = coordinatesOf(row)
      return {
        row,
        point,
        distanceKm: origin && point ? haversineKm(origin, point) : null,
        relevance: relevanceScore(
          {
            name: row.legal_name,
            categoryName: `${row.category_name_fr} ${row.category_name_en}`,
            area: row.area,
            serviceNames: row.service_names,
          },
          query.q ?? '',
        ),
      }
    })

    // A text query filters as well as ranks: a business matching nothing the visitor typed is not
    // a weak result, it is not a result. Without this, "tresses" would return every salon in town
    // ordered by distance.
    const matching = query.q ? enriched.filter((item) => item.relevance > 0) : enriched

    const available = matching.filter((item) => {
      if (availability === 'all') return true
      const nextAvailableAt = item.row.next_available_at
      if (!nextAvailableAt) return false
      const offsetMinutes = offsetMinutesForTimezone(item.row.timezone)
      const today = todayDateKey(offsetMinutes)
      // Compared on the business's own local day, not the server's: "Aujourd'hui" means today
      // where the salon is.
      const horizon = availability === 'today' ? addDays(today, 1) : addDays(today, 7)
      const nextKey = nextAvailableAt.toISOString().slice(0, 10)
      return nextKey < horizon
    })

    const sorted = available.sort((a, b) =>
      compareResults(sort, { name: a.row.legal_name, distanceKm: a.distanceKm, relevance: a.relevance }, { name: b.row.legal_name, distanceKm: b.distanceKm, relevance: b.relevance }),
    )

    const page = sorted.slice(offset, offset + pageSize)
    const nextOffset = offset + page.length

    reply.send({
      total: sorted.length,
      // Null rather than an empty string so a client cannot accidentally request page one again.
      nextCursor: nextOffset < sorted.length ? encodeCursor(nextOffset) : null,
      // Echoed so the search page can show "Élargir à tout le Cameroun" against what was asked
      // rather than against what it remembers having asked (§11.1 empty state).
      appliedFilters: { q: query.q ?? null, city: query.city ?? null, area: query.area ?? null, category: query.category ?? null, availability, sort },
      businesses: page.map((item) => ({
        id: item.row.id,
        slug: item.row.slug,
        name: item.row.legal_name,
        category: { slug: item.row.category_slug, nameFr: item.row.category_name_fr, nameEn: item.row.category_name_en },
        area: item.row.area,
        city: item.row.city,
        lat: item.point?.lat ?? null,
        lng: item.point?.lng ?? null,
        distanceKm: item.distanceKm === null ? null : Math.round(item.distanceKm * 10) / 10,
        nextSlotAt: item.row.next_available_at?.toISOString() ?? null,
        services: item.row.service_names.slice(0, SERVICES_PER_CARD),
        imageUrl: item.row.banner_url ?? item.row.logo_url,
      })),
    })
  })
}

/**
 * GET /api/search (klnda-spec.md §11.2).
 *
 * Filtering, ranking and pagination all happen server-side. That is not an optimisation: §11.2's
 * visibility rules (KYC validated, not banned, not deleted, subscription not cut, at least one
 * live service) are enforced in the SQL precisely so a business that must not be discoverable
 * cannot leak through the client's sorting code. Re-filtering here would at best duplicate them
 * and at worst disagree.
 *
 * So this module only translates: the page's own vocabulary for the filters into the query
 * parameters, and the response rows into what the cards and the map read.
 */
import { apiFetch } from '@/lib/api'
import type { SearchBusiness } from '../data'
import type { AvailabilityFilter, SortKey } from './filters'

/** The page says 'any'; the API says 'all'. The other two names already agree. */
const AVAILABILITY_PARAM: Record<AvailabilityFilter, 'all' | 'today' | 'week'> = {
  any: 'all',
  today: 'today',
  week: 'week',
}

const SORT_PARAM: Record<SortKey, 'proximity' | 'relevance' | 'name'> = {
  prox: 'proximity',
  rel: 'relevance',
  az: 'name',
}

export interface SearchRequest {
  q?: string
  city?: string
  area?: string
  /** A category slug, or 'all' for no filter — which is what the default chip means (§11.1). */
  category?: string
  availability: AvailabilityFilter
  sort: SortKey
  cursor?: string
  /** The visitor's position when known; absent, distances are measured from the city centroid. */
  lat?: number
  lng?: number
}

interface SearchResponseRow {
  id: string
  slug: string
  name: string
  category: { slug: string; nameFr: string; nameEn: string }
  area: string
  city: string
  lat: number | null
  lng: number | null
  distanceKm: number | null
  nextSlotAt: string | null
  services: string[]
  imageUrl: string | null
}

interface SearchResponse {
  total: number
  nextCursor: string | null
  appliedFilters: {
    q: string | null
    city: string | null
    area: string | null
    category: string | null
    availability: 'all' | 'today' | 'week'
    sort: 'proximity' | 'relevance' | 'name'
  }
  businesses: SearchResponseRow[]
}

export interface SearchPage {
  total: number
  nextCursor: string | null
  businesses: SearchBusiness[]
}

function toSearchParams(request: SearchRequest): string {
  const params = new URLSearchParams()
  // Only non-empty values are sent. An empty `q=` is a different request from no `q` at all: the
  // server filters out everything a text query does not match, so a blank one would be a filter
  // that removes every result.
  if (request.q?.trim()) params.set('q', request.q.trim())
  if (request.city?.trim()) params.set('city', request.city.trim())
  if (request.area?.trim()) params.set('area', request.area.trim())
  if (request.category && request.category !== 'all') params.set('category', request.category)
  params.set('availability', AVAILABILITY_PARAM[request.availability])
  params.set('sort', SORT_PARAM[request.sort])
  if (request.cursor) params.set('cursor', request.cursor)
  if (request.lat !== undefined && request.lng !== undefined) {
    params.set('lat', String(request.lat))
    params.set('lng', String(request.lng))
  }
  return params.toString()
}

function toSearchBusiness(row: SearchResponseRow, locale: 'fr' | 'en'): SearchBusiness {
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    // The localized label, not the slug: this is what the card and the active-filter chip show.
    category: locale === 'en' ? row.category.nameEn : row.category.nameFr,
    categorySlug: row.category.slug,
    area: row.area,
    city: row.city,
    lat: row.lat,
    lng: row.lng,
    distanceKm: row.distanceKm,
    // Null when the business has no bookable slot in the horizon the server looked at. The card
    // has to say so rather than render an invented date.
    nextSlot: row.nextSlotAt ? new Date(row.nextSlotAt) : null,
    services: row.services,
    image: row.imageUrl,
  }
}

export async function fetchSearch(request: SearchRequest, locale: 'fr' | 'en'): Promise<SearchPage> {
  const response = await apiFetch<SearchResponse>(`/api/search?${toSearchParams(request)}`)
  return {
    total: response.total,
    nextCursor: response.nextCursor,
    businesses: response.businesses.map((row) => toSearchBusiness(row, locale)),
  }
}

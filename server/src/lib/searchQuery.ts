// Pure helpers behind GET /api/search (spec §11.1-§11.3): distance, relevance scoring, sorting
// and the pagination cursor. No database access, so each rule is testable on its own.

export type SearchSort = 'proximity' | 'relevance' | 'name'
export type SearchAvailability = 'all' | 'today' | 'week'

/** §11.1 pagination: five results, then "Charger plus" by batches of three. */
export const FIRST_PAGE_SIZE = 5
export const NEXT_PAGE_SIZE = 3

const EARTH_RADIUS_KM = 6371

export interface Coordinates {
  lat: number
  lng: number
}

/**
 * Great-circle distance in kilometres.
 *
 * §11.3 allows PostGIS or haversine. Haversine is used because the alternative is an extension
 * on a managed database for one column on one query, and over the tens of kilometres a city
 * search spans the difference against a geodesic calculation is centimetres.
 */
export function haversineKm(from: Coordinates, to: Coordinates): number {
  const toRadians = (degrees: number) => (degrees * Math.PI) / 180
  const dLat = toRadians(to.lat - from.lat)
  const dLng = toRadians(to.lng - from.lng)
  const a =
    Math.sin(dLat / 2) ** 2 + Math.cos(toRadians(from.lat)) * Math.cos(toRadians(to.lat)) * Math.sin(dLng / 2) ** 2
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(a)))
}

/**
 * Centre to measure distances from when the client sent no position.
 *
 * §11.2 allows "la position du client ou le centroïde de la ville". The centroid is averaged from
 * the indexed businesses themselves rather than held in a table of city coordinates: it needs no
 * new data to maintain, it cannot drift out of date, and a list of Cameroonian city centres is
 * exactly the kind of static data that rots. Returns null when no candidate has coordinates, and
 * distances are then omitted rather than invented.
 */
export function centroidOf(points: (Coordinates | null)[]): Coordinates | null {
  const known = points.filter((point): point is Coordinates => point !== null)
  if (known.length === 0) return null
  return {
    lat: known.reduce((sum, p) => sum + p.lat, 0) / known.length,
    lng: known.reduce((sum, p) => sum + p.lng, 0) / known.length,
  }
}

/**
 * Lowercases and strips diacritics, so "eclat" matches "Éclat" and "tresses collees" matches
 * "Tresses collées".
 *
 * Not a nicety: French speakers routinely type without accents on a phone keyboard, so an
 * accent-sensitive search would simply fail to find most of the catalogue. The database does the
 * same thing on the city and area filters through the `unaccent` extension, which migration 0001
 * enables for exactly this reason.
 */
export function fold(value: string): string {
  return value
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
}

export interface Scorable {
  name: string
  categoryName: string
  area: string
  serviceNames: string[]
}

/**
 * How well a result matches the "quoi" field (§11.1).
 *
 * Weighted so the most specific match wins: a business whose own name contains the words beats
 * one that merely offers a service of that name, which beats a category match. An empty query
 * scores everything zero, which leaves the secondary sort to break the tie.
 */
export function relevanceScore(item: Scorable, query: string): number {
  const terms = fold(query).split(/\s+/).filter(Boolean)
  if (terms.length === 0) return 0

  const name = fold(item.name)
  const category = fold(item.categoryName)
  const area = fold(item.area)
  const services = item.serviceNames.map(fold)

  let score = 0
  for (const term of terms) {
    if (name.includes(term)) score += 8
    if (services.some((service) => service.includes(term))) score += 5
    if (category.includes(term)) score += 3
    if (area.includes(term)) score += 1
  }
  return score
}

export interface Sortable {
  name: string
  distanceKm: number | null
  relevance: number
}

/**
 * Orders results for one of the three sorts of §11.1.
 *
 * Every sort ends on the name so the order is total: two businesses at the same distance, or with
 * the same relevance, must not swap places between two requests, or "Charger plus" would show a
 * duplicate and skip a result.
 */
export function compareResults(sort: SearchSort, a: Sortable, b: Sortable): number {
  if (sort === 'proximity') {
    // A business with no coordinates sorts last rather than first, which is what an absent
    // distance would do if it were treated as zero.
    const byDistance = nullsLast(a.distanceKm, b.distanceKm)
    if (byDistance !== 0) return byDistance
  }
  if (sort === 'relevance') {
    if (b.relevance !== a.relevance) return b.relevance - a.relevance
    const byDistance = nullsLast(a.distanceKm, b.distanceKm)
    if (byDistance !== 0) return byDistance
  }
  return a.name.localeCompare(b.name, 'fr')
}

function nullsLast(a: number | null, b: number | null): number {
  if (a === null && b === null) return 0
  if (a === null) return 1
  if (b === null) return -1
  return a - b
}

/**
 * Opaque cursor carrying how many results the client already has.
 *
 * Offset-based rather than keyset: the three sorts of §11.1 include a client-dependent distance,
 * so there is no single stable column to key on, and a city's result set is small enough that
 * re-running the query costs less than the machinery a keyset cursor would need. Opaque so the
 * shape can change without breaking a client that stored one.
 */
export function encodeCursor(offset: number): string {
  return Buffer.from(JSON.stringify({ o: offset }), 'utf8').toString('base64url')
}

export function decodeCursor(cursor: string | undefined): number {
  if (!cursor) return 0
  try {
    const parsed: unknown = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'))
    if (typeof parsed !== 'object' || parsed === null) return 0
    const offset = (parsed as { o?: unknown }).o
    // A malformed cursor restarts from the beginning instead of erroring: the worst case is a
    // repeated first page, which is far better than a dead "Charger plus" button.
    return typeof offset === 'number' && Number.isInteger(offset) && offset >= 0 ? offset : 0
  } catch {
    return 0
  }
}

/** Five on the first page, three on every page after it. */
export function pageSizeFor(offset: number): number {
  return offset === 0 ? FIRST_PAGE_SIZE : NEXT_PAGE_SIZE
}

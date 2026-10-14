import { type IconName } from '@/components/Icon'

/**
 * A result row as the cards and the map read it (klnda-spec.md §11.2).
 *
 * Everything the server may not know is nullable, and deliberately not defaulted here. A business
 * with no coordinates cannot be placed on the map, and one with no bookable slot in the horizon
 * has no next slot — rendering a zero distance or an invented date would be worse than saying so.
 */
export interface SearchBusiness {
  id: string
  slug: string
  /** The category's localized label, which is what the card shows. */
  category: string
  /** Its slug, which is what the filter sends back to the API. */
  categorySlug: string
  name: string
  area: string
  city: string
  lat: number | null
  lng: number | null
  distanceKm: number | null
  nextSlot: Date | null
  services: string[]
  image: string | null
}

/**
 * One chip in the category filter.
 *
 * `key` is a category slug, or 'all' for the default chip, which §11.1 defines as no filter rather
 * than a category named "all". The options are built from GET /api/businesses/categories, so the
 * filter offers exactly the catalog the server will accept — a hardcoded list would let a visitor
 * filter on a category that no longer exists, or miss one that was added.
 */
export interface CategoryOption {
  key: string
  label: string
  icon: IconName
}

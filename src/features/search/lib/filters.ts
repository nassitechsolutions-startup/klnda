import { daysBetween } from './slots'
import { type SearchBusiness } from '../data'

export type AvailabilityFilter = 'any' | 'today' | 'week'
export type SortKey = 'prox' | 'rel' | 'az'

export interface SearchFilters {
  query: string
  category: string
  availability: AvailabilityFilter
}

export function filterBusinesses(
  list: SearchBusiness[],
  filters: SearchFilters,
  today: Date,
): SearchBusiness[] {
  let result = list.filter((b) => filters.category === 'all' || b.category === filters.category)

  if (filters.availability !== 'any') {
    result = result.filter((b) => {
      const dayDiff = daysBetween(today, b.nextSlot)
      return filters.availability === 'today' ? dayDiff === 0 : dayDiff >= 0 && dayDiff <= 6
    })
  }

  const query = filters.query.trim().toLowerCase()
  if (query) {
    result = result.filter((b) =>
      `${b.name} ${b.category} ${b.services.join(' ')} ${b.area}`.toLowerCase().includes(query),
    )
  }

  return result
}

export function sortBusinesses(list: SearchBusiness[], sort: SortKey): SearchBusiness[] {
  const copy = [...list]
  if (sort === 'az') return copy.sort((a, b) => a.name.localeCompare(b.name))
  if (sort === 'prox') return copy.sort((a, b) => a.distanceKm - b.distanceKm)
  // 'rel' — no relevance engine yet (no backend/search index); catalog order stands in.
  return copy
}

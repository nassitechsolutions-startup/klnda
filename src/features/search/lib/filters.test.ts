import { describe, expect, it } from 'vitest'
import { type SearchBusiness } from '../data'
import { filterBusinesses, sortBusinesses } from './filters'

const TODAY = new Date(2026, 7, 19)

function business(overrides: Partial<SearchBusiness>): SearchBusiness {
  return {
    id: '0',
    slug: 'test',
    name: 'Test',
    category: 'Coiffure',
    area: 'Bonapriso',
    city: 'Douala',
    lat: 4.03,
    lng: 9.7,
    distanceKm: 1,
    nextSlot: TODAY,
    services: ['Coupe'],
    image: '',
    ...overrides,
  }
}

const LIST: SearchBusiness[] = [
  business({ id: '1', name: 'Salon Éclat', category: 'Coiffure', distanceKm: 1.2, nextSlot: new Date(2026, 7, 19, 14, 0) }),
  business({ id: '2', name: 'Bella Ongles', category: 'Ongles', distanceKm: 5.2, nextSlot: new Date(2026, 7, 26, 9, 0) }),
  business({ id: '3', name: 'Atelier Nsam', category: 'Coiffure', distanceKm: 7.0, nextSlot: new Date(2026, 7, 21, 10, 0), services: ['Locks', 'Tresses'] }),
]

describe('filterBusinesses', () => {
  it('returns everything when category is "all" and availability is "any"', () => {
    expect(filterBusinesses(LIST, { query: '', category: 'all', availability: 'any' }, TODAY)).toHaveLength(3)
  })

  it('filters by category', () => {
    const result = filterBusinesses(LIST, { query: '', category: 'Ongles', availability: 'any' }, TODAY)
    expect(result.map((b) => b.id)).toEqual(['2'])
  })

  it('filters to same-day availability', () => {
    const result = filterBusinesses(LIST, { query: '', category: 'all', availability: 'today' }, TODAY)
    expect(result.map((b) => b.id)).toEqual(['1'])
  })

  it('filters to within-the-week availability', () => {
    const result = filterBusinesses(LIST, { query: '', category: 'all', availability: 'week' }, TODAY)
    expect(result.map((b) => b.id).sort()).toEqual(['1', '3'])
  })

  it('matches the free-text query against name and services', () => {
    expect(filterBusinesses(LIST, { query: 'tresses', category: 'all', availability: 'any' }, TODAY).map((b) => b.id)).toEqual(['3'])
    expect(filterBusinesses(LIST, { query: 'éclat', category: 'all', availability: 'any' }, TODAY).map((b) => b.id)).toEqual(['1'])
  })

  it('combines category and query filters', () => {
    const result = filterBusinesses(LIST, { query: 'locks', category: 'Ongles', availability: 'any' }, TODAY)
    expect(result).toHaveLength(0)
  })
})

describe('sortBusinesses', () => {
  it('sorts alphabetically for "az"', () => {
    expect(sortBusinesses(LIST, 'az').map((b) => b.name)).toEqual(['Atelier Nsam', 'Bella Ongles', 'Salon Éclat'])
  })

  it('sorts by distance for "prox"', () => {
    expect(sortBusinesses(LIST, 'prox').map((b) => b.id)).toEqual(['1', '2', '3'])
  })

  it('leaves catalog order untouched for "rel"', () => {
    expect(sortBusinesses(LIST, 'rel').map((b) => b.id)).toEqual(['1', '2', '3'])
  })

  it('does not mutate the input list', () => {
    const copy = [...LIST]
    sortBusinesses(LIST, 'az')
    expect(LIST).toEqual(copy)
  })
})

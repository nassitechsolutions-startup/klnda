import { describe, expect, it } from 'vitest'
import {
  centroidOf,
  compareResults,
  decodeCursor,
  encodeCursor,
  FIRST_PAGE_SIZE,
  haversineKm,
  NEXT_PAGE_SIZE,
  pageSizeFor,
  relevanceScore,
  type Sortable,
} from '../../src/lib/searchQuery.js'

const DOUALA = { lat: 4.0511, lng: 9.7679 }
const YAOUNDE = { lat: 3.848, lng: 11.5021 }

describe('haversineKm', () => {
  it('is zero for the same point', () => {
    expect(haversineKm(DOUALA, DOUALA)).toBe(0)
  })

  // Douala to Yaoundé is about 200 km as the crow flies.
  it('matches the known distance between the two cities', () => {
    expect(haversineKm(DOUALA, YAOUNDE)).toBeGreaterThan(190)
    expect(haversineKm(DOUALA, YAOUNDE)).toBeLessThan(210)
  })

  it('is symmetric', () => {
    expect(haversineKm(DOUALA, YAOUNDE)).toBeCloseTo(haversineKm(YAOUNDE, DOUALA), 6)
  })

  it('handles a short intra-city hop', () => {
    const akwa = { lat: 4.0469, lng: 9.7, ...{} }
    expect(haversineKm(DOUALA, akwa)).toBeLessThan(10)
  })
})

describe('centroidOf', () => {
  it('averages the known points', () => {
    expect(centroidOf([DOUALA, YAOUNDE])).toEqual({
      lat: (DOUALA.lat + YAOUNDE.lat) / 2,
      lng: (DOUALA.lng + YAOUNDE.lng) / 2,
    })
  })

  it('ignores businesses without coordinates', () => {
    expect(centroidOf([DOUALA, null, null])).toEqual(DOUALA)
  })

  // Distances are then omitted rather than invented from a guessed centre.
  it('returns null when nothing has coordinates', () => {
    expect(centroidOf([null, null])).toBeNull()
  })

  it('returns null for an empty candidate set', () => {
    expect(centroidOf([])).toBeNull()
  })
})

describe('relevanceScore', () => {
  const salon = {
    name: 'Salon Éclat',
    categoryName: 'Coiffure Hair',
    area: 'Akwa',
    serviceNames: ['Tresses collées', 'Coupe enfant'],
  }

  it('scores everything zero for an empty query, leaving the tie to the secondary sort', () => {
    expect(relevanceScore(salon, '')).toBe(0)
    expect(relevanceScore(salon, '   ')).toBe(0)
  })

  // Weighted so the most specific match wins.
  it('ranks a name match above a service match above a category match', () => {
    const byName = relevanceScore(salon, 'eclat')
    const byService = relevanceScore(salon, 'tresses')
    const byCategory = relevanceScore(salon, 'coiffure')

    expect(byName).toBeGreaterThan(byService)
    expect(byService).toBeGreaterThan(byCategory)
    expect(byCategory).toBeGreaterThan(0)
  })

  // A phone keyboard rarely produces the accent, so an accent-sensitive search would fail to
  // find most of a French catalogue.
  it('ignores accents in both the query and the data', () => {
    expect(relevanceScore(salon, 'eclat')).toBeGreaterThan(0)
    expect(relevanceScore(salon, 'Éclat')).toBeGreaterThan(0)
    expect(relevanceScore(salon, 'tresses collees')).toBeGreaterThan(0)
    expect(relevanceScore({ ...salon, area: 'Yaoundé' }, 'yaounde')).toBeGreaterThan(0)
  })

  it('is case insensitive and accumulates over terms', () => {
    expect(relevanceScore(salon, 'SALON')).toBeGreaterThan(0)
    expect(relevanceScore(salon, 'salon tresses')).toBeGreaterThan(relevanceScore(salon, 'salon'))
  })

  // A zero score is what the route uses to drop a result entirely, so it has to mean "no match".
  it('scores zero when nothing matches', () => {
    expect(relevanceScore(salon, 'plomberie')).toBe(0)
  })
})

describe('compareResults', () => {
  const item = (name: string, distanceKm: number | null, relevance = 0): Sortable => ({ name, distanceKm, relevance })

  it('orders by distance when sorting by proximity', () => {
    const sorted = [item('B', 9), item('A', 2)].sort((a, b) => compareResults('proximity', a, b))
    expect(sorted.map((s) => s.name)).toEqual(['A', 'B'])
  })

  // Treating an absent distance as zero would put a business with no coordinates first, which is
  // the opposite of what a proximity sort means.
  it('puts a business without coordinates last, not first', () => {
    const sorted = [item('NoCoords', null), item('Near', 1)].sort((a, b) => compareResults('proximity', a, b))
    expect(sorted.map((s) => s.name)).toEqual(['Near', 'NoCoords'])
  })

  it('orders by score then distance when sorting by relevance', () => {
    const sorted = [item('Far', 9, 5), item('Near', 1, 5), item('Best', 50, 9)].sort((a, b) => compareResults('relevance', a, b))
    expect(sorted.map((s) => s.name)).toEqual(['Best', 'Near', 'Far'])
  })

  it('orders alphabetically when sorting by name, with French collation', () => {
    const sorted = [item('Zen', 1), item('Éclat', 9), item('Avenue', 5)].sort((a, b) => compareResults('name', a, b))
    expect(sorted.map((s) => s.name)).toEqual(['Avenue', 'Éclat', 'Zen'])
  })

  // The order has to be total. Two equal results swapping between requests would make
  // "Charger plus" show a duplicate and skip a result.
  it('breaks every tie on the name, so the order is stable', () => {
    for (const sort of ['proximity', 'relevance', 'name'] as const) {
      const sorted = [item('B', 5, 5), item('A', 5, 5)].sort((a, b) => compareResults(sort, a, b))
      expect(sorted.map((s) => s.name)).toEqual(['A', 'B'])
    }
  })
})

describe('pagination', () => {
  // §11.1: five results, then "Charger plus" by batches of three.
  it('serves five on the first page and three after', () => {
    expect(pageSizeFor(0)).toBe(FIRST_PAGE_SIZE)
    expect(pageSizeFor(0)).toBe(5)
    expect(pageSizeFor(5)).toBe(NEXT_PAGE_SIZE)
    expect(pageSizeFor(8)).toBe(3)
  })

  it('round-trips an offset through the cursor', () => {
    expect(decodeCursor(encodeCursor(0))).toBe(0)
    expect(decodeCursor(encodeCursor(8))).toBe(8)
  })

  it('is opaque rather than a readable number', () => {
    expect(encodeCursor(8)).not.toBe('8')
  })

  // A dead "Charger plus" button is worse than a repeated first page.
  it.each([undefined, '', 'not-base64', 'eyJ4IjoxfQ', 'eyJvIjotMX0', 'eyJvIjoxLjV9'])(
    'restarts from the beginning on the malformed cursor %s',
    (cursor) => {
      expect(decodeCursor(cursor)).toBe(0)
    },
  )
})

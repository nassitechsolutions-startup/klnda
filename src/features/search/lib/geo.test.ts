import { describe, expect, it } from 'vitest'
import { boundsFor, DOUALA_BOUNDS, projectToMap } from './geo'

describe('projectToMap', () => {
  it('projects the bounding box center near the middle of the map', () => {
    const { xPercent, yPercent } = projectToMap((4.02 + 4.092) / 2, (9.68 + 9.76) / 2)
    expect(xPercent).toBeCloseTo(50, 0)
    expect(yPercent).toBeCloseTo(49, 0)
  })

  it('places the southwest corner near the bottom-left inset', () => {
    const { xPercent, yPercent } = projectToMap(4.02, 9.68)
    expect(xPercent).toBeCloseTo(13, 0)
    expect(yPercent).toBeCloseTo(86, 0)
  })

  it('places the northeast corner near the top-right inset', () => {
    const { xPercent, yPercent } = projectToMap(4.092, 9.76)
    expect(xPercent).toBeCloseTo(87, 0)
    expect(yPercent).toBeCloseTo(12, 0)
  })
})

describe('boundsFor', () => {
  // The search covers the whole country: Douala and Yaoundé on one map, both inside it.
  it('fits results from several cities inside the map', () => {
    const douala = { lat: 4.05, lng: 9.7 }
    const yaounde = { lat: 3.87, lng: 11.52 }
    const bounds = boundsFor([douala, yaounde])
    for (const point of [douala, yaounde]) {
      const { xPercent, yPercent } = projectToMap(point.lat, point.lng, bounds)
      expect(xPercent).toBeGreaterThanOrEqual(13)
      expect(xPercent).toBeLessThanOrEqual(87)
      expect(yPercent).toBeGreaterThanOrEqual(12)
      expect(yPercent).toBeLessThanOrEqual(86)
    }
  })

  it('centres a single result instead of dividing by zero', () => {
    const { xPercent, yPercent } = projectToMap(3.87, 11.52, boundsFor([{ lat: 3.87, lng: 11.52 }]))
    expect(xPercent).toBeCloseTo(50, 0)
    expect(yPercent).toBeCloseTo(49, 0)
  })

  it('keeps the Douala frame when no result has coordinates', () => {
    expect(boundsFor([{ lat: null, lng: null }])).toEqual(DOUALA_BOUNDS)
  })
})

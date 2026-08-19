import { describe, expect, it } from 'vitest'
import { projectToMap } from './geo'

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

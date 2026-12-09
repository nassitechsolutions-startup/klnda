import { describe, expect, it } from 'vitest'
import { monthsOffered } from './monthsFree'

describe('monthsOffered', () => {
  it('is exact when the saving is a whole number of months', () => {
    expect(monthsOffered(12000, 120000)).toEqual({ months: 2, exact: true })
  })

  // The prices of 2026-12-08: 12,500 a month, 120,000 a year, so 30,000 saved = 2.4 months.
  it('says "more than" when it is not', () => {
    expect(monthsOffered(12500, 120000)).toEqual({ months: 2, exact: false })
  })

  it('claims nothing when yearly saves less than a month, or costs more', () => {
    expect(monthsOffered(12000, 140000)).toBeNull()
    expect(monthsOffered(12000, 150000)).toBeNull()
    expect(monthsOffered(0, 120000)).toBeNull()
  })
})

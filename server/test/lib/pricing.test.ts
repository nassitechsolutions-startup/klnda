import { describe, expect, it } from 'vitest'
import { yearlyDiscountPercent } from '../../src/lib/pricing.js'

describe('yearlyDiscountPercent', () => {
  it('is exact when the saving is a whole percentage', () => {
    // 12 × 12 500 = 150 000; 120 000 saves 30 000, 20 %.
    expect(yearlyDiscountPercent(12500, 120000)).toBe(20)
  })

  // Decision of 2026-12-09: never a decimal, always rounded up.
  it('rounds any fraction up', () => {
    expect(yearlyDiscountPercent(12000, 120000)).toBe(17) // 16.67
    expect(yearlyDiscountPercent(10000, 95900)).toBe(21) // 20.08
    expect(yearlyDiscountPercent(10000, 119999)).toBe(1) // 0.0008
  })

  it('is 0 when the yearly price saves nothing', () => {
    expect(yearlyDiscountPercent(10000, 120000)).toBe(0)
    expect(yearlyDiscountPercent(10000, 150000)).toBe(0)
    expect(yearlyDiscountPercent(0, 100000)).toBe(0)
  })

  it('stays within 100 for a near-free yearly price', () => {
    expect(yearlyDiscountPercent(10000, 0)).toBe(100)
    expect(yearlyDiscountPercent(100000000, 1)).toBe(100)
  })
})

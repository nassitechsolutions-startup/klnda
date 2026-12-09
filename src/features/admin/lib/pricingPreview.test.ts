import { describe, expect, it } from 'vitest'
import { comparePricing, parseAmountInput } from './pricingPreview'

describe('comparePricing', () => {
  it('reports the saving the spec example implies', () => {
    // 12 × 12 000 = 144 000 against a 120 000 yearly price.
    expect(comparePricing(12000, 120000)).toEqual({ savedXaf: 24000, savedPct: 17 })
  })

  it('reports no saving when the yearly price matches twelve months', () => {
    expect(comparePricing(10000, 120000)).toEqual({ savedXaf: 0, savedPct: 0 })
  })

  // A yearly plan priced above twelve monthly payments is a real configuration, not an error.
  // Reporting a negative saving would read as a discount in reverse.
  it('floors the saving at zero when the yearly plan costs more', () => {
    expect(comparePricing(10000, 200000)).toEqual({ savedXaf: 0, savedPct: 0 })
  })

  it('reports zero rather than dividing by zero when the monthly price is unset', () => {
    expect(comparePricing(0, 120000)).toEqual({ savedXaf: 0, savedPct: 0 })
  })

  it('treats a non-finite or negative input as zero', () => {
    expect(comparePricing(Number.NaN, 120000)).toEqual({ savedXaf: 0, savedPct: 0 })
    expect(comparePricing(-5000, 120000)).toEqual({ savedXaf: 0, savedPct: 0 })
  })

  // Decision of 2026-12-09: the badge is a whole percentage, always rounded up.
  it('rounds the badge up, never to a decimal', () => {
    expect(comparePricing(12000, 120000).savedPct).toBe(17) // 16.67
    expect(comparePricing(12000, 60000).savedPct).toBe(59) // 58.33
    expect(comparePricing(12500, 120000).savedPct).toBe(20) // exactly 20
  })

  // A rule expressed twice drifts: the preview and the API (which the database mirrors) agree.
  it.each([
    [12000, 120000],
    [12500, 120000],
    [10000, 95900],
    [10000, 119999],
    [10000, 120000],
    [10000, 0],
    [9999, 100000],
    [100000000, 1],
  ])('agrees with the API for %i a month and %i a year', async (monthly, yearly) => {
    const { yearlyDiscountPercent } = await import('../../../../server/src/lib/pricing')
    expect(comparePricing(monthly, yearly).savedPct).toBe(yearlyDiscountPercent(monthly, yearly))
  })
})

describe('parseAmountInput', () => {
  it('reads a grouped amount as typed in the field', () => {
    expect(parseAmountInput('12 000')).toBe(12000)
    expect(parseAmountInput('120 000')).toBe(120000)
  })

  it('reads an empty or non-numeric field as zero', () => {
    expect(parseAmountInput('')).toBe(0)
    expect(parseAmountInput('abc')).toBe(0)
  })

  it('strips any separator an admin happens to type', () => {
    expect(parseAmountInput('12.000')).toBe(12000)
    expect(parseAmountInput('12,000')).toBe(12000)
    expect(parseAmountInput('12 000 FCFA')).toBe(12000)
  })
})

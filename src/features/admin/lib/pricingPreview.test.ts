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

  // §10.4 is explicit: the displayed badge is a free field and the code must never derive it.
  // This function returns the real figures only, and knows nothing about the badge.
  it('does not take the displayed discount into account at all', () => {
    expect(comparePricing(12000, 120000).savedPct).toBe(17)
    expect(comparePricing(12000, 60000).savedPct).toBe(58)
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

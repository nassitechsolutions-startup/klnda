/**
 * The yearly saving and the discount badge, as the admin types the two prices.
 *
 * Decision of 2026-12-09, replacing spec §10.4's free field: the badge is computed from the prices,
 * by the database itself (migration 0027, a generated column), so an arithmetic slip can no longer
 * show "−17 %" for a 20 % saving. This preview applies the same rule before the save: a whole
 * percentage rounded up, never a decimal, 0 when yearly saves nothing. A test checks it against the
 * API's own function (server lib/pricing.ts).
 */
export interface PricingComparison {
  /** 12 × monthly − yearly, floored at zero. */
  savedXaf: number
  /** The badge: that saving as a percentage of twelve monthly payments, rounded up. */
  savedPct: number
}

export function comparePricing(priceMonthlyXaf: number, priceYearlyXaf: number): PricingComparison {
  const monthly = Number.isFinite(priceMonthlyXaf) ? Math.max(0, priceMonthlyXaf) : 0
  const yearly = Number.isFinite(priceYearlyXaf) ? Math.max(0, priceYearlyXaf) : 0
  const twelveMonths = monthly * 12

  // A yearly price above twelve monthly payments is a real configuration, not an error: the
  // admin may be running the annual plan at a premium. Clamping the saving at zero reports
  // "no saving" rather than a negative one, which would read as a discount in reverse.
  const savedXaf = Math.max(0, twelveMonths - yearly)
  // Integer ceiling division, as in the database: no float rounding.
  const savedPct = twelveMonths > 0 && savedXaf > 0 ? Math.floor((savedXaf * 100 + twelveMonths - 1) / twelveMonths) : 0

  return { savedXaf, savedPct }
}

/**
 * Parses what an admin typed into a price field. The inputs accept grouped digits such as
 * "12 000", so every non-digit is stripped before parsing rather than trusting the raw string.
 */
export function parseAmountInput(value: string): number {
  const digitsOnly = value.replace(/\D/g, '')
  return digitsOnly ? Number.parseInt(digitsOnly, 10) : 0
}

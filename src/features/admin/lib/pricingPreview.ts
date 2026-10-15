/**
 * The real yearly saving, shown next to the displayed discount badge (klnda-spec.md §10.4).
 *
 * The subtlety that section insists on: the displayed discount is a **free field, not a
 * calculation**. The back-office must never recompute the badge from the two prices, and must
 * never stop an admin from setting a badge that disagrees with the arithmetic. It only shows the
 * real figure beside it, so the divergence is visible and deliberate rather than hidden.
 */
export interface PricingComparison {
  /** 12 × monthly − yearly, floored at zero. */
  savedXaf: number
  /** That saving as a percentage of twelve monthly payments, rounded. */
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
  const savedPct = twelveMonths > 0 ? Math.round((savedXaf / twelveMonths) * 100) : 0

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

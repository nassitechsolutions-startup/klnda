/**
 * The yearly discount shown on the badge: what the yearly price saves over twelve monthly
 * payments, as a whole percentage rounded up (20.1 → 21), 0 when it saves nothing.
 *
 * The database computes the stored value (migration 0027, a generated column); this is the same
 * rule for code that needs it before a save, and a test checks the two agree.
 */
export function yearlyDiscountPercent(monthlyXaf: number, yearlyXaf: number): number {
  const twelveMonths = monthlyXaf * 12
  if (!(monthlyXaf > 0) || yearlyXaf >= twelveMonths) return 0
  const savedTimesHundred = (twelveMonths - yearlyXaf) * 100
  // Integer ceiling division: exact for the integer prices the API accepts, no float rounding.
  return Math.floor((savedTimesHundred + twelveMonths - 1) / twelveMonths)
}

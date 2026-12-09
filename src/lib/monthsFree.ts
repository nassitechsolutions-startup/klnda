/**
 * What the yearly plan gives compared with paying monthly, in whole months: `exact` when the
 * saving is a whole number of months, `atLeast` when it is more (2.4 months reads "more than 2").
 * Null when yearly saves less than a month, or nothing: the line is then left out rather than
 * claiming an offer that is not there.
 */
export function monthsOffered(monthlyXaf: number, yearlyXaf: number): { months: number; exact: boolean } | null {
  if (!(monthlyXaf > 0)) return null
  const saved = monthlyXaf * 12 - yearlyXaf
  const months = saved / monthlyXaf
  if (months < 1) return null
  const whole = Math.floor(months + 1e-9)
  return { months: whole, exact: Math.abs(months - whole) < 1e-9 }
}

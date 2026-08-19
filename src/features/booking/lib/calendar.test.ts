import { describe, expect, it } from 'vitest'
import {
  daysInMonth,
  defaultSelectedDay,
  formatBookingDate,
  formatMonthLabel,
  isPastMonth,
  startOffsetMonday,
  unavailableDaysInMonth,
} from './calendar'

describe('daysInMonth', () => {
  it('returns 29 for a leap-year February', () => {
    expect(daysInMonth(2028, 1)).toBe(29)
  })

  it('returns 28 for a non-leap-year February', () => {
    expect(daysInMonth(2026, 1)).toBe(28)
  })

  it('returns 31 for August', () => {
    expect(daysInMonth(2026, 7)).toBe(31)
  })
})

describe('startOffsetMonday', () => {
  it('is 0 when the month starts on a Monday', () => {
    // 2026-06-01 is a Monday.
    expect(startOffsetMonday(2026, 5)).toBe(0)
  })

  it('is 6 when the month starts on a Sunday', () => {
    // 2026-11-01 is a Sunday.
    expect(startOffsetMonday(2026, 10)).toBe(6)
  })
})

describe('unavailableDaysInMonth', () => {
  it('marks every Sunday of the month as unavailable', () => {
    // August 2026: Sundays fall on 2, 9, 16, 23, 30.
    const today = new Date(2026, 6, 1)
    expect(unavailableDaysInMonth(2026, 7, today)).toEqual([2, 9, 16, 23, 30])
  })

  it('also marks days before today as unavailable within the current month', () => {
    const today = new Date(2026, 7, 19)
    const unavailable = unavailableDaysInMonth(2026, 7, today)
    expect(unavailable).toContain(18)
    expect(unavailable).not.toContain(19)
    expect(unavailable).not.toContain(20)
  })

  it('does not mark past days in a future month', () => {
    const today = new Date(2026, 7, 19)
    const unavailable = unavailableDaysInMonth(2026, 8, today)
    expect(unavailable).not.toContain(1)
  })
})

describe('defaultSelectedDay', () => {
  it("defaults to today's date when today is bookable", () => {
    const today = new Date(2026, 7, 18) // a Tuesday
    expect(defaultSelectedDay(2026, 7, today)).toBe(18)
  })

  it('rolls forward past a Sunday', () => {
    const today = new Date(2026, 7, 16) // a Sunday
    expect(defaultSelectedDay(2026, 7, today)).toBe(17)
  })

  it('defaults to day 1 for a month other than the current one', () => {
    const today = new Date(2026, 7, 19)
    expect(defaultSelectedDay(2026, 8, today)).toBe(1)
  })
})

describe('isPastMonth', () => {
  const today = new Date(2026, 7, 19)

  it('is true for a month before the current one in the same year', () => {
    expect(isPastMonth(2026, 6, today)).toBe(true)
  })

  it('is true for any month in a past year', () => {
    expect(isPastMonth(2025, 11, today)).toBe(true)
  })

  it('is false for the current month', () => {
    expect(isPastMonth(2026, 7, today)).toBe(false)
  })

  it('is false for a future month', () => {
    expect(isPastMonth(2026, 8, today)).toBe(false)
  })
})

describe('formatBookingDate', () => {
  it('formats a French weekday, day and month', () => {
    expect(formatBookingDate(new Date(2026, 7, 19), 'fr')).toBe('mercredi 19 août')
  })
})

describe('formatMonthLabel', () => {
  it('capitalizes the first letter of the localized month label', () => {
    expect(formatMonthLabel(new Date(2026, 7, 1), 'fr')).toBe('Août 2026')
  })
})

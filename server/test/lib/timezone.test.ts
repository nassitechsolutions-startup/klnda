import { describe, expect, it } from 'vitest'
import {
  addDays,
  isValidDateKey,
  localPartsToUtc,
  offsetMinutesForTimezone,
  utcToLocalParts,
  weekdayMondayFirst,
} from '../../src/lib/timezone.js'

describe('offsetMinutesForTimezone', () => {
  it('returns +60 for Africa/Douala (UTC+1, no DST — spec §17 #24)', () => {
    expect(offsetMinutesForTimezone('Africa/Douala')).toBe(60)
  })

  it('throws for an unsupported timezone rather than silently miscalculating', () => {
    expect(() => offsetMinutesForTimezone('Europe/Paris')).toThrow()
  })
})

describe('utcToLocalParts / localPartsToUtc', () => {
  it('converts a UTC instant to Africa/Douala wall-clock parts', () => {
    // 09:00 UTC = 10:00 in Africa/Douala (UTC+1).
    const parts = utcToLocalParts(new Date('2026-08-10T09:00:00.000Z'), 60)
    expect(parts).toEqual({ dateKey: '2026-08-10', minutesOfDay: 10 * 60 })
  })

  it('rolls over to the next local calendar day near midnight UTC', () => {
    // 23:30 UTC = 00:30 the next day in Africa/Douala.
    const parts = utcToLocalParts(new Date('2026-08-10T23:30:00.000Z'), 60)
    expect(parts).toEqual({ dateKey: '2026-08-11', minutesOfDay: 30 })
  })

  it('round-trips local parts back to the same UTC instant', () => {
    const instant = new Date('2026-08-10T09:00:00.000Z')
    const parts = utcToLocalParts(instant, 60)
    expect(localPartsToUtc(parts.dateKey, parts.minutesOfDay, 60).getTime()).toBe(instant.getTime())
  })
})

describe('addDays', () => {
  it('adds days within a month', () => {
    expect(addDays('2026-08-10', 3)).toBe('2026-08-13')
  })

  it('rolls over a month boundary', () => {
    expect(addDays('2026-08-30', 3)).toBe('2026-09-02')
  })
})

describe('weekdayMondayFirst', () => {
  it('maps a known Monday to 0 (klnda-spec.md §5.4: 0 = lundi)', () => {
    expect(weekdayMondayFirst('2026-08-10')).toBe(0) // 2026-08-10 is a Monday
  })

  it('maps a known Sunday to 6', () => {
    expect(weekdayMondayFirst('2026-08-16')).toBe(6)
  })
})

describe('isValidDateKey', () => {
  it('accepts a well-formed calendar date', () => {
    expect(isValidDateKey('2026-08-10')).toBe(true)
  })

  it('rejects malformed input', () => {
    expect(isValidDateKey('not-a-date')).toBe(false)
    expect(isValidDateKey('2026-13-01')).toBe(false)
    expect(isValidDateKey('2026-02-30')).toBe(false)
  })
})

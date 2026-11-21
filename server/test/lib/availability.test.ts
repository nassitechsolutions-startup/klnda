import { describe, expect, it } from 'vitest'
import { buildDaySlots, fitsAt, minutesToTime, startedUpTo, timeToMinutes } from '../../src/lib/availability.js'

// Mon-Sat defaults from klnda-spec.md §12.1: 08:00-19:00, lunch 12:00-13:00, buffer 10 min.
const OPEN = timeToMinutes('08:00')
const CLOSE = timeToMinutes('19:00')
const LUNCH_START = timeToMinutes('12:00')
const LUNCH_END = timeToMinutes('13:00')
const BUFFER = 10

function fits(startTime: string, durationMinutes: number, booked: { at: string; min: number }[] = []): boolean {
  return fitsAt(
    timeToMinutes(startTime),
    durationMinutes,
    OPEN,
    CLOSE,
    LUNCH_START,
    LUNCH_END,
    BUFFER,
    booked.map((b) => ({ startMinutes: timeToMinutes(b.at), durationMinutes: b.min })),
  )
}

describe('fitsAt (klnda-spec.md §12.2)', () => {
  it('accepts a plain mid-day slot with nothing booked', () => {
    expect(fits('10:00', 30)).toBe(true)
  })

  it('rejects a start before opening', () => {
    expect(fits('07:30', 30)).toBe(false)
  })

  // §17 subtlety #2: "Un service de 45 min ne peut pas démarrer à 18:15 si la fermeture est à
  // 19:00 (45+10 = 18:15→19:10 ✗)."
  it('rejects a start where the service plus buffer would not fit before closing', () => {
    expect(fits('18:15', 45)).toBe(false)
  })

  it('accepts the latest start where the service plus buffer exactly reaches closing', () => {
    // 18:05 + 45 = 18:50, + 10 min buffer = 19:00 exactly.
    expect(fits('18:05', 45)).toBe(true)
  })

  it('rejects a start one minute later than the exact-fit boundary', () => {
    expect(fits('18:06', 45)).toBe(false)
  })

  // §17 subtlety #3: "un service de 90 min ne peut pas démarrer à 11:00 (finirait à 12:30)."
  it('rejects a service that would overlap the lunch break, even partially', () => {
    expect(fits('11:00', 90)).toBe(false)
  })

  it('accepts a service ending exactly when lunch starts', () => {
    expect(fits('11:00', 60)).toBe(true) // ends 12:00
  })

  it('accepts a service starting exactly when lunch ends', () => {
    expect(fits('13:00', 60)).toBe(true)
  })

  it('rejects a service starting one minute before lunch ends', () => {
    expect(fits('12:59', 30)).toBe(false)
  })

  it('rejects a candidate that starts before an existing booking without the buffer both sides', () => {
    // Existing 10:00-10:30. Candidate ending at 9:55 leaves only a 5-minute gap, not 10.
    expect(fits('09:25', 30, [{ at: '10:00', min: 30 }])).toBe(false)
  })

  it('accepts a candidate that ends exactly buffer minutes before an existing booking', () => {
    expect(fits('09:20', 30, [{ at: '10:00', min: 30 }])).toBe(true) // ends 9:50, +10 = 10:00
  })

  it('rejects a candidate that starts before the buffer after an existing booking has elapsed', () => {
    // Existing 10:00-10:30 -> blocked until 10:40 (buffer counted after it too).
    expect(fits('10:35', 30, [{ at: '10:00', min: 30 }])).toBe(false)
  })

  it('accepts a candidate that starts exactly buffer minutes after an existing booking ends', () => {
    expect(fits('10:40', 30, [{ at: '10:00', min: 30 }])).toBe(true)
  })

  it('rejects a candidate sandwiched between two bookings with no room for both buffers', () => {
    expect(fits('10:35', 20, [{ at: '10:00', min: 30 }, { at: '11:00', min: 30 }])).toBe(false)
  })
})

describe('buildDaySlots', () => {
  it('produces a 30-minute grid across the open hours, availability driven by fitsAt', () => {
    const slots = buildDaySlots({
      opensAtMinutes: OPEN,
      closesAtMinutes: CLOSE,
      lunchStartMinutes: LUNCH_START,
      lunchEndMinutes: LUNCH_END,
      bufferMinutes: BUFFER,
      serviceDurationMinutes: 30,
      booked: [],
    })
    expect(slots[0]).toEqual({ time: '08:00', available: true })
    // Lunch (12:00-13:00) makes every start in that window unavailable.
    expect(slots.find((s) => s.time === '12:00')).toEqual({ time: '12:00', available: false })
    expect(slots.find((s) => s.time === '13:00')).toEqual({ time: '13:00', available: true })
  })

  // §17 subtlety #4: "La disponibilité dépend du service choisi."
  it('opens fewer valid starts for a longer service than a shorter one', () => {
    const shortService = buildDaySlots({
      opensAtMinutes: OPEN,
      closesAtMinutes: CLOSE,
      lunchStartMinutes: LUNCH_START,
      lunchEndMinutes: LUNCH_END,
      bufferMinutes: BUFFER,
      serviceDurationMinutes: 30,
      booked: [],
    })
    const longService = buildDaySlots({
      opensAtMinutes: OPEN,
      closesAtMinutes: CLOSE,
      lunchStartMinutes: LUNCH_START,
      lunchEndMinutes: LUNCH_END,
      bufferMinutes: BUFFER,
      serviceDurationMinutes: 120,
      booked: [],
    })
    const countAvailable = (slots: { available: boolean }[]) => slots.filter((s) => s.available).length
    expect(countAvailable(longService)).toBeLessThan(countAvailable(shortService))
  })

  it('marks the whole grid unavailable when a booking spans the entire day (buffer aside)', () => {
    const slots = buildDaySlots({
      opensAtMinutes: OPEN,
      closesAtMinutes: CLOSE,
      lunchStartMinutes: LUNCH_START,
      lunchEndMinutes: LUNCH_END,
      bufferMinutes: BUFFER,
      serviceDurationMinutes: 30,
      booked: [{ startMinutes: OPEN, durationMinutes: CLOSE - OPEN }],
    })
    expect(slots.every((s) => !s.available)).toBe(true)
  })

  it('starts the grid at or before an odd opening time, letting fitsAt reject the wasted slot', () => {
    // 08:05 floors to the 08:00 mark, which fitsAt correctly rejects (before opening).
    const slots = buildDaySlots({
      opensAtMinutes: timeToMinutes('08:05'),
      closesAtMinutes: CLOSE,
      lunchStartMinutes: LUNCH_START,
      lunchEndMinutes: LUNCH_END,
      bufferMinutes: BUFFER,
      serviceDurationMinutes: 30,
      booked: [],
    })
    expect(slots[0]).toEqual({ time: '08:00', available: false })
    expect(slots[1]).toEqual({ time: '08:30', available: true })
  })
})

describe('minutesToTime / timeToMinutes', () => {
  it('round-trips', () => {
    expect(minutesToTime(timeToMinutes('07:05'))).toBe('07:05')
    expect(timeToMinutes(minutesToTime(575))).toBe(575)
  })
})

describe('departures that have already started (§12.2, §18.1)', () => {
  const day = {
    opensAtMinutes: 8 * 60,
    closesAtMinutes: 19 * 60,
    lunchStartMinutes: 12 * 60,
    lunchEndMinutes: 13 * 60,
    bufferMinutes: 10,
    serviceDurationMinutes: 30,
    booked: [],
  }

  it('offers today only the departures after the current minute', () => {
    const slots = buildDaySlots({ ...day, notAfterMinutes: 14 * 60 + 5 })
    const available = slots.filter((s) => s.available).map((s) => s.time)
    expect(available[0]).toBe('14:30')
    expect(available).not.toContain('14:00')
    expect(available).not.toContain('09:00')
  })

  // A departure at the very minute it is now has started: strictly later only.
  it('does not offer a departure that starts this very minute', () => {
    const slots = buildDaySlots({ ...day, notAfterMinutes: 10 * 60 })
    expect(slots.find((s) => s.time === '10:00')?.available).toBe(false)
    expect(slots.find((s) => s.time === '10:30')?.available).toBe(true)
  })

  it('offers nothing on a past day, and leaves a future day alone', () => {
    expect(buildDaySlots({ ...day, notAfterMinutes: Number.POSITIVE_INFINITY }).some((s) => s.available)).toBe(false)
    expect(buildDaySlots({ ...day, notAfterMinutes: undefined }).find((s) => s.time === '08:00')?.available).toBe(true)
  })

  it('places a day relative to now in the business’s own time', () => {
    const now = { dateKey: '2026-11-21', minutesOfDay: 21 * 60 + 24 }
    expect(startedUpTo('2026-11-20', now)).toBe(Number.POSITIVE_INFINITY)
    expect(startedUpTo('2026-11-21', now)).toBe(21 * 60 + 24)
    expect(startedUpTo('2026-11-22', now)).toBeUndefined()
  })
})

import { describe, expect, it } from 'vitest'
import { daysBetween, formatNextSlot, formatNextSlotShort } from './slots'

describe('daysBetween', () => {
  it('is 0 for the same day at different times', () => {
    const today = new Date(2026, 7, 19, 8, 0)
    const target = new Date(2026, 7, 19, 20, 30)
    expect(daysBetween(today, target)).toBe(0)
  })

  it('is positive for a future date', () => {
    const today = new Date(2026, 7, 19)
    expect(daysBetween(today, new Date(2026, 7, 22))).toBe(3)
  })
})

describe('formatNextSlot', () => {
  const labels = { today: 'Aujourd’hui', tomorrow: 'Demain', none: 'Aucun créneau' }

  it('labels a same-day slot as "today"', () => {
    const today = new Date(2026, 7, 19)
    const slot = new Date(2026, 7, 19, 14, 0)
    expect(formatNextSlot(slot, today, 'fr', labels)).toBe('Aujourd’hui 14:00')
  })

  it('labels a next-day slot as "tomorrow"', () => {
    const today = new Date(2026, 7, 19)
    const slot = new Date(2026, 7, 20, 9, 30)
    expect(formatNextSlot(slot, today, 'fr', labels)).toBe('Demain 09:30')
  })

  it('labels a farther-out slot with the weekday name', () => {
    const today = new Date(2026, 7, 19) // Wednesday
    const slot = new Date(2026, 7, 22, 10, 0) // Saturday
    expect(formatNextSlot(slot, today, 'fr', labels)).toBe('Samedi 10:00')
  })

  it('says there is none rather than inventing a date', () => {
    expect(formatNextSlot(null, new Date(2026, 7, 19), 'fr', labels)).toBe('Aucun créneau')
  })
})

describe('formatNextSlotShort', () => {
  const shortLabels = { tomorrow: 'Dem.', none: '—' }

  it('drops the label for today, keeps only the time', () => {
    const today = new Date(2026, 7, 19)
    const slot = new Date(2026, 7, 19, 14, 0)
    expect(formatNextSlotShort(slot, today, 'fr', shortLabels)).toBe('14:00')
  })

  it('uses the short tomorrow label', () => {
    const today = new Date(2026, 7, 19)
    const slot = new Date(2026, 7, 20, 9, 30)
    expect(formatNextSlotShort(slot, today, 'fr', shortLabels)).toBe('Dem. 09:30')
  })

  it('falls back to the none label on the map pin too', () => {
    expect(formatNextSlotShort(null, new Date(2026, 7, 19), 'fr', shortLabels)).toBe('—')
  })
})

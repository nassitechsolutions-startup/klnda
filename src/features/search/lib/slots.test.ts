import { describe, expect, it } from 'vitest'
import { daysBetween, formatNextSlot, formatNextSlotShort, nextWeekday, relativeSlot } from './slots'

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

describe('relativeSlot', () => {
  it('builds a date N days from today at the given time', () => {
    const today = new Date(2026, 7, 19)
    const slot = relativeSlot(today, 1, 9, 30)
    expect(slot.getDate()).toBe(20)
    expect(slot.getHours()).toBe(9)
    expect(slot.getMinutes()).toBe(30)
  })
})

describe('nextWeekday', () => {
  it('finds the next Thursday strictly after today', () => {
    const today = new Date(2026, 7, 19) // a Wednesday
    const thursday = nextWeekday(today, 4, 11, 0)
    expect(thursday.getDay()).toBe(4)
    expect(daysBetween(today, thursday)).toBe(1)
  })

  it('rolls a full week forward when today already is that weekday', () => {
    const today = new Date(2026, 7, 19) // a Wednesday
    const nextWednesday = nextWeekday(today, 3, 11, 0)
    expect(daysBetween(today, nextWednesday)).toBe(7)
  })
})

describe('formatNextSlot', () => {
  const labels = { today: 'Aujourd’hui', tomorrow: 'Demain' }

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
})

describe('formatNextSlotShort', () => {
  it('drops the label for today, keeps only the time', () => {
    const today = new Date(2026, 7, 19)
    const slot = new Date(2026, 7, 19, 14, 0)
    expect(formatNextSlotShort(slot, today, 'fr', 'Dem.')).toBe('14:00')
  })

  it('uses the short tomorrow label', () => {
    const today = new Date(2026, 7, 19)
    const slot = new Date(2026, 7, 20, 9, 30)
    expect(formatNextSlotShort(slot, today, 'fr', 'Dem.')).toBe('Dem. 09:30')
  })
})

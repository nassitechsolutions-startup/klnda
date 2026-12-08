import { describe, expect, it } from 'vitest'
import { getBusinessesData } from '../businesses/data'
import { getLandingData } from './data'

// Decision of 2026-12-08: no invented figures about the platform's size or its results. A visitor
// or a business can compare "680+ businesses" with the search in a minute.
describe('headline figures', () => {
  it.each(['fr', 'en'] as const)('are product facts, never a counted figure (%s)', (locale) => {
    const stats = [...getLandingData(locale).heroStats, ...getBusinessesData(locale).heroStats]
    for (const stat of stats) {
      expect(stat.target, stat.label).toBeUndefined()
      expect(stat.value).toBeTruthy()
    }
  })
})

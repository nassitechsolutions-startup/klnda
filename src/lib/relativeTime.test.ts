import { describe, expect, it } from 'vitest'
import { relativeTime } from './relativeTime'

const now = Date.parse('2026-12-08T12:00:00Z')

describe('relativeTime', () => {
  it('says how long ago, in the reader’s language', () => {
    expect(relativeTime('2026-12-08T11:55:00Z', 'fr', now)).toBe('il y a 5 minutes')
    expect(relativeTime('2026-12-08T09:00:00Z', 'en', now)).toBe('3 hours ago')
    expect(relativeTime('2026-12-07T12:00:00Z', 'fr', now)).toBe('hier')
  })
})

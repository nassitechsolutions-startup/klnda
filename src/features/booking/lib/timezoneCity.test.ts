import { describe, expect, it } from 'vitest'
import { timezoneCity } from './timezoneCity'

describe('timezoneCity', () => {
  it('names the city of an IANA zone, with spaces for underscores', () => {
    expect(timezoneCity('Africa/Douala')).toBe('Douala')
    expect(timezoneCity('America/Port_of_Spain')).toBe('Port of Spain')
    expect(timezoneCity('UTC')).toBe('UTC')
  })
})

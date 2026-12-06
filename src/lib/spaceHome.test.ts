import { describe, expect, it } from 'vitest'
import { spaceHome } from './spaceHome'

describe('spaceHome', () => {
  it.each([
    ['business_owner', '/pro'],
    ['client', '/mes-rendez-vous'],
    ['admin', '/admin'],
    ['superadmin', '/admin'],
    [undefined, '/'],
    ['unknown', '/'],
  ])('sends %s to %s', (role, path) => {
    expect(spaceHome(role)).toBe(path)
  })
})

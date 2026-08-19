import { describe, expect, it } from 'vitest'
import { pexelsPhoto } from './pexels'

describe('pexelsPhoto', () => {
  it('builds a Pexels photo URL at the requested width', () => {
    expect(pexelsPhoto(12345, 600)).toBe(
      'https://images.pexels.com/photos/12345/pexels-photo-12345.jpeg?auto=compress&cs=tinysrgb&w=600',
    )
  })
})

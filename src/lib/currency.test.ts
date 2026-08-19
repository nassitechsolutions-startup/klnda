import { describe, expect, it } from 'vitest'
import { formatFcfa } from './currency'

describe('formatFcfa', () => {
  it('groups thousands with the French separator and appends the FCFA suffix', () => {
    expect(formatFcfa(15000)).toBe('15 000 FCFA')
  })

  it('formats small amounts without a separator', () => {
    expect(formatFcfa(500)).toBe('500 FCFA')
  })
})

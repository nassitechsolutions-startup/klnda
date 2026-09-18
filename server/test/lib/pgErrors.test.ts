import { describe, expect, it } from 'vitest'
import { isUniqueViolation } from '../../src/lib/pgErrors.js'

describe('isUniqueViolation', () => {
  it('matches a unique-violation error for the given constraint', () => {
    expect(isUniqueViolation({ code: '23505', constraint: 'users_email_uniq' }, 'users_email_uniq')).toBe(true)
  })

  it('rejects a different constraint, a different code, or a non-error value', () => {
    expect(isUniqueViolation({ code: '23505', constraint: 'users_phone_uniq' }, 'users_email_uniq')).toBe(false)
    expect(isUniqueViolation({ code: '23503', constraint: 'users_email_uniq' }, 'users_email_uniq')).toBe(false)
    expect(isUniqueViolation(new Error('boom'), 'users_email_uniq')).toBe(false)
    expect(isUniqueViolation(null, 'users_email_uniq')).toBe(false)
  })
})

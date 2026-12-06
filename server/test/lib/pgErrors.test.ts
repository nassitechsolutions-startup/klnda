import { describe, expect, it } from 'vitest'
import { isInvalidTextRepresentation, isUniqueViolation, isConnectionFailure } from '../../src/lib/pgErrors.js'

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

describe('isInvalidTextRepresentation', () => {
  it('matches 22P02 and nothing else', () => {
    expect(isInvalidTextRepresentation({ code: '22P02' })).toBe(true)
    expect(isInvalidTextRepresentation({ code: '23505' })).toBe(false)
    expect(isInvalidTextRepresentation(new Error('22P02'))).toBe(false)
    expect(isInvalidTextRepresentation(null)).toBe(false)
  })
})

describe('isConnectionFailure', () => {
  it('recognises a database that could not be reached', () => {
    expect(isConnectionFailure(new Error('timeout exceeded when trying to connect'))).toBe(true)
    expect(isConnectionFailure(new Error('Connection terminated due to connection timeout'))).toBe(true)
    expect(isConnectionFailure(Object.assign(new Error('x'), { code: 'ECONNRESET' }))).toBe(true)
    expect(isConnectionFailure({ code: '57P01' })).toBe(true)
  })

  it('does not take a failure of the work itself for one', () => {
    expect(isConnectionFailure({ code: '23505' })).toBe(false)
    expect(isConnectionFailure(new Error('statement timeout'))).toBe(false)
    expect(isConnectionFailure(null)).toBe(false)
  })
})

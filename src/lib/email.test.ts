import { describe, expect, it } from 'vitest'
import { validateEmail } from './email'

describe('validateEmail', () => {
  it('requires a value', () => {
    expect(validateEmail('')).toBe('required')
    expect(validateEmail('   ')).toBe('required')
  })

  it('rejects malformed addresses', () => {
    expect(validateEmail('not-an-email')).toBe('invalid')
    expect(validateEmail('a@b')).toBe('invalid')
  })

  it('accepts a well-formed address', () => {
    expect(validateEmail('vous@exemple.cm')).toBeUndefined()
  })
})

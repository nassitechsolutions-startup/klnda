import { describe, expect, it } from 'vitest'
import {
  adminPasswordRules,
  isOtpComplete,
  passwordResetRules,
  passwordStrength,
  validateEmail,
  validateName,
  validatePassword,
  validatePasswordConfirm,
  validatePhone,
} from './validation'

describe('validateName', () => {
  it('requires a non-blank value', () => {
    expect(validateName('')).toBe('required')
    expect(validateName('   ')).toBe('required')
    expect(validateName('Aïcha Nkomo')).toBeUndefined()
  })
})

describe('validateEmail', () => {
  it('requires a value', () => {
    expect(validateEmail('')).toBe('required')
  })

  it('rejects malformed addresses', () => {
    expect(validateEmail('not-an-email')).toBe('invalid')
    expect(validateEmail('a@b')).toBe('invalid')
  })

  it('accepts a well-formed address', () => {
    expect(validateEmail('vous@exemple.cm')).toBeUndefined()
  })
})

describe('validatePassword', () => {
  it('requires a value', () => {
    expect(validatePassword('')).toBe('required')
  })

  it('rejects passwords under 8 characters', () => {
    expect(validatePassword('short1')).toBe('tooShort')
  })

  it('accepts 8+ characters', () => {
    expect(validatePassword('longenough')).toBeUndefined()
  })
})

describe('validatePasswordConfirm', () => {
  it('flags a mismatch', () => {
    expect(validatePasswordConfirm('secret123', 'secret124')).toBe('mismatch')
  })

  it('accepts a match', () => {
    expect(validatePasswordConfirm('secret123', 'secret123')).toBeUndefined()
  })
})

describe('validatePhone', () => {
  it('requires a value', () => {
    expect(validatePhone('')).toBe('required')
  })

  it('requires exactly 9 digits', () => {
    expect(validatePhone('6 99 41')).toBe('incomplete')
    expect(validatePhone('6 99 41 20 08 99')).toBe('incomplete')
  })

  it('accepts 9 digits regardless of spacing', () => {
    expect(validatePhone('6 99 41 20 08')).toBeUndefined()
  })
})

describe('isOtpComplete', () => {
  it('is false until all 6 boxes are filled', () => {
    expect(isOtpComplete(['1', '2', '3', '', '', ''])).toBe(false)
    expect(isOtpComplete(['1', '2', '3', '4', '5', '6'])).toBe(true)
  })
})

describe('passwordStrength', () => {
  it('grows with length and caps at 3', () => {
    expect(passwordStrength('')).toBe(0)
    expect(passwordStrength('1234')).toBe(1)
    expect(passwordStrength('12345678')).toBe(2)
    expect(passwordStrength('a'.repeat(40))).toBe(3)
  })
})

describe('passwordResetRules', () => {
  it('flags each rule independently', () => {
    expect(passwordResetRules('short', 'short')).toEqual({ length: false, digit: false, match: true })
    expect(passwordResetRules('longenough', 'longenough')).toEqual({ length: true, digit: false, match: true })
    expect(passwordResetRules('longenough1', 'somethingelse')).toEqual({ length: true, digit: true, match: false })
    expect(passwordResetRules('longenough1', 'longenough1')).toEqual({ length: true, digit: true, match: true })
  })

  it('does not consider two empty fields a match', () => {
    expect(passwordResetRules('', '')).toEqual({ length: false, digit: false, match: false })
  })
})

describe('adminPasswordRules', () => {
  it('flags each of the five spec §6.5 rules independently', () => {
    expect(adminPasswordRules('short', 'Klnda-7F2K9Q', 'short')).toEqual({
      length: false,
      upperLower: false,
      digit: false,
      different: true,
      match: true,
    })
    expect(adminPasswordRules('alllowercase123456', 'Klnda-7F2K9Q', 'alllowercase123456')).toEqual({
      length: true,
      upperLower: false,
      digit: true,
      different: true,
      match: true,
    })
    expect(adminPasswordRules('Klnda-7F2K9Q', 'Klnda-7F2K9Q', 'Klnda-7F2K9Q')).toEqual({
      length: true,
      upperLower: true,
      digit: true,
      different: false,
      match: true,
    })
    expect(adminPasswordRules('GoodPassw0rd12', 'Klnda-7F2K9Q', 'GoodPassw0rd12')).toEqual({
      length: true,
      upperLower: true,
      digit: true,
      different: true,
      match: true,
    })
  })

  it('does not consider two empty fields a match', () => {
    expect(adminPasswordRules('', 'Klnda-7F2K9Q', '')).toEqual({
      length: false,
      upperLower: false,
      digit: false,
      different: false,
      match: false,
    })
  })
})

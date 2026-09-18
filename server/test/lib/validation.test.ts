import { describe, expect, it } from 'vitest'
import {
  toE164,
  validateEmailField,
  validateFullName,
  validateOtpCodeField,
  validatePasswordConfirmField,
  validatePasswordField,
  validatePhoneField,
} from '../../src/lib/validation.js'

describe('validateFullName', () => {
  it('requires a non-blank value', () => {
    expect(validateFullName('')).toBe('REQUIRED')
    expect(validateFullName('   ')).toBe('REQUIRED')
    expect(validateFullName('Aïcha Nkomo')).toBeUndefined()
  })
})

describe('validateEmailField', () => {
  it('requires a value and a valid format', () => {
    expect(validateEmailField('')).toBe('REQUIRED')
    expect(validateEmailField('not-an-email')).toBe('EMAIL_INVALID')
    expect(validateEmailField('vous@exemple.cm')).toBeUndefined()
  })
})

describe('validatePasswordField', () => {
  it('requires 8+ characters', () => {
    expect(validatePasswordField('')).toBe('REQUIRED')
    expect(validatePasswordField('short1')).toBe('PASSWORD_TOO_SHORT')
    expect(validatePasswordField('longenough')).toBeUndefined()
  })
})

describe('validatePasswordConfirmField', () => {
  it('flags a mismatch', () => {
    expect(validatePasswordConfirmField('secret123', 'secret124')).toBe('PASSWORD_MISMATCH')
    expect(validatePasswordConfirmField('secret123', 'secret123')).toBeUndefined()
  })
})

describe('validatePhoneField', () => {
  it('requires exactly 9 digits starting with 6 for Cameroon', () => {
    expect(validatePhoneField('+237', '')).toBe('REQUIRED')
    expect(validatePhoneField('+237', '699412')).toBe('PHONE_INVALID')
    expect(validatePhoneField('+237', '512345678')).toBe('PHONE_INVALID')
    expect(validatePhoneField('+237', '699412008')).toBeUndefined()
  })

  it('applies a looser digit-count check for other country codes', () => {
    expect(validatePhoneField('+33', '123')).toBe('PHONE_INVALID')
    expect(validatePhoneField('+33', '612345678')).toBeUndefined()
  })
})

describe('toE164', () => {
  it('strips non-digits from the local number and prefixes the country code', () => {
    expect(toE164('+237', '6 99 41 20 08')).toBe('+237699412008')
  })
})

describe('validateOtpCodeField', () => {
  it('accepts exactly 6 digits', () => {
    expect(validateOtpCodeField('123456')).toBe(true)
    expect(validateOtpCodeField('12345')).toBe(false)
    expect(validateOtpCodeField('12345a')).toBe(false)
  })
})

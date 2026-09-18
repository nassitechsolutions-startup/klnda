import { describe, expect, it } from 'vitest'
import { generateOtpCode } from '../../src/lib/otp.js'

describe('generateOtpCode', () => {
  it('always returns 6 digits, zero-padded', () => {
    for (let i = 0; i < 50; i++) {
      const code = generateOtpCode()
      expect(code).toMatch(/^\d{6}$/)
    }
  })
})

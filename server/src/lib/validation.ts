import { z } from 'zod'

// Kept in sync with src/lib/email.ts on the frontend by hand — both derive from spec §6.1's
// normative regex, but the frontend (Vite) and this server (plain Node/tsx) are separate
// TypeScript projects with no shared import path between them.
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i
const CM_PHONE_DIGITS = 9

export const signupBodySchema = z.object({
  fullName: z.string().default(''),
  email: z.string().default(''),
  password: z.string().default(''),
  passwordConfirm: z.string().default(''),
  cguAccepted: z.boolean().default(false),
})
export type SignupBody = z.infer<typeof signupBodySchema>

export const loginBodySchema = z.object({
  email: z.string().default(''),
  password: z.string().default(''),
})
export type LoginBody = z.infer<typeof loginBodySchema>

export const completeProfileBodySchema = z.object({
  countryCode: z.string().default('+237'),
  phone: z.string().default(''),
})
export type CompleteProfileBody = z.infer<typeof completeProfileBodySchema>

export const verifyCodeBodySchema = z.object({
  code: z.string().default(''),
})
export type VerifyCodeBody = z.infer<typeof verifyCodeBodySchema>

export const forgotPasswordBodySchema = z.object({
  email: z.string().default(''),
})
export type ForgotPasswordBody = z.infer<typeof forgotPasswordBodySchema>

export const resetPasswordBodySchema = z.object({
  token: z.string().default(''),
  password: z.string().default(''),
  passwordConfirm: z.string().default(''),
})
export type ResetPasswordBody = z.infer<typeof resetPasswordBodySchema>

export type FieldErrorCode =
  | 'REQUIRED'
  | 'EMAIL_INVALID'
  | 'PASSWORD_TOO_SHORT'
  | 'PASSWORD_MISMATCH'
  | 'TERMS_REQUIRED'
  | 'PHONE_INVALID'

export function validateFullName(value: string): FieldErrorCode | undefined {
  return value.trim() ? undefined : 'REQUIRED'
}

export function validateEmailField(value: string): FieldErrorCode | undefined {
  const trimmed = value.trim()
  if (!trimmed) return 'REQUIRED'
  if (!EMAIL_RE.test(trimmed)) return 'EMAIL_INVALID'
  return undefined
}

export function validatePasswordField(value: string): FieldErrorCode | undefined {
  if (!value) return 'REQUIRED'
  if (value.length < 8) return 'PASSWORD_TOO_SHORT'
  return undefined
}

export function validatePasswordConfirmField(password: string, confirm: string): FieldErrorCode | undefined {
  return confirm !== password ? 'PASSWORD_MISMATCH' : undefined
}

// spec §6.3: the 9-digit-starting-with-6 rule is normative for Cameroon specifically; other
// country codes in the picker (§4) get a looser sanity check, not that same exact rule.
export function validatePhoneField(countryCode: string, phone: string): FieldErrorCode | undefined {
  const digits = phone.replace(/\D/g, '')
  if (!digits) return 'REQUIRED'
  if (countryCode === '+237') {
    return digits.length === CM_PHONE_DIGITS && digits.startsWith('6') ? undefined : 'PHONE_INVALID'
  }
  return digits.length >= 4 && digits.length <= 15 ? undefined : 'PHONE_INVALID'
}

export function toE164(countryCode: string, phone: string): string {
  return `${countryCode}${phone.replace(/\D/g, '')}`
}

export function validateOtpCodeField(value: string): boolean {
  return /^\d{6}$/.test(value)
}

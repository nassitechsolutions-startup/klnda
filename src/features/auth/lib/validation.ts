// Validation rules from docs/klnda-spec.md §6.1 and §6.3 — messages are resolved by the caller
// via i18n (auth.errors.*), these functions only classify the failure.

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i
const PHONE_DIGITS = 9

export type NameError = 'required'
export function validateName(value: string): NameError | undefined {
  return value.trim() ? undefined : 'required'
}

export type EmailError = 'required' | 'invalid'
export function validateEmail(value: string): EmailError | undefined {
  const trimmed = value.trim()
  if (!trimmed) return 'required'
  if (!EMAIL_RE.test(trimmed)) return 'invalid'
  return undefined
}

export type PasswordError = 'required' | 'tooShort'
export function validatePassword(value: string): PasswordError | undefined {
  if (!value) return 'required'
  if (value.length < 8) return 'tooShort'
  return undefined
}

export type PasswordConfirmError = 'mismatch'
export function validatePasswordConfirm(password: string, confirm: string): PasswordConfirmError | undefined {
  return confirm !== password ? 'mismatch' : undefined
}

export type PhoneError = 'required' | 'incomplete'
export function validatePhone(value: string): PhoneError | undefined {
  const digits = value.replace(/\D/g, '')
  if (!digits) return 'required'
  if (digits.length !== PHONE_DIGITS) return 'incomplete'
  return undefined
}

const OTP_LENGTH = 6
export function isOtpComplete(code: string[]): boolean {
  return code.join('').length === OTP_LENGTH
}

// 3-segment strength meter — indicative only, never blocks submission (spec §6.1).
export function passwordStrength(value: string): 0 | 1 | 2 | 3 {
  return Math.min(3, Math.floor(value.length / 4)) as 0 | 1 | 2 | 3
}

// Password-reset rule checklist (spec §6.4 point 3): length and match gate submission, the digit
// rule is shown live but informational only — same non-blocking precedent as passwordStrength.
export interface PasswordResetRules {
  length: boolean
  digit: boolean
  match: boolean
}
export function passwordResetRules(password: string, confirm: string): PasswordResetRules {
  return {
    length: password.length >= 8,
    digit: /\d/.test(password),
    match: password.length > 0 && password === confirm,
  }
}

// Admin forced password-change rules (spec §6.5) — stricter than the client reset above, and all
// five rules gate submission (no informational-only exception this time).
export interface AdminPasswordRules {
  length: boolean
  upperLower: boolean
  digit: boolean
  different: boolean
  match: boolean
}
export function adminPasswordRules(newPassword: string, tempPassword: string, confirm: string): AdminPasswordRules {
  return {
    length: newPassword.length >= 12,
    upperLower: /[a-z]/.test(newPassword) && /[A-Z]/.test(newPassword),
    digit: /\d/.test(newPassword),
    different: newPassword.length > 0 && newPassword !== tempPassword,
    match: newPassword.length > 0 && newPassword === confirm,
  }
}

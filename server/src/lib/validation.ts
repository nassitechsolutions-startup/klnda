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

export const createAppointmentBodySchema = z.object({
  businessSlug: z.string().default(''),
  serviceId: z.string().default(''),
  date: z.string().default(''),
  time: z.string().default(''),
})
export type CreateAppointmentBody = z.infer<typeof createAppointmentBodySchema>

export const declineAppointmentBodySchema = z.object({
  reason: z.string().default(''),
})
export type DeclineAppointmentBody = z.infer<typeof declineAppointmentBodySchema>

export const proposeAppointmentBodySchema = z.object({
  date: z.string().default(''),
  time: z.string().default(''),
})
export type ProposeAppointmentBody = z.infer<typeof proposeAppointmentBodySchema>

// spec §8.1: name is the only truly required field — duration/price default to 0 rather than
// rejecting the request outright, since the route validates duration/price ranges itself with a
// dedicated code instead of zod's generic one.
export const upsertServiceBodySchema = z.object({
  name: z.string().default(''),
  description: z.string().default(''),
  durationMinutes: z.number().default(0),
  priceXaf: z.number().default(0),
})
export type UpsertServiceBody = z.infer<typeof upsertServiceBodySchema>

// spec §8.3: 7 rows always exist (weekday 0..6) — the route validates each one against the
// business_hours.hours_order CHECK itself rather than letting zod enforce shapes it can't express
// (is_closed OR opensAt < closesAt).
export const hoursBodySchema = z.object({
  hours: z
    .array(
      z.object({
        weekday: z.number().default(-1),
        isClosed: z.boolean().default(false),
        opensAt: z.string().nullable().default(null),
        closesAt: z.string().nullable().default(null),
      }),
    )
    .default([]),
})
export type HoursBody = z.infer<typeof hoursBodySchema>

// spec §8.4: startsOn is the only required field; endsOn defaults to startsOn (a single-day
// closure) when left blank.
export const upsertClosureBodySchema = z.object({
  startsOn: z.string().default(''),
  endsOn: z.string().default(''),
  reason: z.string().default(''),
})
export type UpsertClosureBody = z.infer<typeof upsertClosureBodySchema>

// spec §10.3: only these two plans are purchasable ('trial' is assigned by the server itself,
// never chosen by the caller).
export const activateSubscriptionBodySchema = z.object({
  plan: z.string().default(''),
})
export type ActivateSubscriptionBody = z.infer<typeof activateSubscriptionBodySchema>

export const changePasswordBodySchema = z.object({
  currentPassword: z.string().default(''),
  newPassword: z.string().default(''),
  newPasswordConfirm: z.string().default(''),
})
export type ChangePasswordBody = z.infer<typeof changePasswordBodySchema>

export type FieldErrorCode =
  | 'REQUIRED'
  | 'EMAIL_INVALID'
  | 'PASSWORD_TOO_SHORT'
  | 'PASSWORD_MISMATCH'
  | 'PASSWORD_WEAK'
  | 'CURRENT_PASSWORD_INCORRECT'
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

// spec §6.5: stricter than validatePasswordField above — 12 chars, upper+lower, a digit, and
// different from the password being replaced (mirrors the frontend's adminPasswordRules). All
// four failures collapse to one code because the frontend shows a single "doesn't meet the rules
// below" message either way — the live checklist is what tells the user which rule is unmet.
export function validateStrictPasswordField(newPassword: string, currentPassword: string): FieldErrorCode | undefined {
  if (!newPassword) return 'REQUIRED'
  const meetsRules =
    newPassword.length >= 12 && /[a-z]/.test(newPassword) && /[A-Z]/.test(newPassword) && /\d/.test(newPassword) && newPassword !== currentPassword
  return meetsRules ? undefined : 'PASSWORD_WEAK'
}

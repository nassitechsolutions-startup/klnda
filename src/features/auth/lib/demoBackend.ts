// Frontend-only simulation of the server responses described in docs/klnda-spec.md §6 — there is
// no backend yet (see CLAUDE.md "Backend / Auth"). Mirrors the reference mockup's demo dataset so
// every branch of the flow (existing account, taken email, wrong password, invalid OTP) stays
// exercisable and testable ahead of the real Node/Neon API. Replace this module wholesale once
// that API exists; nothing outside src/features/auth imports it.

// Only this demo account already has a verified phone number (spec §6.3: unverified accounts are
// always routed back through the phone + OTP steps, at signup and at login alike).
const PHONE_VERIFIED_DEMO_EMAILS = ['aicha@klnda.cm']

export function hasVerifiedPhone(email: string): boolean {
  return PHONE_VERIFIED_DEMO_EMAILS.includes(email.trim().toLowerCase())
}

export function isEmailAlreadyTaken(email: string): boolean {
  return /d[ée]j[àa]|used|taken/i.test(email)
}

export function isWrongPassword(password: string): boolean {
  return password === 'wrongpass'
}

export const INVALID_OTP_DEMO_CODE = '000000'

export const DEMO_GOOGLE_EMAIL = 'compte.google@gmail.com'

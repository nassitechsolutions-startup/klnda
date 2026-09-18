// Frontend-only simulation of docs/klnda-spec.md §6.4 until the real API exists (login/signup/
// phone/OTP now call the real API — see lib/authApi.ts — this screen's backend, forgot password,
// isn't built yet). Nothing outside src/features/auth imports this.

// Demo trigger for the "link expired or already used" branch (spec §6.4 point 4).
export const EXPIRED_LINK_DEMO_PASSWORD = 'expiredlink'

export const RESEND_LOCK_SECONDS = 45

// Frontend-only simulation of docs/klnda-spec.md §6.4 until the real API exists — same approach
// as lib/demoBackend.ts for login/signup. Nothing outside src/features/auth imports this.

// Demo trigger for the "link expired or already used" branch (spec §6.4 point 4).
export const EXPIRED_LINK_DEMO_PASSWORD = 'expiredlink'

export const RESEND_LOCK_SECONDS = 45

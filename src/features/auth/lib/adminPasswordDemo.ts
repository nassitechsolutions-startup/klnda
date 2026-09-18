// Frontend-only simulation of docs/klnda-spec.md §6.5 until the real API exists — same approach
// as lib/forgotPasswordDemo.ts (login/signup/phone/OTP now call the real API — see lib/authApi.ts
// — this screen's backend, admin forced password change, isn't built yet). Nothing outside
// src/features/auth imports this. The temporary password would normally be issued by the
// back-office and mailed to the new admin; here it's a fixed demo value so the forced-change
// screen is exercisable end to end.
export const ADMIN_TEMP_PASSWORD_DEMO = 'Klnda-7F2K9Q'

import { API_BASE_URL, apiFetch } from '@/lib/api'

// One thin function per server/src/routes/auth.ts endpoint — no logic here beyond the request
// shape, so AuthPage stays the only place that decides what a response means for the UI.
export function signup(body: {
  fullName: string
  email: string
  password: string
  passwordConfirm: string
  cguAccepted: boolean
  role?: 'client' | 'business_owner'
}) {
  return apiFetch<{ nextStep: 'complete-profile' | 'done' }>('/api/auth/signup', { method: 'POST', body: JSON.stringify(body) })
}

export function login(body: { email: string; password: string }) {
  return apiFetch<{ nextStep: 'change-password' | 'complete-profile' | 'done' }>('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify(body),
  })
}

export function completeProfile(body: { countryCode: string; phone: string }) {
  return apiFetch<{ nextStep: 'otp' }>('/api/auth/complete-profile', { method: 'POST', body: JSON.stringify(body) })
}

export function sendCode() {
  return apiFetch<{ resendAfterSeconds: number; devCode?: string }>('/api/auth/phone/send-code', { method: 'POST' })
}

export function verifyCode(body: { code: string }) {
  return apiFetch<{ nextStep: 'done' }>('/api/auth/phone/verify-code', { method: 'POST', body: JSON.stringify(body) })
}

/** Which third-party sign-ins this deployment offers (server/src/routes/googleAuth.ts). */
export function getProviders() {
  return apiFetch<{ google: boolean }>('/api/auth/providers')
}

/**
 * Where the browser goes to start Google sign-in. A full navigation, not a fetch: the API sets its
 * own cookie and sends the browser on to Google, which sends it back to /connexion?google=…
 */
export function googleStartUrl(intent: 'client' | 'pro', from?: string): string {
  const url = new URL('/api/auth/google/start', API_BASE_URL)
  url.searchParams.set('intent', intent)
  if (from) url.searchParams.set('from', from)
  return url.toString()
}

export function logout() {
  return apiFetch<null>('/api/auth/logout', { method: 'POST' })
}

export function forgotPassword(body: { email: string }) {
  return apiFetch<{ resendAfterSeconds: number; devResetUrl?: string }>('/api/auth/forgot-password', {
    method: 'POST',
    body: JSON.stringify(body),
  })
}

export function resetPassword(body: { token: string; password: string; passwordConfirm: string }) {
  return apiFetch<{ ok: true }>('/api/auth/reset-password', { method: 'POST', body: JSON.stringify(body) })
}

export function changePassword(body: { currentPassword: string; newPassword: string; newPasswordConfirm: string }) {
  return apiFetch<{ ok: true }>('/api/auth/change-password', { method: 'POST', body: JSON.stringify(body) })
}

import { apiFetch } from '@/lib/api'

// One thin function per server/src/routes/auth.ts endpoint — no logic here beyond the request
// shape, so AuthPage stays the only place that decides what a response means for the UI.
export function signup(body: { fullName: string; email: string; password: string; passwordConfirm: string; cguAccepted: boolean }) {
  return apiFetch<{ nextStep: 'complete-profile' }>('/api/auth/signup', { method: 'POST', body: JSON.stringify(body) })
}

export function login(body: { email: string; password: string }) {
  return apiFetch<{ nextStep: 'complete-profile' | 'done' }>('/api/auth/login', { method: 'POST', body: JSON.stringify(body) })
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

export function logout() {
  return apiFetch<null>('/api/auth/logout', { method: 'POST' })
}

import { apiFetch } from './api'

export interface SessionUser {
  id: string
  role: string
  fullName: string
  email: string
  phoneVerifiedAt: string | null
}

export function getMe() {
  return apiFetch<SessionUser>('/api/me')
}

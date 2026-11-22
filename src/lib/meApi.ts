import { apiFetch } from './api'

export interface SessionUser {
  id: string
  role: string
  fullName: string
  email: string
  phoneVerifiedAt: string | null
  /** A suspended client keeps their account but cannot make a new request (§9.5). */
  accountSuspended?: boolean
}

export function getMe() {
  return apiFetch<SessionUser>('/api/me')
}

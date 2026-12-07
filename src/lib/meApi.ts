import { apiFetch } from './api'

export interface SessionUser {
  id: string
  role: string
  fullName: string
  email: string
  phoneVerifiedAt: string | null
  /** A suspended client keeps their account but cannot make a new request (§9.5). */
  accountSuspended?: boolean
  /** Business owners: whether the onboarding was sent. Without it the espace pro has nothing to show. */
  hasBusiness?: boolean
  /** Business owners: their business was banned (§9.7); the espace pro refuses it. */
  businessBanned?: boolean
  /** Admins on a temporary password: the back-office refuses them until it is changed. */
  mustChangePassword?: boolean
}

/**
 * How long one session check may take. A mobile connection that accepts the request and never
 * answers would otherwise leave the page on its spinner forever; past this, the check fails like
 * a lost connection and SessionProvider retries it.
 */
export const ME_TIMEOUT_MS = 15_000

export function getMe() {
  return apiFetch<SessionUser>('/api/me', { signal: AbortSignal.timeout(ME_TIMEOUT_MS) })
}

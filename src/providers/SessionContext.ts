import { createContext } from 'react'
import type { SessionUser } from '@/lib/meApi'

export interface SessionContextValue {
  user: SessionUser | null
  loading: boolean
  /**
   * The session could not be checked (no answer from the server after a few attempts). Not the
   * same as "signed out": a page that needs a session shows a retry, it does not send to login.
   */
  unreachable?: boolean
  refresh: () => Promise<SessionUser | null>
  /** Checks the session again after `unreachable`. */
  retry?: () => Promise<void>
  /** Forgets the session at once, after a logout. */
  signOut?: () => void
}

export const SessionContext = createContext<SessionContextValue | null>(null)

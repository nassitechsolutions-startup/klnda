import { createContext } from 'react'
import type { SessionUser } from '@/lib/meApi'

export interface SessionContextValue {
  user: SessionUser | null
  loading: boolean
  refresh: () => Promise<void>
}

export const SessionContext = createContext<SessionContextValue | null>(null)

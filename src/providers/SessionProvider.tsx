import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { getMe, type SessionUser } from '@/lib/meApi'
import { SessionContext } from './SessionContext'

// Global "am I logged in" state — GET /api/me on mount, and callable again (refresh) right after
// a login/logout so pages don't need a full reload to see the new state. Any failure (including
// a genuine 401) just means "no session"; only pages that actually require one act on that.
export function SessionProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<SessionUser | null>(null)
  const [loading, setLoading] = useState(true)

  const refresh = useCallback(async () => {
    try {
      setUser(await getMe())
    } catch {
      setUser(null)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    refresh()
  }, [refresh])

  return <SessionContext.Provider value={{ user, loading, refresh }}>{children}</SessionContext.Provider>
}

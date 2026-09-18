import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { getMe, type SessionUser } from '@/lib/meApi'
import { SessionContext } from './SessionContext'

// Global "am I logged in" state — GET /api/me on mount, and callable again (refresh) right after
// a login/logout so pages don't need a full reload to see the new state. Any failure (including
// a genuine 401) just means "no session"; only pages that actually require one act on that.
// refresh() returns the fetched user too, so a caller (e.g. AuthPage picking a redirect target
// by role right after login) can use it immediately instead of waiting on the next render.
export function SessionProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<SessionUser | null>(null)
  const [loading, setLoading] = useState(true)

  const refresh = useCallback(async () => {
    try {
      const me = await getMe()
      setUser(me)
      return me
    } catch {
      setUser(null)
      return null
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    refresh()
  }, [refresh])

  return <SessionContext.Provider value={{ user, loading, refresh }}>{children}</SessionContext.Provider>
}

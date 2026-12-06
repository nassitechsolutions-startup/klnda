import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { ApiRequestError } from '@/lib/api'
import { getMe, type SessionUser } from '@/lib/meApi'
import { SessionContext } from './SessionContext'

// Global "am I logged in" state — GET /api/me on mount, and callable again (refresh) right after
// a login/logout so pages don't need a full reload to see the new state. refresh() returns the
// fetched user too, so a caller (e.g. AuthPage picking a redirect target by role right after
// login) can use it immediately instead of waiting on the next render.
//
// Only the server saying so means "no session". A request that never got an answer (a dropped
// mobile connection, a timeout, a server error) is retried a few times; if it still fails, the
// session is reported unreachable rather than absent. Before this, one lost request on a slow 3G
// connection sent a signed-in professional back to the login page as if they had been logged out.

/** Failures that say nothing about the session: the request did not get a real answer. */
const TRANSIENT = new Set(['NETWORK_ERROR', 'INTERNAL_ERROR', 'UNKNOWN_ERROR'])

/** Waits between attempts, in milliseconds (tests pass their own through the prop). */
const SESSION_RETRY_DELAYS_MS = [1000, 2500, 5000]

function isTransient(err: unknown): boolean {
  return err instanceof ApiRequestError && TRANSIENT.has(err.code)
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

export function SessionProvider({ children, retryDelaysMs = SESSION_RETRY_DELAYS_MS }: { children: ReactNode; retryDelaysMs?: number[] }) {
  const [user, setUser] = useState<SessionUser | null>(null)
  const [loading, setLoading] = useState(true)
  const [unreachable, setUnreachable] = useState(false)

  const refresh = useCallback(async () => {
    for (let attempt = 0; ; attempt++) {
      try {
        const me = await getMe()
        setUser(me)
        setUnreachable(false)
        setLoading(false)
        return me
      } catch (err) {
        if (isTransient(err) && attempt < retryDelaysMs.length) {
          await wait(retryDelaysMs[attempt] ?? 0)
          continue
        }
        // Out of retries on a transient failure: keep whatever we knew, and say so.
        if (isTransient(err)) {
          setUnreachable(true)
          setLoading(false)
          return null
        }
        setUser(null)
        setUnreachable(false)
        setLoading(false)
        return null
      }
    }
  }, [retryDelaysMs])

  const retry = useCallback(async () => {
    setUnreachable(false)
    setLoading(true)
    await refresh()
  }, [refresh])

  useEffect(() => {
    void refresh()
  }, [refresh])

  return <SessionContext.Provider value={{ user, loading, unreachable, refresh, retry }}>{children}</SessionContext.Provider>
}

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { ApiRequestError } from '@/lib/api'
import { getMe, type SessionUser } from '@/lib/meApi'
import { SessionContext } from './SessionContext'

// Global "am I logged in" state — GET /api/me on mount, and callable again (refresh) right after
// a login so pages don't need a full reload to see the new state. refresh() returns the fetched
// user too, so a caller (e.g. AuthPage picking a redirect target by role right after login) can
// use it immediately instead of waiting on the next render.
//
// Only the server saying UNAUTHENTICATED means "no session". Any other failure (no answer, a
// timeout, a 5xx, a rate limit, a refusal at the edge) says nothing about the session: it is
// retried a few times and, if it still fails, the session is reported unreachable rather than
// absent. Before this, one lost request on a slow 3G connection sent a signed-in professional back
// to the login page as if they had been logged out.
//
// Logging out does not go through refresh(): signOut() clears the user at once, so a flaky
// connection can never leave the previous account on screen after the person asked to leave.

/** Waits between attempts, in milliseconds (tests pass their own through the prop). */
const SESSION_RETRY_DELAYS_MS = [1000, 2500, 5000]

function isSignedOut(err: unknown): boolean {
  return err instanceof ApiRequestError && err.code === 'UNAUTHENTICATED'
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

export function SessionProvider({ children, retryDelaysMs = SESSION_RETRY_DELAYS_MS }: { children: ReactNode; retryDelaysMs?: number[] }) {
  const [user, setUser] = useState<SessionUser | null>(null)
  const [loading, setLoading] = useState(true)
  const [unreachable, setUnreachable] = useState(false)
  // Each refresh (and each sign-out) takes a number; only the latest one may write the state. A
  // slow first check still retrying must not overwrite the session a login has just opened.
  const generation = useRef(0)

  const refresh = useCallback(async () => {
    const mine = ++generation.current
    for (let attempt = 0; ; attempt++) {
      try {
        const me = await getMe()
        if (mine !== generation.current) return me
        setUser(me)
        setUnreachable(false)
        setLoading(false)
        return me
      } catch (err) {
        if (mine !== generation.current) return null
        if (isSignedOut(err)) {
          setUser(null)
          setUnreachable(false)
          setLoading(false)
          return null
        }
        if (attempt < retryDelaysMs.length) {
          await wait(retryDelaysMs[attempt] ?? 0)
          if (mine !== generation.current) return null
          continue
        }
        // Out of retries without a real answer: keep whatever we knew, and say so.
        setUnreachable(true)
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

  const signOut = useCallback(() => {
    generation.current++
    setUser(null)
    setUnreachable(false)
    setLoading(false)
  }, [])

  useEffect(() => {
    void refresh()
  }, [refresh])

  return <SessionContext.Provider value={{ user, loading, unreachable, refresh, retry, signOut }}>{children}</SessionContext.Provider>
}

import { useEffect, useRef } from 'react'
import { useLocation } from 'react-router-dom'
import { CURRENT_BUILD, fetchPublishedBuild, isOutdated, VERSION_CHECK_INTERVAL_MS } from '../lib/appVersion'

interface Options {
  current?: string
  fetchBuild?: () => Promise<string | null>
  reload?: () => void
}

/**
 * Reloads the page at the next change of page once a newer build has been published.
 *
 * Never in the middle of a screen: a form being filled is not lost. The check runs when the tab
 * comes back to the foreground, at each change of page and every five minutes, at most once a
 * minute; once it finds a newer build, the following change of page loads the new code instead of
 * the old.
 */
export function useReloadOnNewVersion(options: Options = {}) {
  const { pathname } = useLocation()
  // Kept in a ref: the options are new objects on every render and must not restart anything.
  const settings = useRef(options)
  settings.current = options
  const outdated = useRef(false)
  const lastCheck = useRef(Date.now())
  const previousPath = useRef(pathname)

  const check = useRef(() => {
    const current = settings.current.current ?? CURRENT_BUILD
    if (current === 'dev' || outdated.current) return
    if (Date.now() - lastCheck.current < VERSION_CHECK_INTERVAL_MS) return
    lastCheck.current = Date.now()
    void (settings.current.fetchBuild ?? fetchPublishedBuild)().then((published) => {
      if (isOutdated(current, published)) outdated.current = true
    })
  })

  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === 'visible') check.current()
    }
    document.addEventListener('visibilitychange', onVisible)
    const timer = setInterval(() => check.current(), VERSION_CHECK_INTERVAL_MS * 5)
    return () => {
      document.removeEventListener('visibilitychange', onVisible)
      clearInterval(timer)
    }
  }, [])

  useEffect(() => {
    if (pathname === previousPath.current) return
    previousPath.current = pathname
    // The address already shows the new page: reloading now loads it with the new code.
    if (outdated.current) {
      ;(settings.current.reload ?? (() => window.location.reload()))()
      return
    }
    check.current()
  }, [pathname])
}

import { useEffect, useState, type ReactNode } from 'react'
import { useLocation } from 'react-router-dom'
import { getPublicSettings, type PublicSettings } from '@/lib/settingsApi'
import { MaintenancePage } from './MaintenancePage'

/**
 * Routes that stay reachable while the platform is in maintenance (klnda-spec.md §13.4): the
 * back-office, because an admin has to be able to turn maintenance back off, and with it the
 * forced password change that stands in front of the back-office on an admin's first login.
 * Everything else, client and professional alike, sees the maintenance page.
 */
const ALWAYS_REACHABLE_PREFIXES = ['/admin'] as const

function isAlwaysReachable(pathname: string): boolean {
  return ALWAYS_REACHABLE_PREFIXES.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`))
}

/**
 * Reads the public platform status and, in maintenance, replaces the whole app with the notice.
 *
 * Two deliberate choices, both about what happens while the answer is in flight or never comes.
 *
 * The app renders **immediately** and only swaps to the notice once the status arrives. Holding
 * first paint behind a network round trip would put a blank screen in front of every visitor on
 * every page load to serve a state that is rare by definition. The cost is a brief flash of the
 * real app at the start of a maintenance window, which is the better trade.
 *
 * The call **fails open**: a flaky network or an API outage leaves the app rendered, never the
 * maintenance page. A failed status check that took the whole site down would turn a small
 * incident into a total one.
 */
export function MaintenanceGate({ children }: { children: ReactNode }) {
  const { pathname } = useLocation()
  const [settings, setSettings] = useState<PublicSettings | null>(null)

  useEffect(() => {
    let cancelled = false
    getPublicSettings()
      .then((value) => {
        if (!cancelled) setSettings(value)
      })
      .catch(() => {
        // Fail open — see the note above. Deliberately swallowed: there is no action to offer a
        // user here, and the app stays usable either way.
      })
    return () => {
      cancelled = true
    }
  }, [])

  if (settings?.platformStatus === 'maintenance' && !isAlwaysReachable(pathname)) {
    return <MaintenancePage message={settings.maintenanceMessage} eta={settings.maintenanceEta} contactEmail={settings.contact?.email} />
  }

  return children
}

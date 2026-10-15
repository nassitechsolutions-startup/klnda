import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { fetchPublicSettings, type PublicSettings } from '@/lib/settingsApi'
import { PublicSettingsContext } from './PublicSettingsContext'

/**
 * One read of GET /api/settings/public for the whole app.
 *
 * Held at the provider level rather than fetched per page because several unrelated surfaces need
 * the same row — the landing page's pricing band, the pricing page, the contact page's phone and
 * address, the maintenance banner — and three pages each fetching it would mean three requests
 * showing three moments in time. The admin saving a new price applies immediately (§10.4), so the
 * value is read at load, not baked into the build.
 *
 * A failure is not fatal to the app: pages that need a price say so locally. That is why `failed`
 * is exposed instead of throwing.
 */
export function PublicSettingsProvider({ children }: { children: ReactNode }) {
  const [settings, setSettings] = useState<PublicSettings | null>(null)
  const [loading, setLoading] = useState(true)
  const [failed, setFailed] = useState(false)

  const reload = useCallback(async () => {
    setLoading(true)
    try {
      setSettings(await fetchPublicSettings())
      setFailed(false)
    } catch {
      // Deliberately keeps whatever was read before: a transient failure on a later reload should
      // not blank out a price that is already on screen and still correct.
      setFailed(true)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    reload()
  }, [reload])

  return <PublicSettingsContext.Provider value={{ settings, loading, failed, reload }}>{children}</PublicSettingsContext.Provider>
}

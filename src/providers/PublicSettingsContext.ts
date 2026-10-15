import { createContext } from 'react'
import type { PublicSettings } from '@/lib/settingsApi'

export interface PublicSettingsContextValue {
  settings: PublicSettings | null
  loading: boolean
  /**
   * True when the request failed, as distinct from `settings === null` while still loading.
   *
   * A page showing a price has to tell these apart: a skeleton is right while loading and wrong
   * once the call has failed, where the honest thing is to say the price could not be read rather
   * than to spin forever or invent a number.
   */
  failed: boolean
  reload: () => Promise<void>
}

export const PublicSettingsContext = createContext<PublicSettingsContextValue | null>(null)

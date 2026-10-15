import { useContext } from 'react'
import { PublicSettingsContext } from '../providers/PublicSettingsContext'

export function usePublicSettings() {
  const ctx = useContext(PublicSettingsContext)
  if (!ctx) throw new Error('usePublicSettings must be used within a PublicSettingsProvider')
  return ctx
}

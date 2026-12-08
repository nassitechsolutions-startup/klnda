import type { IconName } from '@/components/Icon'
import type { SocialNetwork } from './settingsApi'

/** The icon of each network the footer can link to (components/brandIcons.tsx). */
export const SOCIAL_ICONS: Record<SocialNetwork, IconName> = {
  facebook: 'facebook',
  instagram: 'instagram',
  tiktok: 'tiktok',
  linkedin: 'linkedin',
  youtube: 'youtube',
  x: 'x-logo',
  whatsapp: 'whatsapp',
}

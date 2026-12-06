import { useContext } from 'react'
import { useTranslation } from 'react-i18next'
import { SessionContext } from '@/providers/SessionContext'
import { spaceHome } from '@/lib/spaceHome'

/**
 * "Connexion" for a visitor, "Mon espace" for someone already signed in: the public pages used to
 * offer a signed-in user to log in again. Works outside a SessionProvider too (as a visitor).
 */
export function useAccountLink(): { href: string; label: string; signedIn: boolean } {
  const { t } = useTranslation()
  const session = useContext(SessionContext)
  const user = session?.user
  return user
    ? { href: spaceHome(user.role), label: t('nav.mySpace'), signedIn: true }
    : { href: '/connexion', label: t('nav.login'), signedIn: false }
}

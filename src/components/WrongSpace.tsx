import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { Logo } from '@/components/Logo'
import { Button } from '@/components/ui/button'
import { useLogout } from '@/hooks/useLogout'
import { useSession } from '@/hooks/useSession'
import { spaceHome, type Space } from '@/lib/spaceHome'

const MESSAGE_KEY: Record<Space, string> = {
  client: 'client.unauthorized',
  pro: 'pro.unauthorized',
  onboarding: 'onboarding.unauthorized',
  admin: 'admin.unauthorized',
}

/**
 * Signed in with an account that does not belong here (a client on the espace pro, say): says
 * which account it is and offers the two ways out, rather than a sentence and nothing else.
 */
export function WrongSpace({ space, reason }: { space: Space; reason?: 'businessBanned' }) {
  const { t } = useTranslation()
  const session = useSession()
  const { logout, failed, pending } = useLogout()
  const user = session.user

  return (
    <div className="grid min-h-screen place-items-center bg-surface-page px-6">
      <div role="alert" className="flex max-w-sm flex-col items-center gap-4 text-center">
        <Logo size={34} withWordmark={false} />
        <p className="font-display text-h3 font-semibold text-ink-strong">{t(reason === 'businessBanned' ? 'nav.businessBanned' : MESSAGE_KEY[space])}</p>
        {reason === 'businessBanned' && <p className="text-body-sm text-ink-muted">{t('nav.businessBannedBody')}</p>}
        {user && <p className="text-body-sm text-ink-muted">{t('nav.signedInAs', { email: user.email })}</p>}
        <div className="flex w-full flex-col gap-2.5">
          {reason === 'businessBanned' ? (
            <Button asChild>
              <Link to="/contact">{t('nav.contactSupport')}</Link>
            </Button>
          ) : (
            <Button asChild>
              <Link to={spaceHome(user)}>{t('nav.goToMySpace')}</Link>
            </Button>
          )}
          <Button variant="outline" disabled={pending} onClick={() => void logout()}>
            {t('nav.switchAccount')}
          </Button>
          {failed && <p className="text-body-sm text-status-danger-fg">{t('nav.logoutFailed')}</p>}
        </div>
      </div>
    </div>
  )
}

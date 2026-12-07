import { useTranslation } from 'react-i18next'
import { Link, useNavigate } from 'react-router-dom'
import { Logo } from '@/components/Logo'
import { Button } from '@/components/ui/button'
import * as authApi from '@/features/auth/lib/authApi'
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
export function WrongSpace({ space }: { space: Space }) {
  const { t } = useTranslation()
  const session = useSession()
  const navigate = useNavigate()
  const user = session.user

  async function switchAccount() {
    await authApi.logout().catch(() => undefined)
    session.signOut?.()
    navigate('/connexion')
  }

  return (
    <div className="grid min-h-screen place-items-center bg-surface-page px-6">
      <div role="alert" className="flex max-w-sm flex-col items-center gap-4 text-center">
        <Logo size={34} withWordmark={false} />
        <p className="font-display text-h3 font-semibold text-ink-strong">{t(MESSAGE_KEY[space])}</p>
        {user && <p className="text-body-sm text-ink-muted">{t('nav.signedInAs', { email: user.email })}</p>}
        <div className="flex w-full flex-col gap-2.5">
          <Button asChild>
            <Link to={spaceHome(user)}>{t('nav.goToMySpace')}</Link>
          </Button>
          <Button variant="outline" onClick={() => void switchAccount()}>
            {t('nav.switchAccount')}
          </Button>
        </div>
      </div>
    </div>
  )
}

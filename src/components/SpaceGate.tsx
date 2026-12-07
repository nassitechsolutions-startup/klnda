import type { ReactNode } from 'react'
import { Navigate } from 'react-router-dom'
import { PageLoading } from '@/components/PageLoading'
import { WrongSpace } from '@/components/WrongSpace'
import type { SessionContextValue } from '@/providers/SessionContext'
import { canEnter, PASSWORD_CHANGE_PATH, spaceHome, type Space } from '@/lib/spaceHome'

/**
 * What a page of a given space shows before its own content: the loading screen, the login page,
 * the person's own space, or nothing (null) when the account may be here. One rule for every
 * protected page (lib/spaceHome.ts), instead of thirteen copies that each answered a wrong
 * account with a dead-end sentence.
 *
 * Navigation only: the API refuses every call from the wrong account whatever is shown here.
 */
export function spaceGate(space: Space, session: SessionContextValue, pathname: string): ReactNode | null {
  // Unreachable is not signed out: wait or retry, never send to the login page on a lost request.
  if (session.loading || session.unreachable) return <PageLoading />
  if (!session.user) return <Navigate to="/connexion" state={{ from: pathname }} replace />
  // An admin on a temporary password: only the change page works (the API refuses the rest).
  if (space === 'admin' && session.user.mustChangePassword && pathname.toLowerCase() !== PASSWORD_CHANGE_PATH) {
    return <Navigate to={PASSWORD_CHANGE_PATH} replace />
  }
  // A banned business: neither the espace pro nor the onboarding can serve it; say so.
  if (session.user.role === 'business_owner' && session.user.businessBanned && (space === 'pro' || space === 'onboarding')) {
    return <WrongSpace space={space} reason="businessBanned" />
  }
  if (canEnter(session.user, space)) return null
  // A business owner between the onboarding and the espace pro goes where they belong at once.
  if (session.user.role === 'business_owner' && (space === 'pro' || space === 'onboarding')) {
    return <Navigate to={spaceHome(session.user)} replace />
  }
  return <WrongSpace space={space} />
}

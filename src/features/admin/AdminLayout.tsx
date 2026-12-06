import { useEffect, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router-dom'
import type { IconName } from '@/components/Icon'
import { SpaceLayout } from '@/components/SpaceLayout'
import * as authApi from '@/features/auth/lib/authApi'
import { useSession } from '@/hooks/useSession'
import * as adminBusinessesApi from './lib/adminBusinessesApi'
import * as adminSubscriptionsApi from './lib/adminSubscriptionsApi'

// Paramètres has no screen yet, so the sidebar only lists what actually exists rather than
// linking to a page that doesn't.
const NAV_ITEMS: { to: string; icon: IconName; labelKey: string }[] = [
  { to: '/admin/vue-ensemble', icon: 'layout-dashboard', labelKey: 'admin.navOverview' },
  { to: '/admin/entreprises', icon: 'building-2', labelKey: 'admin.navBiz' },
  { to: '/admin/abonnements', icon: 'credit-card', labelKey: 'admin.navSubs' },
  { to: '/admin/moderation', icon: 'shield-alert', labelKey: 'admin.navMod' },
  { to: '/admin/parametres', icon: 'sliders-horizontal', labelKey: 'admin.navSet' },
]

export function AdminLayout({ children }: { children: ReactNode }) {
  const { t } = useTranslation()
  const session = useSession()
  const navigate = useNavigate()
  const [pendingKycCount, setPendingKycCount] = useState(0)
  const [impayeCount, setImpayeCount] = useState(0)

  useEffect(() => {
    if (session.user?.role !== 'admin' && session.user?.role !== 'superadmin') return
    adminBusinessesApi
      .getBusinesses({ status: 'ATTENTE' })
      .then((res) => setPendingKycCount(res.counts.ATTENTE))
      .catch(() => undefined)
    adminSubscriptionsApi
      .getSubscriptions('IMPAYE')
      .then((res) => setImpayeCount(res.counts.IMPAYE ?? 0))
      .catch(() => undefined)
  }, [session.user?.role])

  async function handleLogout() {
    await authApi.logout().catch(() => undefined)
    // Cleared here, not re-read from the server: on a flaky connection a re-read could keep the
    // previous account on screen after the person asked to leave.
    session.signOut?.()
    navigate('/connexion')
  }

  return (
    <SpaceLayout
      badge={t('admin.badge')}
      navTour="admin-nav"
      navItems={NAV_ITEMS.map((item) => ({
        to: item.to,
        icon: item.icon,
        label: t(item.labelKey),
        count: item.to === '/admin/entreprises' ? pendingKycCount : item.to === '/admin/abonnements' ? impayeCount : 0,
      }))}
      footerLink={{ to: '/admin/changement-mot-de-passe', icon: 'key-round', label: t('admin.changePwd') }}
      userName={session.user?.fullName ?? ''}
      logoutLabel={t('admin.logout')}
      onLogout={() => void handleLogout()}
    >
      {children}
    </SpaceLayout>
  )
}

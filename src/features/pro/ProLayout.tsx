import { useEffect, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router-dom'
import type { IconName } from '@/components/Icon'
import { SpaceLayout } from '@/components/SpaceLayout'
import * as authApi from '@/features/auth/lib/authApi'
import { useSession } from '@/hooks/useSession'
import { KycBanner } from './components/KycBanner'
import * as proApi from './lib/proApi'
import type { ProVerificationStatus } from './lib/proApi'
import { showsKycBanner } from './lib/verificationStatus'

// The six sections of `Pro - Tech.dc.html`, in the mockup's own order. The sidebar only lists
// destinations that exist, rather than linking to pages that don't.
const NAV_ITEMS: { to: string; icon: IconName; labelKey: string }[] = [
  { to: '/pro/vue-ensemble', icon: 'layout-dashboard', labelKey: 'pro.navOverview' },
  { to: '/pro/demandes', icon: 'inbox', labelKey: 'pro.navRequests' },
  { to: '/pro/services', icon: 'sparkles', labelKey: 'pro.navServices' },
  { to: '/pro/horaires', icon: 'calendar-days', labelKey: 'pro.navSchedule' },
  { to: '/pro/profil', icon: 'store', labelKey: 'pro.navProfile' },
  { to: '/pro/abonnement', icon: 'credit-card', labelKey: 'pro.navSubscription' },
]

export function ProLayout({ children }: { children: ReactNode }) {
  const { t } = useTranslation()
  const session = useSession()
  const navigate = useNavigate()
  const [kycStatus, setKycStatus] = useState<ProVerificationStatus | null>(null)

  // Read once per pro screen so the banner is never stale after an admin decision. Failures are
  // swallowed: a banner that cannot load must not block the page it sits above.
  useEffect(() => {
    if (session.user?.role !== 'business_owner') return
    let cancelled = false
    proApi
      .getVerification()
      .then((verification) => {
        if (!cancelled) setKycStatus(verification.status)
      })
      .catch(() => undefined)
    return () => {
      cancelled = true
    }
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
      badge={t('pro.badge')}
      navTour="pro-nav"
      navItems={NAV_ITEMS.map((item) => ({ to: item.to, icon: item.icon, label: t(item.labelKey) }))}
      footerLink={{ to: '/aide-entreprises', icon: 'life-buoy', label: t('pro.helpLink'), tour: 'pro-help' }}
      userName={session.user?.fullName ?? ''}
      logoutLabel={t('pro.logout')}
      onLogout={() => void handleLogout()}
    >
      {kycStatus && showsKycBanner(kycStatus) && <KycBanner status={kycStatus} />}
      {children}
    </SpaceLayout>
  )
}

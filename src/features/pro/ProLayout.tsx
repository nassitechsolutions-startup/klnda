import { useEffect, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, NavLink, useNavigate } from 'react-router-dom'
import { Avatar } from '@/components/ui/avatar'
import { Icon, type IconName } from '@/components/Icon'
import { Logo } from '@/components/Logo'
import * as authApi from '@/features/auth/lib/authApi'
import { useSession } from '@/hooks/useSession'
import { useTheme } from '@/hooks/useTheme'
import { cn } from '@/lib/utils'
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
  const { t, i18n } = useTranslation()
  const { theme, toggleTheme } = useTheme()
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
    await session.refresh()
    navigate('/connexion')
  }

  return (
    <div className="flex min-h-screen bg-surface-sunken">
      <aside className="hidden w-64 flex-none flex-col border-r border-border-subtle bg-surface-page lg:flex">
        <div className="flex items-center gap-2.5 border-b border-border-subtle px-5 py-5">
          <Logo size={26} />
          <span className="rounded-pill bg-surface-brand-soft px-2.5 py-1 font-mono text-caption font-medium tracking-widest text-rose-500 uppercase">
            {t('pro.badge')}
          </span>
        </div>
        <nav data-tour="pro-nav" className="flex flex-col gap-1 p-3">
          {NAV_ITEMS.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              className={({ isActive }) =>
                cn(
                  'flex items-center gap-3 rounded-md px-3.5 py-2.5 text-body-sm font-semibold',
                  isActive ? 'bg-surface-brand-soft text-rose-600' : 'text-ink-muted hover:bg-surface-sunken hover:text-ink-strong',
                )
              }
            >
              <Icon name={item.icon} size={17} />
              {t(item.labelKey)}
            </NavLink>
          ))}
        </nav>
        <div className="flex-1" />
        <Link
          to="/aide-entreprises"
          data-tour="pro-help"
          className="mx-3 mb-4 flex items-center gap-3 rounded-md px-3.5 py-2.5 text-body-sm font-semibold text-ink-muted hover:bg-surface-sunken hover:text-ink-strong"
        >
          <Icon name="life-buoy" size={17} />
          {t('pro.helpLink')}
        </Link>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex items-center justify-between gap-4 border-b border-border-subtle bg-surface-page/85 px-6 py-3.5 backdrop-blur">
          <div className="flex items-center gap-2.5 lg:hidden">
            <Logo size={22} />
          </div>
          <div className="ml-auto flex items-center gap-2.5">
            <div className="flex overflow-hidden rounded-md border border-border-subtle font-mono text-caption font-medium">
              <button
                type="button"
                onClick={() => i18n.changeLanguage('fr')}
                className={cn('px-2.5 py-1.5', i18n.language === 'fr' ? 'bg-rose-500 text-white' : 'text-ink-muted')}
              >
                FR
              </button>
              <button
                type="button"
                onClick={() => i18n.changeLanguage('en')}
                className={cn('px-2.5 py-1.5', i18n.language === 'en' ? 'bg-rose-500 text-white' : 'text-ink-muted')}
              >
                EN
              </button>
            </div>
            <button
              type="button"
              onClick={toggleTheme}
              aria-label="Theme"
              className="grid size-9 place-items-center rounded-md border border-border-subtle text-ink-muted transition-colors hover:border-rose-500 hover:text-rose-500"
            >
              <Icon name={theme === 'dark' ? 'sun' : 'moon'} size={17} />
            </button>
            <div className="flex items-center gap-2.5 border-l border-border-subtle pl-3">
              <Avatar name={session.user?.fullName ?? ''} size={30} />
              <span className="hidden text-body-sm font-semibold text-ink-strong sm:inline">{session.user?.fullName}</span>
              <button
                type="button"
                onClick={handleLogout}
                aria-label={t('pro.logout')}
                className="grid size-9 place-items-center rounded-md text-ink-muted transition-colors hover:text-rose-500"
              >
                <Icon name="log-out" size={17} />
              </button>
            </div>
          </div>
        </header>

        <main className="flex-1 px-6 py-6">
          {kycStatus && showsKycBanner(kycStatus) && <KycBanner status={kycStatus} />}
          {children}
        </main>
      </div>
    </div>
  )
}

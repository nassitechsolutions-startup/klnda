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
  const { t, i18n } = useTranslation()
  const { theme, toggleTheme } = useTheme()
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
    await session.refresh()
    navigate('/connexion')
  }

  return (
    <div className="flex min-h-screen bg-surface-sunken">
      <aside className="hidden w-64 flex-none flex-col border-r border-border-subtle bg-surface-page lg:flex">
        <div className="flex items-center gap-2.5 border-b border-border-subtle px-5 py-5">
          <Logo size={26} />
          <span className="rounded-pill bg-surface-brand-soft px-2.5 py-1 font-mono text-caption font-medium tracking-widest text-rose-500 uppercase">
            {t('admin.badge')}
          </span>
        </div>
        <nav data-tour="admin-nav" className="flex flex-col gap-1 p-3">
          {NAV_ITEMS.map((item) => {
            const badge = item.to === '/admin/entreprises' ? pendingKycCount : item.to === '/admin/abonnements' ? impayeCount : 0
            return (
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
                <span className="flex-1">{t(item.labelKey)}</span>
                {badge > 0 && (
                  <span className="grid min-w-5.5 place-items-center rounded-pill bg-rose-500 px-1.5 py-0.5 font-mono text-caption font-semibold text-white">
                    {badge}
                  </span>
                )}
              </NavLink>
            )
          })}
        </nav>
        <div className="flex-1" />
        <Link
          to="/admin/changement-mot-de-passe"
          className="mx-3 mb-4 flex items-center gap-3 rounded-md px-3.5 py-2.5 text-body-sm font-semibold text-ink-muted hover:bg-surface-sunken hover:text-ink-strong"
        >
          <Icon name="key-round" size={17} />
          {t('admin.changePwd')}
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
                aria-label={t('admin.logout')}
                className="grid size-9 place-items-center rounded-md text-ink-muted transition-colors hover:text-rose-500"
              >
                <Icon name="log-out" size={17} />
              </button>
            </div>
          </div>
        </header>

        <main className="flex-1 px-6 py-6">{children}</main>
      </div>
    </div>
  )
}

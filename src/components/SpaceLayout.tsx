import { useEffect, useState, type ReactNode } from 'react'
import { Dialog as DialogPrimitive } from 'radix-ui'
import { useTranslation } from 'react-i18next'
import { Link, NavLink, useLocation } from 'react-router-dom'
import { Avatar } from '@/components/ui/avatar'
import { Icon, type IconName } from '@/components/Icon'
import { LanguageSwitch } from '@/components/LanguageSwitch'
import { Logo } from '@/components/Logo'
import { NotificationBell } from '@/components/NotificationBell'
import { useMediaQuery } from '@/hooks/useMediaQuery'
import { ThemeToggle } from '@/components/ThemeToggle'
import { cn } from '@/lib/utils'

export interface SpaceNavItem {
  to: string
  icon: IconName
  label: string
  /** A count shown next to the label (pending requests, unpaid subscriptions); hidden at 0. */
  count?: number
}

export interface SpaceLink {
  to: string
  icon: IconName
  label: string
  tour?: string
}

/**
 * The frame shared by the pro and back-office spaces.
 *
 * On a computer: the side menu on the left, preferences and the account in the top bar.
 * On a phone or a tablet the side menu has no room, so the top bar holds only the logo, the
 * current page and a menu button; the menu opens as a drawer holding every destination, the
 * preferences and the logout. Before this, the side menu was simply hidden below 1024 px and
 * nothing replaced it: on a phone a professional could not leave the page they landed on.
 */
export function SpaceLayout({
  badge,
  navItems,
  navTour,
  footerLink,
  userName,
  logoutLabel,
  onLogout,
  logoutFailed,
  children,
}: {
  badge: string
  navItems: SpaceNavItem[]
  /** data-tour anchor of the menu, so the guided tour can point at it on any screen size. */
  navTour: string
  footerLink?: SpaceLink
  userName: string
  logoutLabel: string
  onLogout: () => void
  /** The last logout was not confirmed by the server: the person is still signed in. */
  logoutFailed?: boolean
  children: ReactNode
}) {
  const { t } = useTranslation()
  const { pathname } = useLocation()
  const [menuOpen, setMenuOpen] = useState(false)
  // One bell, in whichever bar is shown: two mounted (one hidden by CSS) asked twice as often and
  // could disagree.
  const wide = useMediaQuery('(min-width: 1024px)')
  const current = navItems.find((item) => pathname.startsWith(item.to))
  const pendingTotal = navItems.reduce((sum, item) => sum + (item.count ?? 0), 0)

  // A destination chosen in the drawer closes it.
  useEffect(() => setMenuOpen(false), [pathname])

  function navList(onPhone: boolean) {
    return navItems.map((item) => (
      <NavLink
        key={item.to}
        to={item.to}
        // Tapping the page already shown changes no path, so the effect below would not close it.
        onClick={onPhone ? () => setMenuOpen(false) : undefined}
        className={({ isActive }) =>
          cn(
            'flex items-center gap-3 rounded-md px-3.5 font-semibold',
            onPhone ? 'min-h-12 text-body' : 'py-2.5 text-body-sm',
            isActive ? 'bg-surface-brand-soft text-rose-600' : 'text-ink-muted hover:bg-surface-sunken hover:text-ink-strong',
          )
        }
      >
        <Icon name={item.icon} size={onPhone ? 19 : 17} />
        <span className="flex-1">{item.label}</span>
        {(item.count ?? 0) > 0 && (
          <span className="grid min-w-5.5 place-items-center rounded-pill bg-rose-500 px-1.5 py-0.5 font-mono text-caption font-semibold text-white">
            {item.count}
          </span>
        )}
      </NavLink>
    ))
  }

  return (
    <div className="flex min-h-screen bg-surface-sunken">
      <aside className="sticky top-0 hidden h-screen w-64 flex-none flex-col border-r border-border-subtle bg-surface-page lg:flex">
        <div className="flex items-center gap-2.5 border-b border-border-subtle px-5 py-5">
          <Logo size={26} />
          <span className="rounded-pill bg-surface-brand-soft px-2.5 py-1 font-mono text-caption font-medium tracking-widest text-rose-500 uppercase">
            {badge}
          </span>
        </div>
        <nav data-tour={navTour} className="flex flex-col gap-1 p-3">
          {navList(false)}
        </nav>
        <div className="flex-1" />
        {footerLink && (
          <Link
            to={footerLink.to}
            data-tour={footerLink.tour}
            className="mx-3 mb-4 flex items-center gap-3 rounded-md px-3.5 py-2.5 text-body-sm font-semibold text-ink-muted hover:bg-surface-sunken hover:text-ink-strong"
          >
            <Icon name={footerLink.icon} size={17} />
            {footerLink.label}
          </Link>
        )}
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 border-b border-border-subtle bg-surface-page/90 backdrop-blur">
          {/* Phone and tablet bar */}
          <div className="flex h-14 items-center gap-3 px-4 sm:px-6 lg:hidden">
            <Link to={navItems[0]?.to ?? '/'} aria-label="klnda" className="flex-none">
              <Logo size={26} withWordmark={false} />
            </Link>
            <span className="min-w-0 flex-1 truncate font-display text-body font-semibold text-ink-strong">{current?.label ?? badge}</span>
            {!wide && <NotificationBell />}
            <DialogPrimitive.Root open={menuOpen} onOpenChange={setMenuOpen}>
              <DialogPrimitive.Trigger
                data-tour={navTour}
                aria-label={t('nav.menu')}
                className="relative grid size-11 flex-none place-items-center rounded-md border border-border-subtle text-ink-strong"
              >
                <Icon name="menu" size={20} />
                {pendingTotal > 0 && <span className="absolute top-2 right-2 size-2 rounded-pill bg-rose-500" aria-hidden="true" />}
              </DialogPrimitive.Trigger>
              <DialogPrimitive.Portal>
                <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-surface-overlay backdrop-blur-sm" />
                <DialogPrimitive.Content className="drawer-in fixed inset-y-0 right-0 z-50 flex w-[min(20rem,88vw)] flex-col overflow-y-auto bg-surface-page shadow-xl outline-none">
                  <div className="flex items-center justify-between gap-3 border-b border-border-subtle px-4 py-3">
                    <DialogPrimitive.Title className="flex items-center gap-2.5">
                      <Logo size={22} />
                      <span className="rounded-pill bg-surface-brand-soft px-2.5 py-1 font-mono text-caption font-medium tracking-widest text-rose-500 uppercase">
                        {badge}
                      </span>
                    </DialogPrimitive.Title>
                    <DialogPrimitive.Close aria-label={t('nav.closeMenu')} className="grid size-11 place-items-center rounded-md text-ink-muted">
                      <Icon name="x" size={20} />
                    </DialogPrimitive.Close>
                  </div>
                  <DialogPrimitive.Description className="sr-only">{t('nav.menu')}</DialogPrimitive.Description>
                  <nav className="flex flex-col gap-1 p-3">{navList(true)}</nav>
                  {footerLink && (
                    <Link
                      to={footerLink.to}
                      onClick={() => setMenuOpen(false)}
                      className="mx-3 flex min-h-12 items-center gap-3 rounded-md px-3.5 text-body font-semibold text-ink-muted hover:bg-surface-sunken"
                    >
                      <Icon name={footerLink.icon} size={19} />
                      {footerLink.label}
                    </Link>
                  )}
                  <div className="flex-1" />
                  <div className="border-t border-border-subtle p-4">
                    <div className="font-mono text-caption tracking-widest text-ink-subtle uppercase">{t('nav.preferences')}</div>
                    <div className="mt-3 flex items-center gap-2.5">
                      <LanguageSwitch />
                      <ThemeToggle />
                    </div>
                  </div>
                  <div className="flex items-center gap-3 border-t border-border-subtle p-4">
                    <Avatar name={userName} size={36} />
                    <span className="min-w-0 flex-1 truncate text-body-sm font-semibold text-ink-strong">{userName}</span>
                    <button
                      type="button"
                      onClick={onLogout}
                      className="flex h-11 items-center gap-2 rounded-md border border-border-subtle px-3.5 text-body-sm font-semibold text-ink-strong hover:border-rose-500 hover:text-rose-500"
                    >
                      <Icon name="log-out" size={16} />
                      {logoutLabel}
                    </button>
                  </div>
                </DialogPrimitive.Content>
              </DialogPrimitive.Portal>
            </DialogPrimitive.Root>
          </div>

          {/* Computer bar */}
          <div className="hidden items-center justify-end gap-2.5 px-6 py-3 lg:flex">
            {wide && <NotificationBell />}
            <LanguageSwitch />
            <ThemeToggle />
            <div className="flex items-center gap-2.5 border-l border-border-subtle pl-3">
              <Avatar name={userName} size={30} />
              <span className="text-body-sm font-semibold text-ink-strong">{userName}</span>
              <button
                type="button"
                onClick={onLogout}
                aria-label={logoutLabel}
                className="grid size-10 place-items-center rounded-md text-ink-muted transition-colors hover:text-rose-500"
              >
                <Icon name="log-out" size={17} />
              </button>
            </div>
          </div>
        </header>

        {logoutFailed && (
          <p role="alert" className="px-4 pt-3 text-body-sm text-status-danger-fg sm:px-6">
            {t('nav.logoutFailed')}
          </p>
        )}
        <main className="flex-1 px-4 py-5 sm:px-6 sm:py-6">{children}</main>
      </div>
    </div>
  )
}

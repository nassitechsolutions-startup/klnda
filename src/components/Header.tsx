import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useLocation } from 'react-router-dom'
import { Icon } from '@/components/Icon'
import { LanguageSwitch } from '@/components/LanguageSwitch'
import { Logo } from '@/components/Logo'
import { ThemeToggle } from '@/components/ThemeToggle'
import { Button } from '@/components/ui/button'
import { useAccountLink } from '@/hooks/useAccountLink'
import { cn } from '@/lib/utils'

export function Header({ cta }: { cta?: { label: string; href: string } }) {
  const { t } = useTranslation()
  const account = useAccountLink()
  const { pathname } = useLocation()
  const [menuOpen, setMenuOpen] = useState(false)
  const onLanding = pathname === '/'
  const resolvedCta = cta ?? { label: t('landing.book'), href: '/recherche' }

  const navItems = [
    { key: 'how', label: t('nav.howItWorks'), href: onLanding ? '#comment' : '/#comment', active: false },
    { key: 'pro', label: t('nav.forBusinesses'), href: '/entreprises', active: pathname === '/entreprises' },
  ]

  return (
    <header className="sticky top-0 z-40 border-b border-border-subtle bg-surface-page/80 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-(--container-max) items-center justify-between gap-7 px-4 sm:px-6 md:h-18">
        <Link to="/">
          <Logo />
        </Link>

        <nav className="hidden items-center gap-7 md:flex">
          {navItems.map((item) =>
            item.active ? (
              <span key={item.key} className="border-b-2 border-rose-500 pb-1 text-body-sm font-medium text-ink-strong">
                {item.label}
              </span>
            ) : (
              <a
                key={item.key}
                href={item.href}
                className="text-body-sm font-medium text-ink-muted hover:text-ink-strong"
              >
                {item.label}
              </a>
            ),
          )}
        </nav>

        <div className="hidden items-center gap-2.5 md:flex">
          <LanguageSwitch />
          <ThemeToggle />
          <Button asChild variant="outline" size="sm">
            <a href={account.href}>{account.label}</a>
          </Button>
          <Button asChild size="sm">
            <a href={resolvedCta.href}>{resolvedCta.label}</a>
          </Button>
        </div>

        <button
          type="button"
          className="grid size-11 place-items-center rounded-md text-ink-strong md:hidden"
          onClick={() => setMenuOpen((open) => !open)}
          aria-label="Toggle menu"
          aria-expanded={menuOpen}
        >
          <Icon name={menuOpen ? 'x' : 'menu'} size={22} />
        </button>
      </div>

      {menuOpen && (
        <nav className="flex flex-col border-t border-border-subtle bg-surface-page px-4 py-3 sm:px-6 md:hidden">
          {navItems.map((item) => (
            <a
              key={item.key}
              href={item.href}
              className={cn('flex min-h-12 items-center text-body font-medium', item.active ? 'text-rose-500' : 'text-ink-strong')}
            >
              {item.label}
            </a>
          ))}
          <a href={account.href} className="flex min-h-12 items-center text-body font-medium text-ink-strong">
            {account.label}
          </a>
          <a
            href={resolvedCta.href}
            className="animate-gradient mt-1 flex h-12 items-center justify-center rounded-md bg-gradient-brand text-body font-semibold text-ink-on-brand"
          >
            {resolvedCta.label}
          </a>
          <div className="mt-3 flex items-center gap-2">
            <LanguageSwitch />
            <ThemeToggle />
          </div>
        </nav>
      )}
    </header>
  )
}

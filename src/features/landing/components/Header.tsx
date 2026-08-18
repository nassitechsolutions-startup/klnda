import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { Icon } from '../../../components/Icon'

export function Header() {
  const { t, i18n } = useTranslation()
  const [menuOpen, setMenuOpen] = useState(false)

  const navItems = [
    { label: t('nav.howItWorks'), href: '#how-it-works' },
    { label: t('nav.forBusinesses'), href: '/entreprises' },
  ]

  return (
    <header className="sticky top-0 z-40 border-b border-border-subtle bg-surface-page/80 backdrop-blur-md">
      <div className="mx-auto flex h-[72px] max-w-[var(--container-max)] items-center justify-between px-6">
        <Link to="/" className="font-display text-h3 font-semibold tracking-[-.03em] text-ink-strong">
          klnda
        </Link>

        <nav className="hidden items-center gap-8 md:flex">
          {navItems.map((item) => (
            <a key={item.href} href={item.href} className="text-body-sm font-medium text-ink hover:text-ink-brand">
              {item.label}
            </a>
          ))}
        </nav>

        <div className="hidden items-center gap-4 md:flex">
          <button
            type="button"
            onClick={() => i18n.changeLanguage(i18n.language === 'fr' ? 'en' : 'fr')}
            className="rounded-pill border border-border px-3 py-1.5 text-body-sm font-semibold text-ink transition-colors hover:border-border-brand hover:text-ink-brand"
            aria-label="Toggle language"
          >
            {i18n.language === 'fr' ? 'EN' : 'FR'}
          </button>
          <a href="/connexion" className="text-body-sm font-semibold text-ink hover:text-ink-brand">
            {t('nav.login')}
          </a>
          <a
            href="/inscription"
            className="rounded-pill bg-action-primary px-5 py-2.5 text-body-sm font-semibold text-ink-on-brand shadow-brand-sm transition-colors hover:bg-action-primary-hover"
          >
            {t('landing.ctaClient')}
          </a>
        </div>

        <button
          type="button"
          className="grid size-10 place-items-center rounded-pill text-ink md:hidden"
          onClick={() => setMenuOpen((open) => !open)}
          aria-label="Toggle menu"
          aria-expanded={menuOpen}
        >
          <Icon name={menuOpen ? 'x' : 'menu'} size={22} />
        </button>
      </div>

      {menuOpen && (
        <nav className="flex flex-col gap-1 border-t border-border-subtle bg-surface-page px-6 py-4 md:hidden">
          {navItems.map((item) => (
            <a key={item.href} href={item.href} className="py-2 text-body font-medium text-ink">
              {item.label}
            </a>
          ))}
          <a href="/connexion" className="py-2 text-body font-medium text-ink">
            {t('nav.login')}
          </a>
          <button
            type="button"
            onClick={() => i18n.changeLanguage(i18n.language === 'fr' ? 'en' : 'fr')}
            className="mt-2 w-fit rounded-pill border border-border px-3 py-1.5 text-body-sm font-semibold text-ink"
          >
            {i18n.language === 'fr' ? 'English' : 'Français'}
          </button>
        </nav>
      )}
    </header>
  )
}

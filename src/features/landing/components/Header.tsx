import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { Icon } from '../../../components/Icon'
import { Logo } from '../../../components/Logo'
import { Button } from '../../../components/ui/button'
import { useTheme } from '../../../hooks/useTheme'

export function Header() {
  const { t, i18n } = useTranslation()
  const { theme, toggleTheme } = useTheme()
  const [menuOpen, setMenuOpen] = useState(false)

  const navItems = [
    { label: t('nav.howItWorks'), href: '#comment' },
    { label: t('nav.forBusinesses'), href: '/entreprises' },
  ]

  return (
    <header className="sticky top-0 z-40 border-b border-border-subtle bg-surface-page/80 backdrop-blur-md">
      <div className="mx-auto flex h-18 max-w-(--container-max) items-center justify-between gap-7 px-6">
        <Link to="/">
          <Logo />
        </Link>

        <nav className="hidden items-center gap-7 md:flex">
          {navItems.map((item) => (
            <a
              key={item.href}
              href={item.href}
              className="text-body-sm font-medium text-ink-muted hover:text-ink-strong"
            >
              {item.label}
            </a>
          ))}
        </nav>

        <div className="hidden items-center gap-2.5 md:flex">
          <div className="flex overflow-hidden rounded-md border border-border-subtle font-mono text-caption font-medium">
            <button
              type="button"
              onClick={() => i18n.changeLanguage('fr')}
              className={`px-2.5 py-1.5 ${i18n.language === 'fr' ? 'bg-rose-500 text-white' : 'bg-transparent text-ink-muted'}`}
            >
              FR
            </button>
            <button
              type="button"
              onClick={() => i18n.changeLanguage('en')}
              className={`px-2.5 py-1.5 ${i18n.language === 'en' ? 'bg-rose-500 text-white' : 'bg-transparent text-ink-muted'}`}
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
          <Button asChild variant="outline" size="sm">
            <a href="/connexion">{t('nav.login')}</a>
          </Button>
          <Button asChild size="sm">
            <a href="/recherche">{t('landing.book')}</a>
          </Button>
        </div>

        <button
          type="button"
          className="grid size-10 place-items-center rounded-md text-ink-strong md:hidden"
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
            <a key={item.href} href={item.href} className="py-2 text-body font-medium text-ink-strong">
              {item.label}
            </a>
          ))}
          <a href="/connexion" className="py-2 text-body font-medium text-ink-strong">
            {t('nav.login')}
          </a>
          <div className="mt-2 flex items-center gap-2">
            <div className="flex overflow-hidden rounded-md border border-border-subtle font-mono text-caption font-medium">
              <button
                type="button"
                onClick={() => i18n.changeLanguage('fr')}
                className={`px-2.5 py-1.5 ${i18n.language === 'fr' ? 'bg-rose-500 text-white' : 'text-ink-muted'}`}
              >
                FR
              </button>
              <button
                type="button"
                onClick={() => i18n.changeLanguage('en')}
                className={`px-2.5 py-1.5 ${i18n.language === 'en' ? 'bg-rose-500 text-white' : 'text-ink-muted'}`}
              >
                EN
              </button>
            </div>
            <button
              type="button"
              onClick={toggleTheme}
              aria-label="Theme"
              className="grid size-9 place-items-center rounded-md border border-border-subtle text-ink-muted"
            >
              <Icon name={theme === 'dark' ? 'sun' : 'moon'} size={17} />
            </button>
          </div>
        </nav>
      )}
    </header>
  )
}

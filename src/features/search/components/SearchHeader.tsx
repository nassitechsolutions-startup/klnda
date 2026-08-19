import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { Icon } from '@/components/Icon'
import { Logo } from '@/components/Logo'
import { useTheme } from '@/hooks/useTheme'
import { cn } from '@/lib/utils'

export function SearchHeader({
  query,
  city,
  loading,
  onQueryChange,
  onCityChange,
  onSubmit,
}: {
  query: string
  city: string
  loading: boolean
  onQueryChange: (value: string) => void
  onCityChange: (value: string) => void
  onSubmit: () => void
}) {
  const { t, i18n } = useTranslation()
  const { theme, toggleTheme } = useTheme()

  return (
    <div className="sticky top-0 z-30 border-b border-border-subtle bg-surface-page/80 backdrop-blur-md">
      <div className="mx-auto flex max-w-(--container-max) items-center justify-between gap-5 px-6 py-3.5">
        <Link to="/">
          <Logo />
        </Link>
        <div className="flex items-center gap-2">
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
          <a
            href="/connexion"
            className="rounded-md border border-border-subtle px-4 py-2 text-body-sm font-semibold text-ink-strong hover:bg-surface-sunken"
          >
            {t('nav.login')}
          </a>
        </div>
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault()
          onSubmit()
        }}
        className="mx-auto flex max-w-(--container-max) flex-col gap-2.5 px-6 pb-3 sm:flex-row sm:items-center"
      >
        <div className="flex flex-1 flex-col gap-2.5 sm:flex-row">
          <span className="flex flex-[1.2] items-center gap-2.5 rounded-md border border-border bg-surface-card px-3.5 focus-within:border-rose-500">
            <Icon name="search" size={17} className="text-ink-muted" />
            <input
              value={query}
              onChange={(e) => onQueryChange(e.target.value)}
              placeholder={t('search.whatPlaceholder')}
              className="min-w-0 flex-1 border-none bg-transparent py-3.5 text-body outline-none"
            />
          </span>
          <span className="flex flex-1 items-center gap-2.5 rounded-md border border-border bg-surface-card px-3.5 focus-within:border-rose-500">
            <Icon name="map-pin" size={17} className="text-ink-muted" />
            <input
              value={city}
              onChange={(e) => onCityChange(e.target.value)}
              placeholder={t('search.wherePlaceholder')}
              className="min-w-0 flex-1 border-none bg-transparent py-3.5 text-body outline-none"
            />
          </span>
        </div>
        <button
          type="submit"
          className="animate-gradient flex h-12 items-center justify-center gap-2.5 rounded-md bg-gradient-brand px-6 text-body font-semibold text-ink-on-brand shadow-brand-sm"
        >
          {loading && (
            <span className="animate-spin-slow size-4 rounded-full border-2 border-white/35 border-t-white" />
          )}
          {t('search.search')}
        </button>
      </form>
    </div>
  )
}

import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { Icon } from '@/components/Icon'
import { LanguageSwitch } from '@/components/LanguageSwitch'
import { Logo } from '@/components/Logo'
import { ThemeToggle } from '@/components/ThemeToggle'
import { useAccountLink } from '@/hooks/useAccountLink'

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
  const { t } = useTranslation()
  const account = useAccountLink()

  return (
    // Sticky from tablet up only: on a phone the three-row form would cover a third of the screen.
    <div className="z-30 border-b border-border-subtle bg-surface-page/80 backdrop-blur-md sm:sticky sm:top-0">
      <div className="mx-auto flex max-w-(--container-max) items-center justify-between gap-3 px-4 py-2.5 sm:gap-5 sm:px-6 sm:py-3.5">
        <Link to="/">
          <Logo />
        </Link>
        <div className="flex items-center gap-2">
          {/* No room for the preferences on a phone: the language follows the browser there. */}
          <LanguageSwitch className="hidden sm:flex" />
          <ThemeToggle className="hidden sm:grid" />
          <a
            href={account.href}
            className="flex h-10 items-center rounded-md border border-border-subtle px-4 text-body-sm font-semibold text-ink-strong hover:bg-surface-sunken"
          >
            {account.label}
          </a>
        </div>
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault()
          onSubmit()
        }}
        className="mx-auto flex max-w-(--container-max) flex-col gap-2 px-4 pb-3 sm:flex-row sm:items-center sm:gap-2.5 sm:px-6"
      >
        <div className="flex flex-1 flex-col gap-2.5 sm:flex-row">
          <span className="flex flex-[1.2] items-center gap-2.5 rounded-md border border-border bg-surface-card px-3.5 focus-within:border-rose-500">
            <Icon name="search" size={17} className="text-ink-muted" />
            <input
              value={query}
              onChange={(e) => onQueryChange(e.target.value)}
              placeholder={t('search.whatPlaceholder')}
              className="min-w-0 flex-1 border-none bg-transparent py-3 text-body outline-none sm:py-3.5"
            />
          </span>
          <span className="flex flex-1 items-center gap-2.5 rounded-md border border-border bg-surface-card px-3.5 focus-within:border-rose-500">
            <Icon name="map-pin" size={17} className="text-ink-muted" />
            <input
              value={city}
              onChange={(e) => onCityChange(e.target.value)}
              // Empty means the whole country, and says so.
              placeholder={t('search.whereAll')}
              aria-label={t('search.whereLabel')}
              className="min-w-0 flex-1 border-none bg-transparent py-3 text-body outline-none sm:py-3.5"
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

import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Icon } from '../../../components/Icon'

export function Hero() {
  const { t } = useTranslation()
  const words = t('landing.words', { returnObjects: true }) as string[]
  const [wordIndex, setWordIndex] = useState(0)

  useEffect(() => {
    setWordIndex(0)
    const interval = setInterval(() => {
      setWordIndex((i) => (i + 1) % words.length)
    }, 2200)
    return () => clearInterval(interval)
  }, [words.length])

  return (
    <section className="relative overflow-hidden bg-gradient-halo">
      <div className="mx-auto flex max-w-[var(--container-max)] flex-col items-center px-6 pb-20 pt-20 text-center">
        <span className="inline-flex items-center gap-2 rounded-pill border border-border-brand-soft bg-surface-brand-soft px-4 py-1.5 text-overline font-semibold uppercase text-ink-brand">
          <span className="size-1.5 rounded-pill bg-rose-500" />
          {t('landing.badge')}
        </span>

        <h1 className="mt-6 max-w-[15ch] text-display-lg font-display font-semibold text-ink-strong md:text-display-xl">
          {t('landing.h1a')}{' '}
          <span className="bg-gradient-brand bg-clip-text text-transparent">{words[wordIndex]}</span>
          <span className="block">{t('landing.h1b')}</span>
        </h1>

        <p className="mt-5 max-w-[46ch] text-body-lg text-ink">{t('landing.sub')}</p>

        <form
          className="mt-8 flex w-full max-w-[640px] flex-col items-stretch gap-2 rounded-lg border border-border-subtle bg-surface-card p-2.5 shadow-lg sm:flex-row sm:items-center"
          onSubmit={(e) => e.preventDefault()}
        >
          <label className="flex flex-1 items-center gap-2 px-3 py-2">
            <Icon name="search" className="shrink-0 text-ink-subtle" />
            <input
              type="text"
              placeholder={t('landing.whatPlaceholder')}
              className="w-full bg-transparent text-body outline-none placeholder:text-ink-subtle"
            />
          </label>
          <div className="hidden h-7 w-px bg-border-subtle sm:block" />
          <label className="flex flex-1 items-center gap-2 px-3 py-2">
            <Icon name="map-pin" className="shrink-0 text-ink-subtle" />
            <input
              type="text"
              placeholder={t('landing.wherePlaceholder')}
              className="w-full bg-transparent text-body outline-none placeholder:text-ink-subtle"
            />
          </label>
          <button
            type="submit"
            className="inline-flex items-center justify-center gap-2 rounded-md bg-gradient-brand px-6 py-3 text-body font-semibold text-ink-on-brand shadow-brand transition-transform active:scale-[.97]"
          >
            {t('landing.search')}
          </button>
        </form>

        <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
          <a
            href="/recherche"
            className="inline-flex items-center gap-2 rounded-md border border-border bg-surface-card px-5 py-2.5 text-body-sm font-semibold text-ink transition-colors hover:border-border-brand"
          >
            {t('landing.ctaClient')}
          </a>
          <a
            href="/entreprises"
            className="inline-flex items-center gap-2 rounded-md px-5 py-2.5 text-body-sm font-semibold text-ink-muted transition-colors hover:border-border-brand hover:text-ink"
          >
            {t('landing.ctaPro')}
            <Icon name="arrow-right" size={16} />
          </a>
        </div>
      </div>
    </section>
  )
}

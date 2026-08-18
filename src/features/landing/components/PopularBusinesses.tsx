import { useTranslation } from 'react-i18next'
import { Icon } from '../../../components/Icon'
import { useReveal } from '../../../hooks/useReveal'
import type { Business } from '../data'

function BusinessCard({ business }: { business: Business }) {
  const reveal = useReveal<HTMLLIElement>()

  return (
    <li ref={reveal.ref} className={reveal.className}>
      <a
        href={`/recherche?entreprise=${encodeURIComponent(business.name)}`}
        className="group block overflow-hidden rounded-xl border border-border-subtle bg-surface-card shadow-sm transition-all duration-200 hover:-translate-y-1 hover:border-rose-500 hover:shadow-lg"
      >
        <div className="relative h-40 overflow-hidden">
          <div
            role="img"
            aria-label={business.name}
            className="size-full bg-cover bg-center transition-transform duration-500 group-hover:scale-[1.07]"
            style={{ backgroundImage: `url(${business.image})` }}
          />
          <span className="absolute left-3 top-3 rounded-pill border border-border-subtle bg-surface-page/80 px-2.5 py-1 font-mono text-caption text-ink-strong backdrop-blur-md">
            {business.category}
          </span>
        </div>
        <div className="p-4.5">
          <div className="font-display text-h4 font-semibold tracking-[-.01em] text-ink-strong">
            {business.name}
          </div>
          <div className="mt-1 flex items-center gap-1.5 text-body-sm text-ink-muted">
            <Icon name="map-pin" size={14} />
            {business.city}
          </div>
          <div className="mt-3.5 flex items-center justify-between">
            <span className="font-mono text-body-sm font-semibold text-rose-500">{business.slot}</span>
            <span className="grid size-7 place-items-center rounded-sm bg-surface-brand-soft text-rose-500">
              <Icon name="chevron-right" size={16} />
            </span>
          </div>
        </div>
      </a>
    </li>
  )
}

export function PopularBusinesses({ businesses }: { businesses: Business[] }) {
  const { t } = useTranslation()

  return (
    <section className="mx-auto max-w-(--container-max) px-6 py-22">
      <div className="mb-6 flex items-baseline justify-between">
        <h2 className="text-h1 font-display font-semibold tracking-[-.03em] text-ink-strong">
          {t('landing.businesses.title')}
        </h2>
        <a
          href="/recherche"
          className="inline-flex items-center gap-1.5 text-body-sm font-semibold text-ink-strong hover:text-rose-600"
        >
          {t('landing.businesses.all')}
          <Icon name="arrow-right" size={16} />
        </a>
      </div>

      <ul className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
        {businesses.map((business) => (
          <BusinessCard key={business.name} business={business} />
        ))}
      </ul>
    </section>
  )
}

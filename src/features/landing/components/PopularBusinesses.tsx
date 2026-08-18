import { useTranslation } from 'react-i18next'
import { Icon } from '../../../components/Icon'
import type { Business } from '../data'

export function PopularBusinesses({ businesses }: { businesses: Business[] }) {
  const { t } = useTranslation()

  return (
    <section className="bg-surface-sunken py-24">
      <div className="mx-auto max-w-[var(--container-max)] px-6">
        <div className="flex items-end justify-between">
          <h2 className="text-h1 font-display font-semibold text-ink-strong">{t('landing.businesses.title')}</h2>
          <a
            href="/recherche"
            className="inline-flex items-center gap-1 text-body-sm font-semibold text-ink-brand hover:text-rose-700"
          >
            {t('landing.businesses.all')}
            <Icon name="chevron-right" size={16} />
          </a>
        </div>

        <ul className="mt-10 grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-4">
          {businesses.slice(0, 8).map((business) => (
            <li key={business.name}>
              <a
                href={`/recherche?entreprise=${encodeURIComponent(business.name)}`}
                className="group block overflow-hidden rounded-lg border border-border-subtle bg-surface-card shadow-xs transition-all hover:-translate-y-0.5 hover:shadow-md"
              >
                <div
                  className="aspect-[4/3] w-full bg-surface-sunken bg-cover bg-center"
                  style={{ backgroundImage: `url(${business.image})` }}
                />
                <div className="p-4">
                  <p className="text-body font-semibold text-ink-strong">{business.name}</p>
                  <p className="mt-0.5 flex items-center gap-1 text-body-sm text-ink-muted">
                    <Icon name="map-pin" size={14} />
                    {business.city}
                  </p>
                  <p className="mt-2 inline-flex items-center rounded-pill bg-surface-brand-soft px-2.5 py-1 text-caption font-semibold text-ink-brand">
                    {business.slot}
                  </p>
                </div>
              </a>
            </li>
          ))}
        </ul>
      </div>
    </section>
  )
}

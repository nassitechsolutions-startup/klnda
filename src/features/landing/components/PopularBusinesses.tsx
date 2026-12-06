import { useTranslation } from 'react-i18next'
import { Icon } from '../../../components/Icon'
import { Marquee } from '../../../components/Marquee'
import { Link } from 'react-router-dom'
import type { SearchBusiness } from '../../search/data'

function BusinessCard({ business, slotLabel }: { business: SearchBusiness; slotLabel: string }) {
  return (
    // Straight to the business's own page. The card used to search for its name because the names
    // were fictional and had no page behind them; these rows carry the real slug.
    <Link
      to={`/${business.slug}`}
      className="group block w-72 shrink-0 overflow-hidden rounded-xl border border-border-subtle bg-surface-card shadow-sm transition-all duration-500 ease-out hover:-translate-y-3 hover:rotate-1 hover:scale-[1.03] hover:border-rose-300 hover:shadow-[0_30px_60px_-15px_rgba(255,61,119,0.45)]"
    >
      <div className="relative h-44 overflow-hidden bg-surface-sunken">
        {business.image && (
          <div
            role="img"
            aria-label={business.name}
            className="size-full bg-cover bg-center transition-transform duration-700 ease-out group-hover:scale-125 group-hover:rotate-1"
            style={{ backgroundImage: `url(${business.image})` }}
          />
        )}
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
          <span className="font-mono text-body-sm font-semibold text-rose-500">{slotLabel}</span>
          <span className="grid size-7 place-items-center rounded-sm bg-surface-brand-soft text-rose-500 transition-transform duration-300 group-hover:rotate-45">
            <Icon name="chevron-right" size={16} />
          </span>
        </div>
      </div>
    </Link>
  )
}

export function PopularBusinesses({
  businesses,
  slotLabelFor,
}: {
  businesses: SearchBusiness[]
  slotLabelFor: (business: SearchBusiness) => string
}) {
  const { t } = useTranslation()

  // Nothing to show means nothing to show. A heading promising popular businesses above an empty
  // marquee is worse than the section being absent, and on a new deployment there genuinely are
  // none yet.
  if (businesses.length === 0) return null

  return (
    <section className="py-14 sm:py-22">
      <div className="mx-auto max-w-(--container-max) px-6">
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
      </div>

      <div className="mx-auto max-w-(--container-max) px-6">
        <Marquee durationSeconds={38}>
          {businesses.map((business) => (
            <BusinessCard key={business.id} business={business} slotLabel={slotLabelFor(business)} />
          ))}
        </Marquee>
      </div>
    </section>
  )
}

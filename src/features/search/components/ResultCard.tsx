import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { Icon } from '@/components/Icon'
import { cn } from '@/lib/utils'
import { type SearchBusiness } from '../data'

export function ResultCard({
  business,
  nextSlotLabel,
  hovered,
  onHoverStart,
  onHoverEnd,
}: {
  business: SearchBusiness
  nextSlotLabel: string
  hovered: boolean
  onHoverStart: () => void
  onHoverEnd: () => void
}) {
  const { t } = useTranslation()
  return (
    <div
      onMouseEnter={onHoverStart}
      onMouseLeave={onHoverEnd}
      className={cn(
        'flex gap-3.5 rounded-xl border bg-surface-card p-3.5 shadow-sm transition-all duration-200',
        hovered ? 'border-rose-500 shadow-lg' : 'border-border-subtle',
      )}
      style={hovered ? { transform: 'translateY(-2px)' } : undefined}
    >
      {/* Smaller on a phone: at full size the picture took a third of the card and pushed the
          category and the next slot onto two lines each. */}
      <div className="grid size-16 shrink-0 place-items-center overflow-hidden rounded-lg bg-surface-sunken text-ink-muted sm:size-26">
        {business.image ? (
          <img
            src={business.image}
            alt={business.name}
            className={cn('size-full object-cover transition-transform duration-500 ease-out motion-reduce:transition-none', hovered && 'scale-110')}
          />
        ) : (
          // A validated business need not have uploaded a banner or a logo yet. A broken <img>
          // reads as a failure of the page; a placeholder reads as what it is.
          <Icon name="store" size={26} />
        )}
      </div>
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex items-baseline justify-between gap-2.5">
          <span className="font-display text-h4 font-semibold text-ink-strong">{business.name}</span>
          {business.distanceKm !== null && (
            <span className="shrink-0 font-mono text-caption text-ink-muted">
              {business.distanceKm.toLocaleString('fr-FR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} km
            </span>
          )}
        </div>
        <div className="mt-1 flex flex-wrap items-center gap-1.5 text-body-sm text-ink-muted">
          <span className="rounded-pill border border-border-subtle px-2.5 py-0.5 text-caption font-semibold whitespace-nowrap text-ink-strong">
            {business.category}
          </span>
          <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
            <Icon name="map-pin" size={14} />
            {business.area}
          </span>
        </div>
        <div className="mt-1.5 line-clamp-2 text-body-sm text-ink-muted">{business.services.join(' · ')}</div>
        <div className="mt-auto flex items-center justify-between gap-2.5 pt-3">
          <span className="inline-flex items-center gap-1.5 rounded-pill bg-surface-brand-soft px-3 py-1.5 text-body-sm font-semibold whitespace-nowrap text-rose-500">
            <span className="size-1.5 rounded-full bg-rose-500" />
            {nextSlotLabel}
          </span>
          <Link
            to={`/${business.slug}`}
            className="animate-gradient inline-flex h-11 shrink-0 items-center rounded-md bg-gradient-brand px-4 text-body-sm font-semibold text-ink-on-brand"
          >
            {t('search.results.book')}
          </Link>
        </div>
      </div>
    </div>
  )
}

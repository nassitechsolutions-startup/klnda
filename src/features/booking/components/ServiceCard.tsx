import { useTranslation } from 'react-i18next'
import { formatFcfa } from '@/lib/currency'
import { cn } from '@/lib/utils'
import { type BookingService } from '../data'

export function ServiceCard({
  service,
  selected,
  onSelect,
}: {
  service: BookingService
  selected: boolean
  onSelect: () => void
}) {
  const { t } = useTranslation()
  return (
    <div
      role="radio"
      aria-checked={selected}
      tabIndex={0}
      onClick={onSelect}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          onSelect()
        }
      }}
      className={cn(
        'flex cursor-pointer items-start gap-4 rounded-xl border p-5 transition-shadow',
        selected
          ? 'border-border-brand bg-surface-brand-soft'
          : 'border-border-subtle bg-surface-card hover:shadow-md',
      )}
    >
      <span className={cn('mt-1.5 size-2.5 shrink-0 rounded-full', service.accentClassName)} />
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline justify-between gap-4">
          <span className="font-display text-h4 font-semibold text-ink-strong">{service.name}</span>
          <span className="text-body font-bold text-ink-strong">
            {service.priceFcfa === null ? t('booking.service.free') : formatFcfa(service.priceFcfa)}
          </span>
        </div>
        <p className="mt-1 text-body-sm text-ink-muted">{service.description}</p>
        <div className="mt-3 text-caption font-semibold tracking-wider text-ink-subtle uppercase">
          {service.durationMinutes} min
        </div>
      </div>
    </div>
  )
}

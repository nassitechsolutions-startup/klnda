import { useTranslation } from 'react-i18next'
import { formatFcfa } from '@/lib/currency'
import { cn } from '@/lib/utils'
import { type BusinessService } from '../lib/bookingApi'

export function ServiceCard({
  service,
  selected,
  accentClassName,
  onSelect,
}: {
  service: BusinessService
  selected: boolean
  accentClassName: string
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
        'flex cursor-pointer items-start gap-3 rounded-xl border p-4 transition-shadow sm:gap-4 sm:p-5',
        selected
          ? 'border-border-brand bg-surface-brand-soft'
          : 'border-border-subtle bg-surface-card hover:shadow-md',
      )}
    >
      <span className={cn('mt-1.5 size-2.5 shrink-0 rounded-full', accentClassName)} />
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline justify-between gap-3">
          <span className="font-display text-h4 font-semibold text-ink-strong">{service.name}</span>
          <span className="shrink-0 text-body font-bold whitespace-nowrap text-ink-strong">
            {service.priceXaf === 0 ? t('booking.service.free') : formatFcfa(service.priceXaf)}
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

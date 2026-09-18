import { type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Card } from '@/components/ui/card'
import { formatFcfa } from '@/lib/currency'
import { cn } from '@/lib/utils'
import { type BusinessService } from '../lib/bookingApi'

function Row({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="flex justify-between">
      <span className="opacity-70">{label}</span>
      <b>{value}</b>
    </div>
  )
}

export function BookingSummary({
  service,
  whenLabel,
  className,
}: {
  service: BusinessService
  whenLabel: string | null
  className?: string
}) {
  const { t } = useTranslation()
  return (
    <Card tone="soft" className={cn('p-6', className)}>
      <div className="mb-4 text-overline font-bold text-rose-700/80 uppercase dark:text-rose-300/80">
        {t('booking.summary.title')}
      </div>
      <div className="flex flex-col gap-3 text-body-sm text-rose-900 dark:text-rose-100">
        <Row label={t('booking.summary.service')} value={service.name} />
        <Row label={t('booking.summary.duration')} value={`${service.durationMinutes} min`} />
        <Row label={t('booking.summary.when')} value={whenLabel ?? t('booking.summary.notPicked')} />
        <div className="flex justify-between border-t border-border-brand-soft pt-3 text-body">
          <span className="opacity-70">{t('booking.summary.total')}</span>
          <b>{service.priceXaf === 0 ? t('booking.service.free') : formatFcfa(service.priceXaf)}</b>
        </div>
      </div>
      <p className="mt-5 text-caption text-rose-700/75 dark:text-rose-300/75">
        {t('booking.summary.cancellation')}
      </p>
    </Card>
  )
}

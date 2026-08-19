import { useTranslation } from 'react-i18next'
import { Icon } from '@/components/Icon'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { type BookingService } from '../data'

export function BookingConfirmation({
  service,
  whenLabel,
  onBookAnother,
}: {
  service: BookingService
  whenLabel: string
  onBookAnother: () => void
}) {
  const { t } = useTranslation()
  return (
    <Card className="mx-auto mt-10 max-w-130 p-12 text-center">
      <span className="mb-5 inline-flex size-16 items-center justify-center rounded-full bg-status-success-bg text-status-success-fg">
        <Icon name="check" size={30} />
      </span>
      <h2 className="font-display text-h2 text-ink-strong">{t('booking.confirmation.title')}</h2>
      <p className="mt-3 text-ink-muted">
        {t('booking.confirmation.body', { service: service.name, when: whenLabel })}
      </p>
      <div className="mt-8 flex justify-center gap-3">
        <Button variant="outline" onClick={onBookAnother}>
          {t('booking.confirmation.again')}
        </Button>
        <Button>
          <Icon name="calendar-plus" size={16} />
          {t('booking.confirmation.addToCalendar')}
        </Button>
      </div>
    </Card>
  )
}

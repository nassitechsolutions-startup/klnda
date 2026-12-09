import type { CSSProperties } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { Icon } from '@/components/Icon'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { type BusinessService } from '../lib/bookingApi'

// The burst around the check: twelve brand-coloured dots thrown out in a ring.
const BURST = Array.from({ length: 12 }, (_, i) => ({ angle: i * 30, colour: ['bg-rose-500', 'bg-coral-500', 'bg-amber-500'][i % 3]! }))

const rise = (delay: number) => ({ '--rise-delay': `${delay}ms` }) as CSSProperties

export function BookingConfirmation({
  service,
  whenLabel,
  publicRef,
  onBookAnother,
}: {
  service: BusinessService
  whenLabel: string
  publicRef: string
  onBookAnother: () => void
}) {
  const { t } = useTranslation()
  // A request sent is a moment worth marking: the check pops in, a ring and a burst of dots go out
  // from it, then the details rise one after another (styles/animations.css). Decorative only, and
  // none of it with reduced motion.
  return (
    <Card className="rise-in mx-auto mt-10 max-w-130 overflow-hidden p-12 text-center">
      <span className="relative mb-5 inline-flex size-16 items-center justify-center" aria-hidden="true">
        <span className="confirm-ring absolute inset-0 rounded-full border-2 border-status-success-fg" />
        {BURST.map((dot) => (
          <span
            key={dot.angle}
            className={`confirm-burst absolute top-1/2 left-1/2 -mt-1 -ml-1 size-2 rounded-full ${dot.colour}`}
            style={{ '--angle': `${dot.angle}deg` } as CSSProperties}
          />
        ))}
        <span className="profile-pop relative inline-flex size-16 items-center justify-center rounded-full bg-status-success-bg text-status-success-fg">
          <Icon name="check" size={30} />
        </span>
      </span>
      <h2 className="rise-in font-display text-h2 text-ink-strong" style={rise(250)}>
        {t('booking.confirmation.title')}
      </h2>
      <p className="rise-in mt-3 text-ink-muted" style={rise(330)}>
        {t('booking.confirmation.body', { service: service.name, when: whenLabel })}
      </p>
      <div className="rise-in" style={rise(410)}>
        <p className="mt-4 text-body-sm text-ink-muted">{t('booking.confirmation.notice1')}</p>
        <p className="mt-1 text-body-sm text-ink-muted">{t('booking.confirmation.notice2')}</p>
        <div className="mt-4 inline-flex items-center gap-2 rounded-pill border border-border-subtle bg-surface-sunken px-3.5 py-1.5 font-mono text-caption text-ink-muted">
          {t('booking.confirmation.reference')} · {publicRef}
        </div>
      </div>
      {/* Few people book twice in a row: the way on is to their own space, where this request now
          waits for the business. Booking again stays possible, as the quieter choice. */}
      <div className="rise-in mt-8 flex flex-col-reverse justify-center gap-3 sm:flex-row" style={rise(490)}>
        <Button variant="ghost" onClick={onBookAnother}>
          {t('booking.confirmation.again')}
        </Button>
        <Button asChild>
          <Link to="/mes-rendez-vous">
            {t('booking.confirmation.mySpace')}
            <Icon name="arrow-right" size={16} />
          </Link>
        </Button>
      </div>
    </Card>
  )
}

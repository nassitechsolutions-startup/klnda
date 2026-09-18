import { useTranslation } from 'react-i18next'
import { Icon } from '@/components/Icon'
import { Avatar } from '@/components/ui/avatar'
import { Button } from '@/components/ui/button'
import { formatFcfa } from '@/lib/currency'
import { appointmentStatusClassName } from '../lib/appointmentStatus'
import { formatApptTime, formatApptWhen, formatRelativeTime } from '../lib/formatting'
import type { ProAppointment } from '../lib/proApi'

export function RequestCard({
  appointment,
  onConfirm,
  onDecline,
  onPropose,
}: {
  appointment: ProAppointment
  onConfirm: () => void
  onDecline: () => void
  onPropose: () => void
}) {
  const { t, i18n } = useTranslation()
  const a = appointment
  const showActions = a.status === 'EN_ATTENTE'

  return (
    <div className="rounded-xl border border-border-subtle bg-surface-card p-5 shadow-sm">
      <div className="flex items-start gap-3.5">
        <Avatar name={a.client.name} size={44} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="text-body font-semibold text-ink-strong">{a.client.name}</span>
            <span className={`inline-flex items-center gap-1.5 rounded-pill px-2.5 py-0.5 text-caption font-semibold ${appointmentStatusClassName(a.status)}`}>
              <span className="size-1.5 rounded-full bg-current" />
              {t(`pro.status.${a.status}`)}
            </span>
          </div>
          <div className="mt-0.5 text-body-sm text-ink-strong">
            {a.service.name} · {a.service.durationMinutes} min
          </div>
          <div className="mt-2 inline-flex items-center gap-1.5 rounded-md border border-border-subtle bg-surface-sunken px-2.5 py-1 font-mono text-caption text-ink-muted">
            <Icon name="clock" size={13} />
            {t('pro.block', { start: formatApptTime(a.startsAt, i18n.language), end: formatApptTime(a.endsAt, i18n.language) })}
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-3.5 text-body-sm text-ink-muted">
            <span className="inline-flex items-center gap-1.5">
              <Icon name="calendar-days" size={14} />
              {formatApptWhen(a.startsAt, i18n.language)}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Icon name="phone" size={14} />
              {a.client.phone}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Icon name="clock" size={14} />
              {formatRelativeTime(a.requestedAt, i18n.language)}
            </span>
          </div>
          {a.declineReason && (
            <div className="mt-2.5 flex items-start gap-2 rounded-md border border-status-danger-fg bg-status-danger-bg px-3 py-2 text-caption text-status-danger-fg">
              <Icon name="message-square" size={14} className="mt-0.5 shrink-0" />
              <span>{a.declineReason}</span>
            </div>
          )}
        </div>
        <div className="font-display text-h4 font-semibold tracking-[-.02em] text-ink-strong">{formatFcfa(a.service.priceXaf)}</div>
      </div>

      {showActions && (
        <div className="mt-3.5 flex flex-wrap gap-2.5 border-t border-border-subtle pt-3.5">
          <Button onClick={onConfirm} className="flex-1">
            <Icon name="check" size={16} />
            {t('pro.actions.confirm')}
          </Button>
          <Button variant="outline" onClick={onPropose} className="flex-1">
            <Icon name="calendar-clock" size={16} />
            {t('pro.actions.propose')}
          </Button>
          <Button variant="ghost" onClick={onDecline} className="flex-1 hover:text-status-danger-fg">
            <Icon name="x" size={16} />
            {t('pro.actions.refuse')}
          </Button>
        </div>
      )}
    </div>
  )
}

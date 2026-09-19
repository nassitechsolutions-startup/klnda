import { useTranslation } from 'react-i18next'
import { Icon } from '@/components/Icon'
import { appointmentStatusClassName } from '@/lib/appointmentStatus'
import { formatFcfa } from '@/lib/currency'
import { formatApptWhen } from '@/lib/formatting'
import type { ClientAppointment } from '../lib/clientApi'

export function AppointmentCard({ appointment, onClick }: { appointment: ClientAppointment; onClick: () => void }) {
  const { t, i18n } = useTranslation()
  const a = appointment

  return (
    <button
      type="button"
      onClick={onClick}
      className="flex items-center gap-4 rounded-2xl border border-border-subtle bg-surface-card p-4 text-left shadow-sm transition-all hover:-translate-y-0.5 hover:border-rose-500 hover:shadow-md"
    >
      <div className="size-16 shrink-0 overflow-hidden rounded-xl bg-surface-sunken">
        {a.business.bannerUrl || a.business.logoUrl ? (
          <img src={a.business.bannerUrl ?? a.business.logoUrl ?? ''} alt={a.business.name} className="size-full object-cover" />
        ) : (
          <div className="grid size-full place-items-center text-ink-subtle">
            <Icon name="building-2" size={22} />
          </div>
        )}
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2.5">
          <span className="font-display text-body font-semibold text-ink-strong">{a.business.name}</span>
          <span className={`inline-flex items-center gap-1.5 rounded-pill px-2.5 py-0.5 text-caption font-semibold ${appointmentStatusClassName(a.status)}`}>
            <span className="size-1.5 rounded-full bg-current" />
            {t(`client.status.${a.status}`)}
          </span>
        </div>
        <div className="mt-1 text-body-sm text-ink-strong">{a.service.name}</div>
        <div className="mt-1 flex flex-wrap items-center gap-3.5 text-caption text-ink-muted">
          <span className="inline-flex items-center gap-1.5">
            <Icon name="calendar-days" size={13} />
            {formatApptWhen(a.startsAt, i18n.language)}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <Icon name="map-pin" size={13} />
            {a.business.area}
          </span>
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-3.5">
        <span className="font-display text-body font-semibold text-ink-strong">{formatFcfa(a.service.priceXaf)}</span>
        <Icon name="chevron-right" size={18} className="text-ink-muted" />
      </div>
    </button>
  )
}

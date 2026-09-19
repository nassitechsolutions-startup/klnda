import { useTranslation } from 'react-i18next'
import { Icon } from '@/components/Icon'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { appointmentStatusClassName } from '@/lib/appointmentStatus'
import { formatFcfa } from '@/lib/currency'
import { formatApptWhen } from '@/lib/formatting'
import type { ClientAppointment } from '../lib/clientApi'

function hoursUntil(iso: string): number {
  return (new Date(iso).getTime() - Date.now()) / 3_600_000
}

export function AppointmentDetailModal({
  appointment,
  submitting,
  onOpenChange,
  onReschedule,
  onCancel,
  onAcceptProposal,
  onDeclineProposal,
  onRebook,
}: {
  appointment: ClientAppointment | null
  submitting: 'reschedule' | 'cancel' | 'accept' | 'decline' | null
  onOpenChange: (open: boolean) => void
  onReschedule: () => void
  onCancel: () => void
  onAcceptProposal: () => void
  onDeclineProposal: () => void
  onRebook: () => void
}) {
  const { t, i18n } = useTranslation()
  const a = appointment

  const isModified = a?.status === 'MODIFIE'
  const canAct = !!a && (a.status === 'EN_ATTENTE' || a.status === 'CONFIRME' || a.status === 'MODIFIE')
  const canCancel = !!a && (a.status === 'EN_ATTENTE' || (a.status === 'CONFIRME' && hoursUntil(a.startsAt) >= 24))

  const rows = a
    ? [
        { icon: 'calendar-days' as const, label: t('client.rows.when'), value: formatApptWhen(a.startsAt, i18n.language) },
        { icon: 'sparkles' as const, label: t('client.rows.service'), value: a.service.name },
        { icon: 'clock' as const, label: t('client.rows.duration'), value: `${a.service.durationMinutes} min` },
        { icon: 'map-pin' as const, label: t('client.rows.address'), value: a.business.address },
        { icon: 'phone' as const, label: t('client.rows.phone'), value: a.business.phone },
        { icon: 'file-text' as const, label: t('client.rows.requested'), value: formatApptWhen(a.requestedAt, i18n.language) },
      ]
    : []

  return (
    <Dialog open={!!a} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        {a && (
          <>
            <div className="flex items-start gap-3.5">
              <div className="size-14 shrink-0 overflow-hidden rounded-xl bg-surface-sunken">
                {a.business.bannerUrl || a.business.logoUrl ? (
                  <img src={a.business.bannerUrl ?? a.business.logoUrl ?? ''} alt={a.business.name} className="size-full object-cover" />
                ) : (
                  <div className="grid size-full place-items-center text-ink-subtle">
                    <Icon name="building-2" size={20} />
                  </div>
                )}
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2.5">
                  <span className={`inline-flex items-center gap-1.5 rounded-pill px-2.5 py-0.5 text-caption font-semibold ${appointmentStatusClassName(a.status)}`}>
                    <span className="size-1.5 rounded-full bg-current" />
                    {t(`client.status.${a.status}`)}
                  </span>
                  <span className="font-mono text-caption text-ink-muted">{a.publicRef}</span>
                </div>
                <DialogTitle className="mt-2">{a.business.name}</DialogTitle>
                <div className="mt-0.5 text-body-sm text-ink-muted">{a.service.name}</div>
              </div>
            </div>

            <div className="flex flex-col rounded-2xl border border-border-subtle bg-surface-sunken px-4">
              {rows.map((r) => (
                <div key={r.label} className="flex items-start justify-between gap-3.5 border-b border-border-subtle py-3 last:border-b-0">
                  <span className="inline-flex items-center gap-2 text-caption text-ink-muted">
                    <Icon name={r.icon} size={14} />
                    {r.label}
                  </span>
                  <span className="text-right text-body-sm font-semibold text-ink-strong">{r.value}</span>
                </div>
              ))}
              <div className="flex items-baseline justify-between gap-3.5 py-3.5">
                <span className="text-body-sm font-semibold text-ink-strong">{t('client.total')}</span>
                <span className="font-display text-h4 font-semibold tracking-[-.02em] text-ink-strong">{formatFcfa(a.service.priceXaf)}</span>
              </div>
            </div>

            {(a.status === 'EN_ATTENTE' || isModified) && (
              <div className="flex items-start gap-2.5 rounded-md border border-rose-500 bg-surface-brand-soft px-3.5 py-3 text-caption text-ink-strong">
                <Icon name="info" size={15} className="mt-0.5 shrink-0 text-rose-500" />
                <span>{a.status === 'EN_ATTENTE' ? t('client.pendingNotice') : t('client.proposalNotice')}</span>
              </div>
            )}

            {isModified ? (
              <div className="flex flex-col gap-2.5">
                <div className="flex items-center gap-3 rounded-md border border-rose-500 bg-surface-brand-soft px-3.5 py-3">
                  <span className="grid size-9 shrink-0 place-items-center rounded-pill bg-surface-card text-rose-500">
                    <Icon name="calendar-clock" size={16} />
                  </span>
                  <div className="min-w-0">
                    <div className="font-mono text-[10px] font-medium tracking-widest text-rose-500 uppercase">{t('client.proposedOverline')}</div>
                    <div className="text-body-sm font-semibold text-ink-strong">
                      {formatApptWhen(a.proposedStartsAt ?? a.startsAt, i18n.language)}
                    </div>
                  </div>
                </div>
                <Button onClick={onAcceptProposal} disabled={!!submitting} className="bg-status-success-fg shadow-none">
                  {submitting === 'accept' ? <Icon name="rotate-cw" size={16} className="animate-spin-slow" /> : <Icon name="check" size={16} />}
                  {t('client.acceptProposal')}
                </Button>
                <Button variant="outline" onClick={onDeclineProposal} disabled={!!submitting}>
                  {submitting === 'decline' && <Icon name="rotate-cw" size={16} className="animate-spin-slow" />}
                  {t('client.declineProposal')}
                </Button>
                <div className="text-center text-caption text-ink-muted">{t('client.proposalNote')}</div>
              </div>
            ) : canAct ? (
              <div className="flex flex-col gap-2.5">
                <Button onClick={onReschedule} disabled={!!submitting}>
                  {submitting === 'reschedule' ? <Icon name="rotate-cw" size={16} className="animate-spin-slow" /> : <Icon name="calendar-clock" size={16} />}
                  {t('client.reschedule')}
                </Button>
                <div className="text-center text-caption text-ink-muted">{t('client.reschedNote')}</div>
                <Button variant="outline" onClick={onCancel} disabled={!canCancel || !!submitting} className="mt-1">
                  {submitting === 'cancel' && <Icon name="rotate-cw" size={16} className="animate-spin-slow" />}
                  {t('client.cancel')}
                </Button>
                <div className={`flex items-start justify-center gap-2 text-center text-caption ${canCancel ? 'text-ink-muted' : 'text-rose-500'}`}>
                  <Icon name={canCancel ? 'info' : 'phone'} size={13} className="mt-0.5 shrink-0" />
                  <span>{canCancel ? t('client.cancelOk') : t('client.cancelNo', { phone: a.business.phone })}</span>
                </div>
              </div>
            ) : (
              <div className="flex flex-col gap-2.5">
                <Button variant="outline" onClick={onRebook}>
                  {t('client.rebook')}
                </Button>
                <div className="text-center text-caption text-ink-muted">
                  {a.status === 'REFUSE' ? t('client.closedNoteRefuse') : t('client.closedNoteOther')}
                </div>
              </div>
            )}
          </>
        )}
      </DialogContent>
    </Dialog>
  )
}

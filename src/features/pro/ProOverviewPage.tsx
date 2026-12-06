import { Fragment, useEffect, useState } from 'react'
import { PageLoading, SectionError, SectionLoading } from '@/components/PageLoading'
import { useTranslation } from 'react-i18next'
import { Navigate, useLocation, useNavigate } from 'react-router-dom'
import { Icon, type IconName } from '@/components/Icon'
import { Button } from '@/components/ui/button'
import { useSession } from '@/hooks/useSession'
import { ApiRequestError } from '@/lib/api'
import { cn } from '@/lib/utils'
import { appointmentStatusClassName } from '@/lib/appointmentStatus'
import { addDaysKey, todayDateKey } from './lib/dateKey'
import { formatApptTime } from '@/lib/formatting'
import * as proApi from './lib/proApi'
import type { DayAgenda, ProAppointment, ProOverview, WeekAgenda } from './lib/proApi'
import { ProLayout } from './ProLayout'
import { GuidedTour } from '@/features/guides/GuidedTour'
import { ProChecklist } from '@/features/guides/ProChecklist'
import { PRO_TOUR } from '@/features/guides/tours'
import { useGuides, useTour } from '@/features/guides/useGuides'

type AgendaView = 'day' | 'week'

// spec §7.7: only a past CONFIRME appointment can be marked, and the mark is reversible — NO_SHOW
// itself also stays eligible so the toggle can flip back.
function isNoShowEligible(a: ProAppointment): boolean {
  return (a.status === 'CONFIRME' && new Date(a.endsAt) < new Date()) || a.status === 'NO_SHOW'
}

export function ProOverviewPage() {
  const { t, i18n } = useTranslation()
  const location = useLocation()
  const navigate = useNavigate()
  const session = useSession()

  const [overview, setOverview] = useState<ProOverview | null>(null)
  const [agendaView, setAgendaView] = useState<AgendaView>('day')
  const [selectedDate, setSelectedDate] = useState(() => todayDateKey())
  const [dayAgenda, setDayAgenda] = useState<DayAgenda | null>(null)
  const [weekAgenda, setWeekAgenda] = useState<WeekAgenda | null>(null)
  const [loading, setLoading] = useState(true)
  const [agendaLoading, setAgendaLoading] = useState(true)
  const [loadError, setLoadError] = useState(false)
  const [toast, setToast] = useState<{ icon: IconName; title: string; body: string } | null>(null)
  const [checklistSettled, setChecklistSettled] = useState(false)

  // First-use guidance: the "getting started" checklist, and the tour, which waits for the page and
  // the checklist to be on screen so it can point at them.
  const isOwner = session.user?.role === 'business_owner'
  const { guides, mark } = useGuides(isOwner)
  const tour = useTour({ key: 'pro-tour', guides, mark, ready: isOwner && !loading && overview !== null && checklistSettled })

  function loadOverview() {
    setLoading(true)
    proApi
      .getOverview()
      .then(setOverview)
      .catch(() => setLoadError(true))
      .finally(() => setLoading(false))
  }

  function loadAgenda() {
    setAgendaLoading(true)
    const request = agendaView === 'day' ? proApi.getDayAgenda(selectedDate) : proApi.getWeekAgenda(selectedDate)
    request
      .then((result) => (result.view === 'day' ? setDayAgenda(result) : setWeekAgenda(result)))
      .catch(() => setLoadError(true))
      .finally(() => setAgendaLoading(false))
  }

  useEffect(() => {
    if (session.user?.role === 'business_owner') loadOverview()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session.user?.role])

  useEffect(() => {
    if (session.user?.role === 'business_owner') loadAgenda()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session.user?.role, agendaView, selectedDate])

  function showToast(icon: IconName, title: string, body: string) {
    setToast({ icon, title, body })
    window.setTimeout(() => setToast(null), 4200)
  }

  async function handleToggleNoShow(appointment: ProAppointment) {
    try {
      if (appointment.status === 'NO_SHOW') {
        await proApi.unmarkNoShow(appointment.id)
      } else {
        await proApi.markNoShow(appointment.id)
        showToast('user-x', t('pro.overview.toasts.noShowMarked.title'), t('pro.overview.toasts.noShowMarked.body'))
      }
      loadAgenda()
    } catch (err) {
      showToast('alert-circle', t('pro.errors.generic'), err instanceof ApiRequestError && err.code === 'READ_ONLY' ? t('pro.readOnlyNotice') : t('pro.errors.generic'))
    }
  }

  // Unreachable is not signed out: wait or retry, never send to the login page on a lost request.
  if (session.loading || session.unreachable) return <PageLoading />
  if (!session.user) return <Navigate to="/connexion" state={{ from: location.pathname }} replace />
  if (session.user.role !== 'business_owner') {
    return (
      <div className="grid min-h-screen place-items-center bg-surface-page px-6 text-center">
        <p className="text-ink-muted">{t('pro.unauthorized')}</p>
      </div>
    )
  }

  const kpis: { icon: IconName; label: string; value: string; sub: string; tone: 'brand' | 'amber' | 'muted' }[] = overview
    ? [
        {
          icon: 'calendar-check',
          label: t('pro.overview.kpis.today.label'),
          value: String(overview.todayConfirmedCount),
          sub: t('pro.overview.kpis.today.sub'),
          tone: 'brand',
        },
        {
          icon: 'inbox',
          label: t('pro.overview.kpis.pending.label'),
          value: String(overview.pendingCount),
          sub: t('pro.overview.kpis.pending.sub'),
          tone: 'amber',
        },
        {
          icon: 'trending-up',
          label: t('pro.overview.kpis.week.label'),
          value: String(overview.weekBookingsCount),
          sub: t('pro.overview.kpis.week.sub'),
          tone: 'muted',
        },
        {
          icon: 'gauge',
          label: t('pro.overview.kpis.fillRate.label'),
          value: `${overview.fillRatePercent}%`,
          sub: t('pro.overview.kpis.fillRate.sub'),
          tone: 'muted',
        },
      ]
    : []

  const agendaLabel =
    agendaView === 'day'
      ? new Intl.DateTimeFormat(i18n.language, { weekday: 'long', day: '2-digit', month: 'long' }).format(new Date(`${selectedDate}T00:00:00`))
      : t('pro.overview.weekOf', {
          date: new Intl.DateTimeFormat(i18n.language, { day: 'numeric', month: 'long' }).format(
            new Date(`${weekAgenda?.weekStart ?? selectedDate}T00:00:00`),
          ),
        })

  return (
    <ProLayout>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-display text-h2 font-semibold tracking-[-.02em] text-ink-strong">{t('pro.overview.title')}</h1>
        <Button variant="outline" size="sm" data-tour="pro-tour-restart" disabled={!tour.canStart} onClick={tour.restart}>
          <Icon name="compass" size={15} aria-hidden="true" />
          {t('guides.common.restart')}
        </Button>
      </div>

      <div className="mt-5">
        <ProChecklist guides={guides} mark={mark} onSettled={() => setChecklistSettled(true)} />
      </div>
      <GuidedTour steps={PRO_TOUR} open={tour.open} onFinish={tour.finish} onDismiss={tour.dismiss} />

      {loading ? (
        <SectionLoading />
      ) : loadError && !overview ? (
        <SectionError
          message={t('pro.errors.generic')}
          onRetry={() => {
            setLoadError(false)
            loadOverview()
            loadAgenda()
          }}
        />
      ) : (
        <div className="mt-5 flex flex-col gap-4">
          <div data-tour="pro-kpis" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {kpis.map((k) => (
              <div key={k.label} className="rounded-2xl border border-border-subtle bg-surface-card p-4 shadow-sm">
                <div className="flex items-center justify-between">
                  <span className="font-mono text-[10px] font-medium tracking-widest text-ink-muted uppercase">{k.label}</span>
                  <span
                    className={cn(
                      'grid size-6.5 place-items-center rounded-md',
                      k.tone === 'brand' && 'bg-surface-brand-soft text-rose-500',
                      k.tone === 'amber' && 'bg-amber-100 text-amber-700',
                      k.tone === 'muted' && 'bg-surface-sunken text-ink-muted',
                    )}
                  >
                    <Icon name={k.icon} size={14} />
                  </span>
                </div>
                <div className="mt-2 font-display text-h2 font-semibold tracking-[-.03em] text-ink-strong">{k.value}</div>
                <div className="text-caption text-ink-muted">{k.sub}</div>
              </div>
            ))}
          </div>

          {overview && overview.pendingCount > 0 && (
            <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-rose-500 bg-surface-brand-soft px-4 py-3.5">
              <span className="grid size-8 shrink-0 place-items-center rounded-pill bg-surface-card text-rose-500">
                <Icon name="inbox" size={16} />
              </span>
              <span className="flex-1 text-body-sm text-ink-strong">{t('pro.overview.pendingBanner', { count: overview.pendingCount })}</span>
              <Button onClick={() => navigate('/pro/demandes')}>{t('pro.overview.seeRequests')}</Button>
            </div>
          )}

          <div data-tour="pro-agenda" className="overflow-hidden rounded-xl border border-border-subtle bg-surface-card shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border-subtle px-4.5 py-3.5">
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  aria-label={t('pro.overview.prev')}
                  onClick={() => setSelectedDate((d) => addDaysKey(d, agendaView === 'day' ? -1 : -7))}
                  className="grid size-8.5 place-items-center rounded-md border border-border-subtle text-ink-strong transition-colors hover:border-rose-500 hover:text-rose-500"
                >
                  <Icon name="chevron-left" size={16} />
                </button>
                <span className="min-w-[150px] text-center text-body-sm font-semibold text-ink-strong capitalize">{agendaLabel}</span>
                <button
                  type="button"
                  aria-label={t('pro.overview.next')}
                  onClick={() => setSelectedDate((d) => addDaysKey(d, agendaView === 'day' ? 1 : 7))}
                  className="grid size-8.5 place-items-center rounded-md border border-border-subtle text-ink-strong transition-colors hover:border-rose-500 hover:text-rose-500"
                >
                  <Icon name="chevron-right" size={16} />
                </button>
              </div>
              <div className="flex overflow-hidden rounded-md border border-border-subtle">
                <button
                  type="button"
                  onClick={() => setAgendaView('day')}
                  className={cn('px-4 py-2 text-body-sm font-semibold', agendaView === 'day' ? 'bg-gradient-brand text-white' : 'text-ink-muted')}
                >
                  {t('pro.overview.dayView')}
                </button>
                <button
                  type="button"
                  onClick={() => setAgendaView('week')}
                  className={cn('px-4 py-2 text-body-sm font-semibold', agendaView === 'week' ? 'bg-gradient-brand text-white' : 'text-ink-muted')}
                >
                  {t('pro.overview.weekView')}
                </button>
              </div>
            </div>

            {agendaLoading ? (
              <SectionLoading />
            ) : agendaView === 'day' ? (
              dayAgenda?.isClosed ? (
                <div className="flex flex-col items-center gap-2.5 px-6 py-10 text-center">
                  <Icon name="calendar-x" size={22} className="text-ink-muted" />
                  <p className="text-body-sm text-ink-muted">{t('pro.overview.closedDay')}</p>
                </div>
              ) : (
                <div className="flex flex-col">
                  {dayAgenda?.rows.map((row) => (
                    <div key={row.time} className="flex gap-3.5 border-b border-border-subtle px-4.5 py-3">
                      <span className="w-12 shrink-0 pt-1 font-mono text-caption text-ink-muted">{row.time}</span>
                      <div className="flex flex-1 flex-col gap-2 py-1">
                        {row.appointments.length === 0 ? (
                          <span className="text-caption text-ink-subtle italic">{t('pro.overview.freeSlot')}</span>
                        ) : (
                          row.appointments.map((a) => (
                            <div
                              key={a.id}
                              className="flex flex-wrap items-center gap-3 rounded-md border border-border-subtle bg-surface-sunken px-3.5 py-2.5"
                            >
                              <div className="min-w-0 flex-1">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="text-body-sm font-semibold text-ink-strong">{a.client.name}</span>
                                  <span
                                    className={cn(
                                      'inline-flex items-center gap-1.5 rounded-pill px-2 py-0.5 text-caption font-semibold',
                                      appointmentStatusClassName(a.status),
                                    )}
                                  >
                                    {t(`pro.status.${a.status}`)}
                                  </span>
                                </div>
                                <div className="text-caption text-ink-muted">
                                  {a.service.name} · {formatApptTime(a.startsAt, i18n.language)}–{formatApptTime(a.endsAt, i18n.language)}
                                </div>
                              </div>
                              <div className="flex shrink-0 items-center gap-2">
                                <a
                                  href={`tel:${a.client.phone}`}
                                  aria-label={t('pro.overview.call')}
                                  className="grid size-8.5 place-items-center rounded-md border border-border-subtle text-ink-muted transition-colors hover:border-rose-500 hover:text-rose-500"
                                >
                                  <Icon name="phone" size={15} />
                                </a>
                                {isNoShowEligible(a) && (
                                  <button
                                    type="button"
                                    onClick={() => handleToggleNoShow(a)}
                                    className={cn(
                                      'flex h-8.5 items-center gap-1.5 rounded-md border px-2.5 text-caption font-semibold',
                                      a.status === 'NO_SHOW' ? 'border-transparent bg-violet-100 text-violet-700' : 'border-border-subtle text-ink-muted',
                                    )}
                                  >
                                    <Icon name="user-x" size={13} />
                                    {a.status === 'NO_SHOW' ? t('pro.overview.noShowDone') : t('pro.overview.markNoShow')}
                                  </button>
                                )}
                              </div>
                            </div>
                          ))
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )
            ) : (
              <div className="overflow-x-auto">
                <div className="grid min-w-[720px] grid-cols-[56px_repeat(7,1fr)]">
                  <div className="border-r border-b border-border-subtle" />
                  {weekAgenda?.days.map((d) => (
                    <div key={d.date} className={cn('border-r border-b border-border-subtle px-2 py-2.5 text-center', d.isClosed && 'bg-surface-sunken')}>
                      <div className="font-mono text-[10px] font-medium tracking-widest text-ink-muted uppercase">
                        {new Intl.DateTimeFormat(i18n.language, { weekday: 'short' }).format(new Date(`${d.date}T00:00:00`))}
                      </div>
                      <div className="font-display text-body font-semibold text-ink-strong">{d.date.slice(8, 10)}</div>
                    </div>
                  ))}
                  {weekAgenda?.rows.map((row) => (
                    <Fragment key={row.time}>
                      <div className="border-r border-b border-border-subtle px-1.5 py-2 text-right font-mono text-caption text-ink-muted">{row.time}</div>
                      {row.cells.map((cell, i) => (
                        <div
                          key={`${row.time}-${cell.date}`}
                          className={cn('min-h-13 border-r border-b border-border-subtle p-1', weekAgenda.days[i]?.isClosed && 'bg-surface-sunken')}
                        >
                          {cell.appointments[0] && (
                            <div className="h-full rounded-md border-l-2 border-rose-500 bg-surface-brand-soft px-2 py-1">
                              <div className="truncate text-caption font-semibold text-ink-strong">{cell.appointments[0].client.name}</div>
                              <div className="truncate text-[11px] text-ink-muted">{cell.appointments[0].service.name}</div>
                              {cell.appointments.length > 1 && <div className="text-[10px] font-semibold text-rose-500">+{cell.appointments.length - 1}</div>}
                            </div>
                          )}
                        </div>
                      ))}
                    </Fragment>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {toast && (
        <div className="fixed inset-x-0 bottom-6 z-50 flex justify-center px-5">
          <div className="flex items-start gap-3 rounded-2xl border border-border-subtle bg-surface-card px-4.5 py-3.5 shadow-xl">
            <span
              className={cn(
                'grid size-8 shrink-0 place-items-center rounded-pill',
                toast.icon === 'alert-circle' ? 'bg-status-danger-bg text-status-danger-fg' : 'bg-surface-brand-soft text-rose-500',
              )}
            >
              <Icon name={toast.icon} size={16} />
            </span>
            <div>
              <div className="text-body-sm font-semibold text-ink-strong">{toast.title}</div>
              <div className="text-caption text-ink-muted">{toast.body}</div>
            </div>
          </div>
        </div>
      )}
    </ProLayout>
  )
}

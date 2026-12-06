import { useEffect, useState } from 'react'
import { PageLoading, SectionError, SectionLoading } from '@/components/PageLoading'
import { useTranslation } from 'react-i18next'
import { Navigate, useLocation } from 'react-router-dom'
import { Icon, type IconName } from '@/components/Icon'
import { Button } from '@/components/ui/button'
import { useSession } from '@/hooks/useSession'
import { ApiRequestError } from '@/lib/api'
import { cn } from '@/lib/utils'
import { ClosureModal } from './components/ClosureModal'
import * as proApi from './lib/proApi'
import type { ProClosure, ProHours } from './lib/proApi'
import { ProLayout } from './ProLayout'
import { recordGuide } from '@/features/guides/lib/guidesApi'

// spec §8.3: reopening a closed day resets it to this default rather than restoring whatever it
// was open at before.
const DEFAULT_OPEN = '08:00'
const DEFAULT_CLOSE = '19:00'

function formatRange(startsOn: string, endsOn: string, locale: string): string {
  const formatter = new Intl.DateTimeFormat(locale, { day: '2-digit', month: 'long', year: 'numeric' })
  const from = formatter.format(new Date(`${startsOn}T00:00:00`))
  if (startsOn === endsOn) return from
  return `${from} – ${formatter.format(new Date(`${endsOn}T00:00:00`))}`
}

function isReadOnlyError(err: unknown): boolean {
  return err instanceof ApiRequestError && err.code === 'READ_ONLY'
}

export function ProSchedulePage() {
  const { t, i18n } = useTranslation()
  const location = useLocation()
  const session = useSession()

  const [hours, setHours] = useState<ProHours[] | null>(null)
  const [closures, setClosures] = useState<ProClosure[] | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState(false)
  const [closureModalOpen, setClosureModalOpen] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [toast, setToast] = useState<{ icon: IconName; title: string; body: string } | null>(null)

  function load() {
    setLoading(true)
    setLoadError(false)
    Promise.all([proApi.getHours(), proApi.getClosures()])
      .then(([h, c]) => {
        setHours(h.hours)
        setClosures(c.closures)
      })
      .catch(() => setLoadError(true))
      .finally(() => setLoading(false))
  }

  useEffect(() => {
    if (session.user?.role === 'business_owner') load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session.user?.role])

  function showToast(icon: IconName, title: string, body: string) {
    setToast({ icon, title, body })
    window.setTimeout(() => setToast(null), 4200)
  }

  function showErrorToast(err: unknown) {
    showToast('alert-circle', t('pro.errors.generic'), isReadOnlyError(err) ? t('pro.readOnlyNotice') : t('pro.errors.generic'))
  }

  async function saveHours(next: ProHours[]) {
    const previous = hours
    setHours(next)
    try {
      await proApi.updateHours(next)
      // Saved hours are checked hours: the "getting started" step ticks itself off.
      recordGuide('pro-hours-reviewed')
      showToast('shield-check', t('pro.schedule.toasts.hoursUpdated.title'), t('pro.schedule.toasts.hoursUpdated.body'))
    } catch (err) {
      setHours(previous)
      showErrorToast(err)
    }
  }

  function handleToggle(weekday: number) {
    if (!hours) return
    const next = hours.map((h) =>
      h.weekday === weekday
        ? h.isClosed
          ? { weekday, isClosed: false, opensAt: DEFAULT_OPEN, closesAt: DEFAULT_CLOSE }
          : { weekday, isClosed: true, opensAt: null, closesAt: null }
        : h,
    )
    saveHours(next)
  }

  function handleTimeChange(weekday: number, field: 'opensAt' | 'closesAt', value: string) {
    if (!hours || !value) return
    const next = hours.map((h) => (h.weekday === weekday ? { ...h, [field]: value } : h))
    saveHours(next)
  }

  async function handleCreateClosure(input: { startsOn: string; endsOn?: string; reason?: string }) {
    setSubmitting(true)
    try {
      const result = await proApi.createClosure(input)
      setClosureModalOpen(false)
      load()
      const title = t('pro.schedule.toasts.holidayCreated.title')
      const body =
        result.overlappingConfirmedCount > 0
          ? t('pro.schedule.toasts.holidayWarningBody', { count: result.overlappingConfirmedCount })
          : t('pro.schedule.toasts.holidayCreated.body')
      showToast('calendar-x', title, body)
    } catch (err) {
      showErrorToast(err)
    } finally {
      setSubmitting(false)
    }
  }

  async function handleDeleteClosure(closure: ProClosure) {
    try {
      await proApi.deleteClosure(closure.id)
      setClosures((prev) => prev?.filter((c) => c.id !== closure.id) ?? null)
      showToast('trash-2', t('pro.schedule.toasts.holidayDeleted.title'), t('pro.schedule.toasts.holidayDeleted.body'))
    } catch (err) {
      showErrorToast(err)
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

  const dayNames = t('pro.schedule.days', { returnObjects: true }) as string[]

  return (
    <ProLayout>
      <h1 className="font-display text-h2 font-semibold tracking-[-.02em] text-ink-strong">{t('pro.schedule.title')}</h1>

      <div className="mt-5 flex flex-col gap-5">
        {loading ? (
          <SectionLoading />
        ) : loadError ? (
          <SectionError message={t('pro.errors.generic')} onRetry={() => window.location.reload()} />
        ) : (
          <>
            <div className="overflow-hidden rounded-xl border border-border-subtle bg-surface-card shadow-sm">
              <div className="border-b border-border-subtle px-4.5 py-3.5 font-mono text-caption font-medium tracking-widest text-rose-500 uppercase">
                {t('pro.schedule.weeklyHours')}
              </div>
              {hours?.map((day) => (
                <div key={day.weekday} className="flex flex-wrap items-center gap-3 border-b border-border-subtle px-4.5 py-3">
                  <span className={cn('w-28 shrink-0 text-body-sm font-semibold', day.isClosed ? 'text-ink-muted' : 'text-ink-strong')}>
                    {dayNames[day.weekday]}
                  </span>
                  <div className={cn('flex flex-1 items-center gap-2', day.isClosed && 'opacity-45')}>
                    <span className="flex min-w-0 flex-1 items-center rounded-md border border-border-subtle bg-surface-sunken px-3 sm:flex-none">
                      <input
                        type="time"
                        aria-label={dayNames[day.weekday]}
                        value={day.opensAt ?? ''}
                        disabled={day.isClosed}
                        onChange={(e) => handleTimeChange(day.weekday, 'opensAt', e.target.value)}
                        className="h-11 w-full min-w-0 border-0 bg-transparent font-mono text-body-sm text-ink-strong outline-none disabled:cursor-not-allowed sm:w-24"
                      />
                    </span>
                    <span className="text-ink-subtle">—</span>
                    <span className="flex min-w-0 flex-1 items-center rounded-md border border-border-subtle bg-surface-sunken px-3 sm:flex-none">
                      <input
                        type="time"
                        aria-label={t('pro.schedule.closesAtLabel', { day: dayNames[day.weekday] })}
                        value={day.closesAt ?? ''}
                        disabled={day.isClosed}
                        onChange={(e) => handleTimeChange(day.weekday, 'closesAt', e.target.value)}
                        className="h-11 w-full min-w-0 border-0 bg-transparent font-mono text-body-sm text-ink-strong outline-none disabled:cursor-not-allowed sm:w-24"
                      />
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleToggle(day.weekday)}
                    className={cn('flex shrink-0 items-center gap-2 text-body-sm font-semibold', day.isClosed ? 'text-ink-muted' : 'text-rose-500')}
                  >
                    <span className={cn('relative block h-5.75 w-10 rounded-pill transition-colors', day.isClosed ? 'bg-border-subtle' : 'bg-rose-500')}>
                      <span
                        className={cn(
                          'absolute top-[2.5px] size-4.5 rounded-pill bg-white shadow transition-[left]',
                          day.isClosed ? 'left-[2.5px]' : 'left-[19.5px]',
                        )}
                      />
                    </span>
                    {day.isClosed ? t('pro.schedule.closedLabel') : t('pro.schedule.openLabel')}
                  </button>
                </div>
              ))}
              <div className="flex items-start gap-2.5 bg-surface-sunken px-4.5 py-3.5 text-body-sm text-ink-muted">
                <Icon name="shield-check" size={16} className="mt-0.5 shrink-0 text-rose-500" />
                <span>{t('pro.schedule.bufferNote')}</span>
              </div>
            </div>

            <div className="overflow-hidden rounded-xl border border-border-subtle bg-surface-card shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border-subtle px-4.5 py-3.5">
                <span className="font-mono text-caption font-medium tracking-widest text-rose-500 uppercase">{t('pro.schedule.holidays')}</span>
                <Button variant="outline" onClick={() => setClosureModalOpen(true)}>
                  <Icon name="calendar-plus" size={16} />
                  {t('pro.schedule.addHoliday')}
                </Button>
              </div>
              {closures && closures.length > 0 ? (
                closures.map((c) => (
                  <div key={c.id} className="flex items-center gap-3.5 border-b border-border-subtle px-4.5 py-3.5">
                    <span className="grid size-9 shrink-0 place-items-center rounded-md bg-surface-brand-soft text-rose-500">
                      <Icon name="calendar-x" size={16} />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="text-body-sm font-semibold text-ink-strong">{formatRange(c.startsOn, c.endsOn, i18n.language)}</div>
                      {c.reason && <div className="text-caption text-ink-muted">{c.reason}</div>}
                    </div>
                    <button
                      type="button"
                      onClick={() => handleDeleteClosure(c)}
                      aria-label={t('pro.schedule.remove')}
                      className="grid size-9 shrink-0 place-items-center rounded-md border border-border-subtle text-ink-muted transition-colors hover:border-status-danger-fg hover:text-status-danger-fg"
                    >
                      <Icon name="trash-2" size={16} />
                    </button>
                  </div>
                ))
              ) : (
                <div className="flex flex-col items-center gap-2.5 px-6 py-8 text-center">
                  <span className="grid size-11 place-items-center rounded-pill bg-surface-sunken text-ink-muted">
                    <Icon name="calendar-check" size={20} />
                  </span>
                  <div className="text-body font-semibold text-ink-strong">{t('pro.schedule.empty.title')}</div>
                  <p className="max-w-[38ch] text-body-sm text-ink-muted">{t('pro.schedule.empty.body')}</p>
                </div>
              )}
            </div>
          </>
        )}
      </div>

      <ClosureModal open={closureModalOpen} submitting={submitting} onOpenChange={setClosureModalOpen} onSubmit={handleCreateClosure} />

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

import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Navigate, useLocation, useNavigate } from 'react-router-dom'
import { Icon, type IconName } from '@/components/Icon'
import { Logo } from '@/components/Logo'
import { Avatar } from '@/components/ui/avatar'
import { Button } from '@/components/ui/button'
import * as authApi from '@/features/auth/lib/authApi'
import { useSession } from '@/hooks/useSession'
import { useTheme } from '@/hooks/useTheme'
import { ApiRequestError } from '@/lib/api'
import { cn } from '@/lib/utils'
import { GuidedTour } from '@/features/guides/GuidedTour'
import { CLIENT_TOUR } from '@/features/guides/tours'
import { useGuides, useTour } from '@/features/guides/useGuides'
import { AppointmentCard } from './components/AppointmentCard'
import { AppointmentDetailModal } from './components/AppointmentDetailModal'
import * as clientApi from './lib/clientApi'
import type { AppointmentTab, ClientAppointment } from './lib/clientApi'

const TABS: AppointmentTab[] = ['upcoming', 'confirmed', 'past', 'cancelled']
const EMPTY_ICON: Record<AppointmentTab, IconName> = {
  upcoming: 'calendar-plus',
  confirmed: 'calendar-check',
  past: 'history',
  cancelled: 'calendar-x',
}

export function ClientAppointmentsPage() {
  const { t, i18n } = useTranslation()
  const location = useLocation()
  const navigate = useNavigate()
  const session = useSession()
  const { theme, toggleTheme } = useTheme()

  const [tab, setTab] = useState<AppointmentTab>('upcoming')
  const [appointments, setAppointments] = useState<ClientAppointment[] | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState(false)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState<'reschedule' | 'cancel' | 'accept' | 'decline' | null>(null)
  const [toast, setToast] = useState<{ icon: IconName; title: string; body: string } | null>(null)

  const isClient = session.user?.role === 'client'
  const { guides, mark } = useGuides(isClient)
  const tour = useTour({ key: 'client-tour', guides, mark, ready: isClient && !loading })

  function load(nextTab: AppointmentTab) {
    setLoading(true)
    setLoadError(false)
    clientApi
      .getMyAppointments(nextTab)
      .then((result) => setAppointments(result.appointments))
      .catch(() => setLoadError(true))
      .finally(() => setLoading(false))
  }

  useEffect(() => {
    if (session.user?.role === 'client') load(tab)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, session.user?.role])

  function showToast(icon: IconName, title: string, body: string) {
    setToast({ icon, title, body })
    window.setTimeout(() => setToast(null), 4200)
  }

  const selected = appointments?.find((a) => a.id === selectedId) ?? null

  async function handleReschedule() {
    if (!selected) return
    setSubmitting('reschedule')
    try {
      await clientApi.requestReschedule(selected.id)
      setSelectedId(null)
      showToast('calendar-clock', t('client.toasts.reschedule.title'), t('client.toasts.reschedule.body'))
    } catch {
      showToast('alert-circle', t('client.errors.generic'), t('client.errors.generic'))
    } finally {
      setSubmitting(null)
    }
  }

  async function handleCancel() {
    if (!selected) return
    setSubmitting('cancel')
    try {
      await clientApi.cancelMyAppointment(selected.id)
      setAppointments((prev) => prev?.filter((a) => a.id !== selected.id) ?? null)
      setSelectedId(null)
      showToast('check', t('client.toasts.cancel.title'), t('client.toasts.cancel.body'))
    } catch (err) {
      const message = err instanceof ApiRequestError && err.code === 'CANCEL_WINDOW_CLOSED' ? t('client.cancelNo', { phone: selected.business.phone }) : t('client.errors.generic')
      showToast('alert-circle', t('client.errors.generic'), message)
    } finally {
      setSubmitting(null)
    }
  }

  async function handleAcceptProposal() {
    if (!selected) return
    setSubmitting('accept')
    try {
      await clientApi.acceptProposal(selected.id)
      setAppointments((prev) => prev?.filter((a) => a.id !== selected.id) ?? null)
      setSelectedId(null)
      showToast('check', t('client.toasts.accept.title'), t('client.toasts.accept.body'))
    } catch {
      showToast('alert-circle', t('client.errors.generic'), t('client.errors.generic'))
    } finally {
      setSubmitting(null)
    }
  }

  async function handleDeclineProposal() {
    if (!selected) return
    setSubmitting('decline')
    try {
      await clientApi.cancelMyAppointment(selected.id)
      setAppointments((prev) => prev?.filter((a) => a.id !== selected.id) ?? null)
      setSelectedId(null)
      showToast('calendar-x', t('client.toasts.decline.title'), t('client.toasts.decline.body'))
    } catch {
      showToast('alert-circle', t('client.errors.generic'), t('client.errors.generic'))
    } finally {
      setSubmitting(null)
    }
  }

  function handleRebook() {
    if (!selected) return
    navigate(`/${selected.business.slug}`)
  }

  async function handleLogout() {
    await authApi.logout().catch(() => undefined)
    await session.refresh()
    navigate('/connexion')
  }

  if (session.loading) return null
  if (!session.user) return <Navigate to="/connexion" state={{ from: location.pathname }} replace />
  if (session.user.role !== 'client') {
    return (
      <div className="grid min-h-screen place-items-center bg-surface-page px-6 text-center">
        <p className="text-ink-muted">{t('client.unauthorized')}</p>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-surface-sunken">
      <header className="sticky top-0 z-20 border-b border-border-subtle bg-surface-page/85 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-(--container-max) items-center justify-between gap-4 px-6">
          <Logo size={24} />
          <div className="flex items-center gap-2.5">
            <div className="flex overflow-hidden rounded-md border border-border-subtle font-mono text-caption font-medium">
              <button
                type="button"
                onClick={() => i18n.changeLanguage('fr')}
                className={cn('px-2.5 py-1.5', i18n.language === 'fr' ? 'bg-rose-500 text-white' : 'text-ink-muted')}
              >
                FR
              </button>
              <button
                type="button"
                onClick={() => i18n.changeLanguage('en')}
                className={cn('px-2.5 py-1.5', i18n.language === 'en' ? 'bg-rose-500 text-white' : 'text-ink-muted')}
              >
                EN
              </button>
            </div>
            <button
              type="button"
              onClick={toggleTheme}
              aria-label="Theme"
              className="grid size-9 place-items-center rounded-md border border-border-subtle text-ink-muted transition-colors hover:border-rose-500 hover:text-rose-500"
            >
              <Icon name={theme === 'dark' ? 'sun' : 'moon'} size={17} />
            </button>
            <div className="flex items-center gap-2.5 border-l border-border-subtle pl-3">
              <Avatar name={session.user.fullName} size={30} />
              <span className="hidden text-body-sm font-semibold text-ink-strong sm:inline">{session.user.fullName}</span>
              <button
                type="button"
                onClick={handleLogout}
                aria-label={t('client.logout')}
                className="grid size-9 place-items-center rounded-md text-ink-muted transition-colors hover:text-rose-500"
              >
                <Icon name="log-out" size={17} />
              </button>
            </div>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-(--container-max) px-6 py-8">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <div className="font-mono text-caption font-medium tracking-widest text-rose-500 uppercase">{t('client.overline')}</div>
            <h1 className="mt-2 font-display text-h1 font-semibold tracking-[-.035em] text-ink-strong">{t('client.pageTitle')}</h1>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <Button variant="outline" size="sm" data-tour="client-tour-restart" disabled={!tour.canStart} onClick={tour.restart}>
              <Icon name="compass" size={15} aria-hidden="true" />
              {t('guides.common.restart')}
            </Button>
            <Button asChild data-tour="client-new-booking">
              <a href="/recherche">
                <Icon name="search" size={16} />
                {t('client.newBooking')}
              </a>
            </Button>
          </div>
        </div>
        <GuidedTour steps={CLIENT_TOUR} open={tour.open} onFinish={tour.finish} onDismiss={tour.dismiss} />

        <div data-tour="client-tabs" className="mt-5 flex gap-2 overflow-x-auto pb-1">
          {TABS.map((k) => (
            <button
              key={k}
              type="button"
              onClick={() => setTab(k)}
              className={cn(
                'flex flex-none items-center gap-2 rounded-pill border px-4 py-2 text-body-sm font-semibold transition-colors',
                tab === k ? 'border-transparent bg-gradient-brand text-white' : 'border-border-subtle bg-surface-card text-ink-strong',
              )}
            >
              {t(`client.tabs.${k}`)}
            </button>
          ))}
        </div>

        <div data-tour="client-list" className="mt-4 flex flex-col gap-3.5">
          {loading ? (
            <div className="py-10 text-center text-body-sm text-ink-muted">…</div>
          ) : loadError ? (
            <div className="py-10 text-center text-body-sm text-status-danger-fg">{t('client.errors.generic')}</div>
          ) : appointments && appointments.length > 0 ? (
            appointments.map((a) => <AppointmentCard key={a.id} appointment={a} onClick={() => setSelectedId(a.id)} />)
          ) : (
            <div className="flex flex-col items-center gap-3.5 rounded-2xl border border-dashed border-border-subtle bg-surface-card px-8 py-14 text-center">
              <span className="grid size-14 place-items-center rounded-pill bg-surface-brand-soft text-rose-500">
                <Icon name={EMPTY_ICON[tab]} size={24} />
              </span>
              <div className="font-display text-h3 font-semibold tracking-[-.02em] text-ink-strong">{t(`client.empty.${tab}.title`)}</div>
              <p className="max-w-[40ch] text-body-sm text-ink-muted">{t(`client.empty.${tab}.body`)}</p>
              <Button asChild className="mt-1">
                <a href="/recherche">
                  <Icon name="search" size={16} />
                  {t('client.emptyCta')}
                </a>
              </Button>
            </div>
          )}
        </div>
      </main>

      <AppointmentDetailModal
        appointment={selected}
        submitting={submitting}
        onOpenChange={(open) => !open && setSelectedId(null)}
        onReschedule={handleReschedule}
        onCancel={handleCancel}
        onAcceptProposal={handleAcceptProposal}
        onDeclineProposal={handleDeclineProposal}
        onRebook={handleRebook}
      />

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
    </div>
  )
}

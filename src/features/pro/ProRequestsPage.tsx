import { useEffect, useState } from 'react'
import { PageLoading, SectionError, SectionLoading } from '@/components/PageLoading'
import { useTranslation } from 'react-i18next'
import { Navigate, useLocation } from 'react-router-dom'
import { Icon, type IconName } from '@/components/Icon'
import { useSession } from '@/hooks/useSession'
import { ApiRequestError } from '@/lib/api'
import { cn } from '@/lib/utils'
import { DeclineModal } from './components/DeclineModal'
import { ProposeModal } from './components/ProposeModal'
import { RequestCard } from './components/RequestCard'
import * as proApi from './lib/proApi'
import type { ProAppointment } from './lib/proApi'
import { ProLayout } from './ProLayout'

type Tab = 'pending' | 'history'
type ModalState = { type: 'decline' | 'propose'; appointment: ProAppointment } | null

export function ProRequestsPage() {
  const { t } = useTranslation()
  const location = useLocation()
  const session = useSession()

  const [tab, setTab] = useState<Tab>('pending')
  const [requests, setRequests] = useState<ProAppointment[] | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState(false)
  const [modal, setModal] = useState<ModalState>(null)
  const [submitting, setSubmitting] = useState(false)
  const [toast, setToast] = useState<{ icon: IconName; title: string; body: string; tone: 'ok' | 'err' | 'default' } | null>(null)

  function loadRequests(nextTab: Tab) {
    setLoading(true)
    setLoadError(false)
    proApi
      .getRequests(nextTab)
      .then((result) => setRequests(result.appointments))
      .catch(() => setLoadError(true))
      .finally(() => setLoading(false))
  }

  useEffect(() => {
    if (session.user?.role === 'business_owner') loadRequests(tab)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, session.user?.role])

  function showToast(icon: IconName, title: string, body: string, tone: 'ok' | 'err' | 'default' = 'default') {
    setToast({ icon, title, body, tone })
    window.setTimeout(() => setToast(null), 4200)
  }

  function describeError(err: unknown): string {
    if (err instanceof ApiRequestError && err.code === 'READ_ONLY') return t('pro.readOnlyNotice')
    return t('pro.errors.generic')
  }

  async function handleConfirm(appointment: ProAppointment) {
    try {
      await proApi.confirmAppointment(appointment.id)
      setRequests((prev) => prev?.filter((r) => r.id !== appointment.id) ?? null)
      showToast('check', t('pro.toasts.confirm.title'), t('pro.toasts.confirm.body'), 'ok')
    } catch (err) {
      showToast('alert-circle', t('pro.errors.generic'), describeError(err), 'err')
    }
  }

  async function handleDecline(reason: string) {
    if (!modal) return
    setSubmitting(true)
    try {
      await proApi.declineAppointment(modal.appointment.id, reason)
      setRequests((prev) => prev?.filter((r) => r.id !== modal.appointment.id) ?? null)
      setModal(null)
      showToast('x', t('pro.toasts.refuse.title'), t('pro.toasts.refuse.body'), 'err')
    } catch (err) {
      showToast('alert-circle', t('pro.errors.generic'), describeError(err), 'err')
    } finally {
      setSubmitting(false)
    }
  }

  async function handlePropose(date: string, time: string) {
    if (!modal) return
    setSubmitting(true)
    try {
      await proApi.proposeAppointment(modal.appointment.id, { date, time })
      setRequests((prev) => prev?.filter((r) => r.id !== modal.appointment.id) ?? null)
      setModal(null)
      showToast('calendar-clock', t('pro.toasts.propose.title'), t('pro.toasts.propose.body'))
    } catch (err) {
      showToast('alert-circle', t('pro.errors.generic'), describeError(err), 'err')
    } finally {
      setSubmitting(false)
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

  return (
    <ProLayout>
      <h1 className="font-display text-h2 font-semibold tracking-[-.02em] text-ink-strong">{t('pro.title')}</h1>

      <div className="mt-5 flex gap-2 overflow-x-auto pb-1">
        {(['pending', 'history'] as const).map((k) => (
          <button
            key={k}
            type="button"
            onClick={() => setTab(k)}
            className={cn(
              'flex flex-none items-center gap-2 rounded-pill border px-4 py-2 text-body-sm font-semibold transition-colors',
              tab === k ? 'border-transparent bg-gradient-brand text-ink-on-brand' : 'border-border-subtle bg-surface-card text-ink-strong',
            )}
          >
            {t(`pro.tabs.${k}`)}
          </button>
        ))}
      </div>

      <div className="mt-4 flex flex-col gap-3">
        {loading ? (
          <SectionLoading />
        ) : loadError ? (
          <SectionError message={t('pro.errors.generic')} onRetry={() => window.location.reload()} />
        ) : requests && requests.length > 0 ? (
          requests.map((r) => (
            <RequestCard
              key={r.id}
              appointment={r}
              onConfirm={() => handleConfirm(r)}
              onDecline={() => setModal({ type: 'decline', appointment: r })}
              onPropose={() => setModal({ type: 'propose', appointment: r })}
            />
          ))
        ) : (
          <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-border-subtle bg-surface-card px-8 py-13 text-center">
            <span className="grid size-13.5 place-items-center rounded-pill bg-status-success-bg text-status-success-fg">
              <Icon name="inbox" size={22} />
            </span>
            <div className="font-display text-h3 font-semibold tracking-[-.02em] text-ink-strong">{t('pro.empty.title')}</div>
            <p className="max-w-[40ch] text-body-sm text-ink-muted">{t('pro.empty.body')}</p>
          </div>
        )}
      </div>

      <DeclineModal
        open={modal?.type === 'decline'}
        submitting={submitting}
        onOpenChange={(open) => !open && setModal(null)}
        onSubmit={handleDecline}
      />
      <ProposeModal
        open={modal?.type === 'propose'}
        appointment={modal?.appointment ?? null}
        submitting={submitting}
        onOpenChange={(open) => !open && setModal(null)}
        onSubmit={handlePropose}
      />

      {toast && (
        <div className="fixed inset-x-0 bottom-6 z-50 flex justify-center px-5">
          <div className="flex items-start gap-3 rounded-2xl border border-border-subtle bg-surface-card px-4.5 py-3.5 shadow-xl">
            <span
              className={cn(
                'grid size-8 shrink-0 place-items-center rounded-pill',
                toast.tone === 'ok' && 'bg-status-success-bg text-status-success-fg',
                toast.tone === 'err' && 'bg-status-danger-bg text-status-danger-fg',
                toast.tone === 'default' && 'bg-surface-brand-soft text-rose-500',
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

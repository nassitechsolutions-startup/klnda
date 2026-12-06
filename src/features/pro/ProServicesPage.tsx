import { useEffect, useState } from 'react'
import { PageLoading, SectionError, SectionLoading } from '@/components/PageLoading'
import { useTranslation } from 'react-i18next'
import { Navigate, useLocation } from 'react-router-dom'
import { Icon, type IconName } from '@/components/Icon'
import { Button } from '@/components/ui/button'
import { formatFcfa } from '@/lib/currency'
import { useSession } from '@/hooks/useSession'
import { ApiRequestError } from '@/lib/api'
import { cn } from '@/lib/utils'
import { ServiceModal } from './components/ServiceModal'
import * as proApi from './lib/proApi'
import type { ProService } from './lib/proApi'
import { ProLayout } from './ProLayout'

export function ProServicesPage() {
  const { t } = useTranslation()
  const location = useLocation()
  const session = useSession()

  const [services, setServices] = useState<ProService[] | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState(false)
  const [modalService, setModalService] = useState<ProService | null | undefined>(undefined) // undefined = closed, null = add, ProService = edit
  const [submitting, setSubmitting] = useState(false)
  const [toast, setToast] = useState<{ icon: IconName; title: string; body: string } | null>(null)

  function load() {
    setLoading(true)
    setLoadError(false)
    proApi
      .getServices()
      .then((result) => setServices(result.services))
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

  async function handleSubmit(input: { name: string; durationMinutes: number; priceXaf: number }) {
    setSubmitting(true)
    try {
      if (modalService) {
        await proApi.updateService(modalService.id, input)
        showToast('sparkles', t('pro.services.toasts.updated.title'), t('pro.services.toasts.updated.body'))
      } else {
        await proApi.createService(input)
        showToast('sparkles', t('pro.services.toasts.created.title'), t('pro.services.toasts.created.body'))
      }
      setModalService(undefined)
      load()
    } catch (err) {
      showToast('alert-circle', t('pro.errors.generic'), err instanceof ApiRequestError && err.code === 'READ_ONLY' ? t('pro.readOnlyNotice') : t('pro.errors.generic'))
    } finally {
      setSubmitting(false)
    }
  }

  async function handleDelete(service: ProService) {
    try {
      await proApi.deleteService(service.id)
      setServices((prev) => prev?.filter((s) => s.id !== service.id) ?? null)
      showToast('trash-2', t('pro.services.toasts.deleted.title'), t('pro.services.toasts.deleted.body'))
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

  return (
    <ProLayout>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-display text-h2 font-semibold tracking-[-.02em] text-ink-strong">{t('pro.services.title')}</h1>
        {services && services.length > 0 && (
          <Button onClick={() => setModalService(null)}>
            <Icon name="plus" size={16} />
            {t('pro.services.add')}
          </Button>
        )}
      </div>
      {services && services.length > 0 && (
        <p className="mt-1 text-body-sm text-ink-muted">{t('pro.services.count', { count: services.length })}</p>
      )}

      <div className="mt-5 flex flex-col gap-2.5">
        {loading ? (
          <SectionLoading />
        ) : loadError ? (
          <SectionError message={t('pro.errors.generic')} onRetry={() => window.location.reload()} />
        ) : services && services.length > 0 ? (
          services.map((s) => (
            // On a phone the price and the actions go on their own row: side by side with the name
            // they used to print over it.
            <div key={s.id} className="flex flex-wrap items-center gap-x-3.5 gap-y-3 rounded-xl border border-border-subtle bg-surface-card p-4 shadow-sm">
              <span className="grid size-10 shrink-0 place-items-center rounded-md bg-surface-brand-soft text-rose-500">
                <Icon name="sparkles" size={18} />
              </span>
              <div className="min-w-0 flex-1">
                <div className="text-body font-semibold break-words text-ink-strong">{s.name}</div>
                <div className="mt-0.5 flex flex-wrap items-center gap-x-3 text-body-sm text-ink-muted">
                  <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                    <Icon name="clock" size={14} />
                    {s.durationMinutes} min
                  </span>
                  <span>·</span>
                  <span className="whitespace-nowrap">{t('pro.services.bookings', { count: s.bookingCount })}</span>
                </div>
              </div>
              <div className="flex w-full items-center gap-3 border-t border-border-subtle pt-3 sm:w-auto sm:shrink-0 sm:border-0 sm:pt-0">
                <span className="flex-1 font-display text-h4 font-semibold tracking-[-.02em] whitespace-nowrap text-ink-strong sm:flex-none">{formatFcfa(s.priceXaf)}</span>
                <button
                  type="button"
                  onClick={() => setModalService(s)}
                  aria-label={t('pro.services.edit')}
                  className="grid size-10 place-items-center rounded-md border border-border-subtle text-ink-muted transition-colors hover:border-rose-500 hover:text-rose-500"
                >
                  <Icon name="pencil" size={16} />
                </button>
                <button
                  type="button"
                  onClick={() => handleDelete(s)}
                  aria-label={t('pro.services.remove')}
                  className="grid size-10 place-items-center rounded-md border border-border-subtle text-ink-muted transition-colors hover:border-status-danger-fg hover:text-status-danger-fg"
                >
                  <Icon name="trash-2" size={16} />
                </button>
              </div>
            </div>
          ))
        ) : (
          <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-border-subtle bg-surface-card px-8 py-13 text-center">
            <span className="grid size-13.5 place-items-center rounded-pill bg-surface-brand-soft text-rose-500">
              <Icon name="sparkles" size={22} />
            </span>
            <div className="font-display text-h3 font-semibold tracking-[-.02em] text-ink-strong">{t('pro.services.empty.title')}</div>
            <p className="max-w-[42ch] text-body-sm text-ink-muted">{t('pro.services.empty.body')}</p>
            <Button className="mt-1" onClick={() => setModalService(null)}>
              <Icon name="plus" size={16} />
              {t('pro.services.add')}
            </Button>
          </div>
        )}
      </div>

      <ServiceModal
        open={modalService !== undefined}
        service={modalService ?? null}
        submitting={submitting}
        onOpenChange={(open) => !open && setModalService(undefined)}
        onSubmit={handleSubmit}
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
    </ProLayout>
  )
}

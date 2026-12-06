import { useEffect, useState } from 'react'
import { PageLoading, SectionLoading } from '@/components/PageLoading'
import { useTranslation } from 'react-i18next'
import { Navigate, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { Icon, type IconName } from '@/components/Icon'
import { Avatar } from '@/components/ui/avatar'
import { useSession } from '@/hooks/useSession'
import { formatFcfa } from '@/lib/currency'
import { formatDate } from '@/lib/formatting'
import { cn } from '@/lib/utils'
import { AdminLayout } from './AdminLayout'
import { CutAccessModal } from './components/CutAccessModal'
import * as adminSubscriptionsApi from './lib/adminSubscriptionsApi'
import type { AdminSubscriptionDetail, AdminSubscriptionListItem, AdminSubscriptionListResponse, SubStatus } from './lib/adminSubscriptionsApi'
import { adminSubscriptionStatusClassName } from './lib/subscriptionStatus'

const STATUS_FILTERS: (SubStatus | 'all')[] = ['all', 'ESSAI', 'ACTIF', 'IMPAYE', 'COUPE']

function statusLabel(t: ReturnType<typeof useTranslation>['t'], status: SubStatus | 'all'): string {
  return status === 'all' ? t('admin.subscriptions.filters.all') : t(`admin.subscriptions.statusLabels.${status}`)
}

function SubscriptionListView({
  data,
  loading,
  statusFilter,
  onStatusFilter,
  onOpen,
  onRelaunch,
  onCut,
  relaunchingId,
}: {
  data: AdminSubscriptionListResponse | null
  loading: boolean
  statusFilter: SubStatus | 'all'
  onStatusFilter: (status: SubStatus | 'all') => void
  onOpen: (item: AdminSubscriptionListItem) => void
  onRelaunch: (item: AdminSubscriptionListItem) => void
  onCut: (item: AdminSubscriptionListItem) => void
  relaunchingId: string | null
}) {
  const { t, i18n } = useTranslation()

  const kpis: { icon: IconName; label: string; value: string; sub: string; tone: 'brand' | 'danger' | 'muted' }[] = data
    ? [
        {
          icon: 'credit-card',
          label: t('admin.subscriptions.kpis.recurring'),
          value: formatFcfa(data.kpis.recurringMonthlyXaf),
          sub: t('admin.subscriptions.kpis.recurringSub', { count: data.kpis.activeCount }),
          tone: 'brand',
        },
        {
          icon: 'alert-triangle',
          label: t('admin.subscriptions.kpis.impaye'),
          value: String(data.kpis.impayeCount),
          sub: t('admin.subscriptions.kpis.impayeSub'),
          tone: 'danger',
        },
        {
          icon: 'clock',
          label: t('admin.subscriptions.kpis.trial'),
          value: String(data.kpis.trialCount),
          sub:
            data.kpis.trialEndingThisWeekCount > 0
              ? t('admin.subscriptions.kpis.trialSub', { count: data.kpis.trialEndingThisWeekCount })
              : t('admin.subscriptions.kpis.trialSubEmpty'),
          tone: 'muted',
        },
      ]
    : []

  return (
    <>
      <h1 className="font-display text-h2 font-semibold tracking-[-.02em] text-ink-strong">{t('admin.subscriptions.title')}</h1>

      <div className="mt-5 flex flex-col gap-3">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          {kpis.map((k) => (
            <div key={k.label} className="rounded-2xl border border-border-subtle bg-surface-card p-4 shadow-sm">
              <div className="flex items-center justify-between">
                <span className="font-mono text-[10px] font-medium tracking-widest text-ink-muted uppercase">{k.label}</span>
                <span
                  className={cn(
                    'grid size-6.5 place-items-center rounded-md',
                    k.tone === 'brand' && 'bg-surface-brand-soft text-rose-500',
                    k.tone === 'danger' && 'bg-status-danger-bg text-status-danger-fg',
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

        <div className="flex flex-wrap gap-1.5">
          {STATUS_FILTERS.map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => onStatusFilter(s)}
              className={cn(
                'rounded-pill border px-3 py-1.5 text-caption font-semibold',
                statusFilter === s ? 'border-rose-500 bg-rose-500 text-white' : 'border-border-subtle bg-surface-card text-ink-strong',
              )}
            >
              {statusLabel(t, s)} · {data?.counts[s] ?? 0}
            </button>
          ))}
        </div>

        {loading ? (
          <SectionLoading />
        ) : !data || data.subscriptions.length === 0 ? (
          <div className="flex flex-col items-center gap-2 rounded-2xl border border-border-subtle bg-surface-card py-14 text-center">
            <Icon name="credit-card" size={28} className="text-ink-subtle" />
            <div className="font-display text-body font-semibold text-ink-strong">{t('admin.subscriptions.empty.title')}</div>
            <p className="max-w-sm text-body-sm text-ink-muted">{t('admin.subscriptions.empty.body')}</p>
          </div>
        ) : (
          <div className="overflow-hidden rounded-2xl border border-border-subtle bg-surface-card">
            {data.subscriptions.map((s) => (
              <div
                key={s.id}
                className={cn('flex flex-wrap items-center gap-3 border-b border-border-subtle px-4 py-3.5 last:border-b-0', s.status === 'IMPAYE' && 'bg-status-danger-bg/40')}
              >
                {/* The name keeps a full row on a phone; the status and actions go underneath. */}
                <button type="button" onClick={() => onOpen(s)} className="flex min-w-0 flex-1 basis-full items-center gap-3 text-left sm:basis-0">
                  <Avatar name={s.businessName} size={38} />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-body-sm font-semibold text-ink-strong">{s.businessName}</div>
                    <div className="truncate font-mono text-caption text-ink-muted">{t(`admin.subscriptions.planLabels.${s.plan}`)}</div>
                  </div>
                </button>
                <span className={cn('ml-12.5 rounded-pill px-2.5 py-1 text-caption font-semibold sm:ml-0', adminSubscriptionStatusClassName(s.status))}>
                  {t(`admin.subscriptions.statusLabels.${s.status}`)}
                </span>
                <span className="hidden w-28 shrink-0 font-mono text-caption text-ink-muted sm:block">
                  {s.nextDueOn ? formatDate(s.nextDueOn, i18n.language) : '—'}
                </span>
                <span className="hidden w-24 shrink-0 text-right font-mono text-body-sm font-semibold text-ink-strong sm:block">{formatFcfa(s.amountXaf)}</span>
                <div className="ml-auto flex shrink-0 gap-1.5 sm:ml-0">
                  {s.status === 'IMPAYE' ? (
                    <>
                      <button
                        type="button"
                        onClick={() => onRelaunch(s)}
                        disabled={relaunchingId === s.id}
                        className="flex h-9 items-center gap-1.5 rounded-md border border-border-subtle px-3 text-caption font-semibold text-ink-strong hover:border-rose-500 hover:text-rose-500"
                      >
                        <Icon name="bell" size={14} />
                        {t('admin.subscriptions.relaunch')}
                      </button>
                      <button
                        type="button"
                        onClick={() => onCut(s)}
                        className="flex h-9 items-center gap-1.5 rounded-md border border-status-danger-fg px-3 text-caption font-semibold text-status-danger-fg hover:bg-status-danger-bg"
                      >
                        {t('admin.subscriptions.cutAccess')}
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={() => onOpen(s)}
                      className="flex h-9 items-center gap-1.5 rounded-md border border-border-subtle px-3 text-caption font-semibold text-ink-muted hover:border-rose-500 hover:text-rose-500"
                    >
                      {t('admin.subscriptions.detailCta')}
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </>
  )
}

export function AdminSubscriptionsPage() {
  const { t, i18n } = useTranslation()
  const location = useLocation()
  const navigate = useNavigate()
  const session = useSession()
  const { id } = useParams<{ id?: string }>()
  const [searchParams] = useSearchParams()

  // spec §13.2: the overview's impayés shortcut card links here with ?status=IMPAYE.
  const initialStatus = searchParams.get('status')
  const [statusFilter, setStatusFilter] = useState<SubStatus | 'all'>(
    initialStatus && STATUS_FILTERS.includes(initialStatus as SubStatus) ? (initialStatus as SubStatus) : 'all',
  )
  const [list, setList] = useState<AdminSubscriptionListResponse | null>(null)
  const [listLoading, setListLoading] = useState(true)
  const [relaunchingId, setRelaunchingId] = useState<string | null>(null)

  const [detail, setDetail] = useState<AdminSubscriptionDetail | null>(null)
  const [detailLoading, setDetailLoading] = useState(true)
  const [detailError, setDetailError] = useState(false)

  const [cutModalOpen, setCutModalOpen] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [toast, setToast] = useState<{ icon: IconName; title: string; body: string } | null>(null)

  const isAdmin = session.user?.role === 'admin' || session.user?.role === 'superadmin'

  function loadList(status: SubStatus | 'all') {
    setListLoading(true)
    adminSubscriptionsApi
      .getSubscriptions(status)
      .then(setList)
      .catch(() => setList(null))
      .finally(() => setListLoading(false))
  }

  function loadDetail(subId: string) {
    setDetailLoading(true)
    setDetailError(false)
    adminSubscriptionsApi
      .getSubscriptionDetail(subId)
      .then(setDetail)
      .catch(() => setDetailError(true))
      .finally(() => setDetailLoading(false))
  }

  useEffect(() => {
    if (!isAdmin || id) return
    loadList(statusFilter)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAdmin, id, statusFilter])

  useEffect(() => {
    if (!isAdmin || !id) return
    loadDetail(id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAdmin, id])

  function showToast(icon: IconName, title: string, body: string) {
    setToast({ icon, title, body })
    window.setTimeout(() => setToast(null), 4200)
  }

  function showErrorToast() {
    showToast('alert-circle', t('admin.errors.generic'), t('admin.errors.generic'))
  }

  async function handleRelaunch(item: { id: string }) {
    setRelaunchingId(item.id)
    try {
      await adminSubscriptionsApi.relaunchSubscription(item.id)
      showToast('bell', t('admin.subscriptions.toast.relaunched.title'), t('admin.subscriptions.toast.relaunched.body'))
      if (id) loadDetail(id)
      else loadList(statusFilter)
    } catch {
      showErrorToast()
    } finally {
      setRelaunchingId(null)
    }
  }

  async function handleCut(reason: string) {
    const targetId = id ?? cutTargetId
    if (!targetId) return
    setSubmitting(true)
    try {
      await adminSubscriptionsApi.cutSubscriptionAccess(targetId, reason)
      setCutModalOpen(false)
      showToast('credit-card', t('admin.subscriptions.toast.cut.title'), t('admin.subscriptions.toast.cut.body'))
      if (id) loadDetail(id)
      else loadList(statusFilter)
    } catch {
      showErrorToast()
    } finally {
      setSubmitting(false)
    }
  }

  const [cutTargetId, setCutTargetId] = useState<string | null>(null)

  // Unreachable is not signed out: wait or retry, never send to the login page on a lost request.
  if (session.loading || session.unreachable) return <PageLoading />
  if (!session.user) return <Navigate to="/connexion" state={{ from: location.pathname }} replace />
  if (!isAdmin) {
    return (
      <div className="grid min-h-screen place-items-center bg-surface-page px-6 text-center">
        <p className="text-ink-muted">{t('admin.unauthorized')}</p>
      </div>
    )
  }

  const lateLabel =
    detail?.lateDays !== null && detail?.lateDays !== undefined && detail.lateDays > 0
      ? t('admin.subscriptions.detail.lateValue', { count: detail.lateDays })
      : t('admin.subscriptions.detail.lateNone')

  const stats: { label: string; value: string; danger?: boolean }[] = detail
    ? [
        { label: t('admin.subscriptions.colStatus'), value: t(`admin.subscriptions.planLabels.${detail.plan}`) },
        { label: t('admin.subscriptions.colNext'), value: detail.nextDueOn ? formatDate(detail.nextDueOn, i18n.language) : '—', danger: detail.status === 'IMPAYE' },
        { label: t('admin.subscriptions.colAmount'), value: formatFcfa(detail.amountXaf) },
        { label: t('admin.subscriptions.detail.late'), value: lateLabel, danger: (detail.lateDays ?? 0) > 0 },
      ]
    : []

  return (
    <AdminLayout>
      {!id ? (
        <SubscriptionListView
          data={list}
          loading={listLoading}
          statusFilter={statusFilter}
          onStatusFilter={setStatusFilter}
          onOpen={(s) => navigate(`/admin/abonnements/${s.id}`)}
          onRelaunch={handleRelaunch}
          onCut={(s) => {
            setCutTargetId(s.id)
            setCutModalOpen(true)
          }}
          relaunchingId={relaunchingId}
        />
      ) : (
        <div>
          <button
            type="button"
            onClick={() => navigate('/admin/abonnements')}
            className="mb-4 flex items-center gap-2 text-body-sm font-semibold text-ink-muted hover:text-rose-500"
          >
            <Icon name="arrow-left" size={16} />
            {t('admin.subscriptions.backList')}
          </button>

          {detailLoading ? (
            <SectionLoading />
          ) : detailError || !detail ? (
            <div className="py-10 text-center text-body-sm text-status-danger-fg">{t('admin.subscriptions.loadError')}</div>
          ) : (
            <div className="flex flex-col gap-4">
              <div className="rounded-2xl border border-border-subtle bg-surface-card p-5 shadow-sm">
                <div className="flex flex-wrap items-center gap-3.5">
                  <Avatar name={detail.businessName} size={48} />
                  <div className="min-w-0 flex-1">
                    <div className="font-display text-h4 font-semibold text-ink-strong">{detail.businessName}</div>
                    <div className="text-caption text-ink-muted">
                      {t(`admin.subscriptions.planLabels.${detail.plan}`)} · {detail.city}
                    </div>
                  </div>
                  <span className={cn('rounded-pill px-3 py-1 text-caption font-semibold', adminSubscriptionStatusClassName(detail.status))}>
                    {t(`admin.subscriptions.statusLabels.${detail.status}`)}
                  </span>
                </div>

                <div className="mt-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
                  {stats.map((f) => (
                    <div key={f.label} className="rounded-xl border border-border-subtle bg-surface-sunken px-3.5 py-3">
                      <div className="font-mono text-caption text-ink-muted uppercase">{f.label}</div>
                      <div className={cn('mt-0.5 text-body-sm font-semibold', f.danger ? 'text-status-danger-fg' : 'text-ink-strong')}>{f.value}</div>
                    </div>
                  ))}
                </div>

                {detail.status === 'IMPAYE' && (
                  <div className="mt-4 flex items-start gap-2.5 rounded-xl border border-status-danger-fg bg-status-danger-bg p-3.5 text-body-sm">
                    <Icon name="alert-triangle" size={16} className="mt-0.5 shrink-0 text-status-danger-fg" />
                    <span>{t('admin.subscriptions.detail.dueNote')}</span>
                  </div>
                )}

                <div className="mt-4.5 flex flex-wrap gap-2.5">
                  <button
                    type="button"
                    onClick={() => handleRelaunch(detail)}
                    disabled={relaunchingId === detail.id}
                    className="flex flex-1 items-center justify-center gap-2 rounded-md border border-border-subtle px-4 py-2.5 text-body-sm font-semibold text-ink-strong hover:border-rose-500 hover:text-rose-500"
                  >
                    <Icon name="bell" size={16} />
                    {t('admin.subscriptions.relaunch')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setCutModalOpen(true)}
                    disabled={detail.status === 'COUPE'}
                    className="flex flex-1 items-center justify-center gap-2 rounded-md border border-status-danger-fg px-4 py-2.5 text-body-sm font-semibold text-status-danger-fg hover:bg-status-danger-bg disabled:opacity-45"
                  >
                    {t('admin.subscriptions.cutAccess')}
                  </button>
                </div>
              </div>

              <div className="overflow-hidden rounded-2xl border border-border-subtle bg-surface-card">
                <div className="border-b border-border-subtle px-5 py-3.5 font-mono text-caption font-medium tracking-widest text-ink-muted uppercase">
                  {t('admin.subscriptions.detail.paymentsTitle')}
                </div>
                {detail.payments.length === 0 ? (
                  <div className="px-5 py-6 text-center text-body-sm text-ink-muted">—</div>
                ) : (
                  detail.payments.map((p, i) => (
                    <div key={i} className="flex items-center gap-3 border-b border-border-subtle px-5 py-3 last:border-b-0">
                      <span className="w-28 shrink-0 font-mono text-caption text-ink-muted">{formatDate(p.date, i18n.language)}</span>
                      <span className="min-w-0 flex-1 truncate font-mono text-caption text-ink-muted">{p.ref ?? '—'}</span>
                      <span className="w-24 shrink-0 text-right font-mono text-body-sm font-semibold text-ink-strong">{formatFcfa(p.amountXaf)}</span>
                      <span
                        className={cn(
                          'shrink-0 rounded-pill px-2.5 py-1 text-caption font-semibold',
                          p.status === 'PAYE' ? 'bg-status-success-bg text-status-success-fg' : 'bg-status-danger-bg text-status-danger-fg',
                        )}
                      >
                        {t(`admin.subscriptions.detail.paymentStatus.${p.status}`)}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </div>
      )}

      <CutAccessModal open={cutModalOpen} submitting={submitting} onOpenChange={setCutModalOpen} onSubmit={handleCut} />

      {toast && (
        <div className="fixed bottom-7 left-1/2 z-50 flex w-[calc(100%-2rem)] max-w-sm -translate-x-1/2 items-start gap-3 rounded-2xl border border-border-subtle bg-surface-card p-4 shadow-xl">
          <span className="grid size-8.5 shrink-0 place-items-center rounded-md bg-surface-brand-soft text-rose-500">
            <Icon name={toast.icon} size={16} />
          </span>
          <div className="min-w-0">
            <div className="text-body-sm font-semibold text-ink-strong">{toast.title}</div>
            <div className="text-caption text-ink-muted">{toast.body}</div>
          </div>
        </div>
      )}
    </AdminLayout>
  )
}

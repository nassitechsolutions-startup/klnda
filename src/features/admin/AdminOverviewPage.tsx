import { useEffect, useState } from 'react'
import { PageLoading, SectionError, SectionLoading } from '@/components/PageLoading'
import { useTranslation } from 'react-i18next'
import { Navigate, useLocation, useNavigate } from 'react-router-dom'
import { Icon, type IconName } from '@/components/Icon'
import { useSession } from '@/hooks/useSession'
import { formatFcfa } from '@/lib/currency'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { GuidedTour } from '@/features/guides/GuidedTour'
import { ADMIN_TOUR } from '@/features/guides/tours'
import { useGuides, useTour } from '@/features/guides/useGuides'
import { AdminLayout } from './AdminLayout'
import * as adminApi from './lib/adminApi'
import type { AdminOverview, AdminPeriod } from './lib/adminApi'

function formatBucketLabel(period: AdminPeriod, label: string, locale: string): string {
  if (period === 'month') {
    const [year, month] = label.split('-').map(Number)
    return new Intl.DateTimeFormat(locale, { month: 'short' }).format(new Date(Date.UTC(year, month - 1, 1)))
  }
  const date = new Date(`${label}T00:00:00Z`)
  return period === 'day'
    ? new Intl.DateTimeFormat(locale, { weekday: 'short' }).format(date)
    : new Intl.DateTimeFormat(locale, { day: '2-digit', month: '2-digit' }).format(date)
}

export function AdminOverviewPage() {
  const { t, i18n } = useTranslation()
  const location = useLocation()
  const navigate = useNavigate()
  const session = useSession()

  const [period, setPeriod] = useState<AdminPeriod>('day')
  const [overview, setOverview] = useState<AdminOverview | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState(false)

  const isAdmin = session.user?.role === 'admin' || session.user?.role === 'superadmin'
  const { guides, mark } = useGuides(isAdmin)
  const tour = useTour({ key: 'admin-tour', guides, mark, ready: isAdmin && !loading && overview !== null })

  function load(nextPeriod: AdminPeriod) {
    setLoading(true)
    setLoadError(false)
    adminApi
      .getOverview(nextPeriod)
      .then(setOverview)
      .catch(() => setLoadError(true))
      .finally(() => setLoading(false))
  }

  useEffect(() => {
    if (session.user?.role === 'admin' || session.user?.role === 'superadmin') load(period)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [period, session.user?.role])

  // Unreachable is not signed out: wait or retry, never send to the login page on a lost request.
  if (session.loading || session.unreachable) return <PageLoading />
  if (!session.user) return <Navigate to="/connexion" state={{ from: location.pathname }} replace />
  if (session.user.role !== 'admin' && session.user.role !== 'superadmin') {
    return (
      <div className="grid min-h-screen place-items-center bg-surface-page px-6 text-center">
        <p className="text-ink-muted">{t('admin.unauthorized')}</p>
      </div>
    )
  }

  const kpis: { icon: IconName; label: string; value: string; sub: string; tone: 'brand' | 'amber' | 'muted' }[] = overview
    ? [
        { icon: 'building-2', label: t('admin.overview.kpis.activeBusinesses'), value: String(overview.kpis.activeBusinesses), sub: '', tone: 'muted' },
        {
          icon: 'file-search',
          label: t('admin.overview.kpis.pendingKyc'),
          value: String(overview.kpis.pendingKyc),
          sub: t('admin.overview.kpis.pendingKycSub'),
          tone: 'amber',
        },
        {
          icon: 'calendar-days',
          label: t('admin.overview.kpis.appointments'),
          value: String(overview.kpis.appointmentsInPeriod),
          sub: '',
          tone: 'brand',
        },
        {
          icon: 'credit-card',
          label: t('admin.overview.kpis.mobileMoney'),
          value: formatFcfa(overview.kpis.mobileMoneyCollectedXaf),
          sub: `${overview.kpis.impayeCount} ${t('admin.overview.kpis.mobileMoneySub')}`,
          tone: 'muted',
        },
      ]
    : []

  const maxBarValue = overview ? Math.max(1, ...overview.chart.buckets.flatMap((b) => [b.appointments, b.signups])) : 1

  return (
    <AdminLayout>
      <GuidedTour steps={ADMIN_TOUR} open={tour.open} onFinish={tour.finish} onDismiss={tour.dismiss} />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-display text-h2 font-semibold tracking-[-.02em] text-ink-strong">{t('admin.overview.title')}</h1>
        <Button variant="outline" size="sm" className="ml-auto" data-tour="admin-tour-restart" disabled={!tour.canStart} onClick={tour.restart}>
          <Icon name="compass" size={15} aria-hidden="true" />
          {t('guides.common.restart')}
        </Button>
        <div data-tour="admin-period" className="flex overflow-hidden rounded-md border border-border-subtle">
          {(['day', 'week', 'month'] as const).map((k) => (
            <button
              key={k}
              type="button"
              onClick={() => setPeriod(k)}
              className={cn('px-4 py-2 text-body-sm font-semibold', period === k ? 'bg-gradient-brand text-white' : 'text-ink-muted')}
            >
              {t(`admin.overview.periods.${k}`)}
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <SectionLoading />
      ) : loadError || !overview ? (
        <SectionError message={t('admin.errors.generic')} onRetry={() => window.location.reload()} />
      ) : (
        <div className="mt-5 flex flex-col gap-4">
          <div data-tour="admin-kpis" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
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
                {k.sub && <div className="text-caption text-ink-muted">{k.sub}</div>}
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 gap-3 lg:grid-cols-[1.6fr_1fr]">
            <div className="rounded-2xl border border-border-subtle bg-surface-card p-5 shadow-sm">
              <div className="flex flex-wrap items-baseline justify-between gap-3">
                <div className="font-display text-body font-semibold text-ink-strong">{t('admin.overview.chartTitle')}</div>
                <div className="flex items-center gap-3.5 font-mono text-caption text-ink-muted">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="size-2 rounded-xs bg-rose-500" />
                    {t('admin.overview.legendRdv')}
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="size-2 rounded-xs bg-border-subtle" />
                    {t('admin.overview.legendSignup')}
                  </span>
                </div>
              </div>
              <div className="mt-5 flex h-47.5 items-end gap-2.5">
                {overview.chart.buckets.map((b) => (
                  <div key={b.label} className="flex flex-1 flex-col items-center justify-end gap-2">
                    <span className="font-mono text-caption font-semibold text-ink-strong">{b.appointments}</span>
                    <div className="flex h-40 w-full items-end justify-center gap-1">
                      <div className="w-full max-w-4 rounded-t-md bg-gradient-brand" style={{ height: `${Math.max(4, (b.appointments / maxBarValue) * 100)}%` }} />
                      <div className="w-2.5 rounded-t-md bg-border-subtle" style={{ height: `${Math.max(4, (b.signups / maxBarValue) * 100)}%` }} />
                    </div>
                    <span className="font-mono text-caption text-ink-muted capitalize">{formatBucketLabel(period, b.label, i18n.language)}</span>
                  </div>
                ))}
              </div>
            </div>

            <div className="flex flex-col gap-2.5 rounded-2xl border border-border-subtle bg-surface-card p-5 shadow-sm">
              <div className="font-display text-body font-semibold text-ink-strong">{t('admin.overview.required')}</div>
              <p className="mb-1 text-caption text-ink-muted">{t('admin.overview.requiredSub')}</p>

              <button
                type="button"
                onClick={() => navigate('/admin/entreprises?status=ATTENTE')}
                className="flex items-center gap-3 rounded-xl border border-border-subtle bg-surface-page p-3.5 text-left transition-shadow hover:shadow-sm"
              >
                <span className="grid size-8.5 shrink-0 place-items-center rounded-md bg-amber-100 text-amber-700">
                  <Icon name="file-search" size={16} />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="text-body-sm font-semibold text-ink-strong">{t('admin.overview.kycAction.title')}</div>
                  <div className="text-caption text-ink-muted">
                    {overview.actionsRequired.kycPending.oldestDays !== null
                      ? t('admin.overview.kycAction.sub', { count: overview.actionsRequired.kycPending.oldestDays })
                      : t('admin.overview.kycAction.subEmpty')}
                  </div>
                </div>
                <span className="font-mono text-h4 font-semibold text-amber-700">{overview.actionsRequired.kycPending.count}</span>
                <Icon name="chevron-right" size={16} className="text-ink-muted" />
              </button>

              <button
                type="button"
                onClick={() => navigate('/admin/abonnements?status=IMPAYE')}
                className="flex items-center gap-3 rounded-xl border border-status-danger-fg bg-status-danger-bg p-3.5 text-left transition-shadow hover:shadow-sm"
              >
                <span className="grid size-8.5 shrink-0 place-items-center rounded-md bg-surface-card text-status-danger-fg">
                  <Icon name="credit-card" size={16} />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="text-body-sm font-semibold text-ink-strong">{t('admin.overview.impayeAction.title')}</div>
                  <div className="text-caption text-ink-muted">
                    {overview.actionsRequired.impaye.oldestDays !== null
                      ? t('admin.overview.impayeAction.sub', { count: overview.actionsRequired.impaye.oldestDays })
                      : t('admin.overview.impayeAction.subEmpty')}
                  </div>
                </div>
                <span className="font-mono text-h4 font-semibold text-status-danger-fg">{overview.actionsRequired.impaye.count}</span>
                <Icon name="chevron-right" size={16} className="text-ink-muted" />
              </button>
            </div>
          </div>
        </div>
      )}
    </AdminLayout>
  )
}

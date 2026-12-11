import { useEffect, useRef, useState } from 'react'
import { spaceGate } from '@/components/SpaceGate'
import { SectionLoading } from '@/components/PageLoading'
import { useTranslation } from 'react-i18next'
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { Icon, type IconName } from '@/components/Icon'
import { Avatar } from '@/components/ui/avatar'
import { Button } from '@/components/ui/button'
import { useSession } from '@/hooks/useSession'
import { formatDate } from '@/lib/formatting'
import { cn } from '@/lib/utils'
import { AdminLayout } from './AdminLayout'
import { DocumentViewerModal } from './components/DocumentViewerModal'
import { RegistryMatchesPanel } from './components/RegistryMatchesPanel'
import { MotifModal, type MotifModalKind } from './components/MotifModal'
import * as adminBusinessesApi from './lib/adminBusinessesApi'
import type {
  AdminBusinessDetail,
  AdminBusinessDocument,
  AdminBusinessListItem,
  AdminBusinessListResponse,
  KycStatus,
  SuspendDuration,
} from './lib/adminBusinessesApi'
import { kycStatusClassName } from './lib/kycStatus'

const STATUS_FILTERS: (KycStatus | 'all')[] = ['all', 'ATTENTE', 'VALIDE', 'REJETE', 'SUSPENDU']
const SEARCH_DEBOUNCE_MS = 300

function statusLabel(t: ReturnType<typeof useTranslation>['t'], status: KycStatus | 'all'): string {
  return status === 'all' ? t('admin.businesses.filters.all') : t(`admin.businesses.statusLabels.${status}`)
}

function BusinessListView({
  list,
  loading,
  statusFilter,
  query,
  onStatusFilter,
  onQuery,
  onOpen,
}: {
  list: AdminBusinessListResponse | null
  loading: boolean
  statusFilter: KycStatus | 'all'
  query: string
  onStatusFilter: (status: KycStatus | 'all') => void
  onQuery: (q: string) => void
  onOpen: (item: AdminBusinessListItem) => void
}) {
  const { t, i18n } = useTranslation()

  return (
    <>
      <h1 className="font-display text-h2 font-semibold tracking-[-.02em] text-ink-strong">{t('admin.businesses.title')}</h1>

      <div className="mt-5 flex flex-col gap-3">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative w-full sm:max-w-80">
            <Icon name="search" size={16} className="absolute top-1/2 left-3 -translate-y-1/2 text-ink-subtle" />
            <input
              value={query}
              onChange={(e) => onQuery(e.target.value)}
              placeholder={t('admin.businesses.searchPlaceholder')}
              className="h-10.5 w-full rounded-md border border-border-subtle bg-surface-card pl-9 pr-3 text-body-sm text-ink-strong outline-none placeholder:text-ink-subtle focus-visible:border-border-brand"
            />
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
                {statusLabel(t, s)} · {list?.counts[s] ?? 0}
              </button>
            ))}
          </div>
        </div>

        {loading ? (
          <SectionLoading />
        ) : !list || list.businesses.length === 0 ? (
          <div className="flex flex-col items-center gap-2 rounded-2xl border border-border-subtle bg-surface-card py-14 text-center">
            <Icon name="inbox" size={28} className="text-ink-subtle" />
            <div className="font-display text-body font-semibold text-ink-strong">{t('admin.businesses.empty.title')}</div>
            <p className="max-w-sm text-body-sm text-ink-muted">{t('admin.businesses.empty.body')}</p>
          </div>
        ) : (
          <div className="overflow-hidden rounded-2xl border border-border-subtle bg-surface-card">
            {list.businesses.map((b) => (
              <button
                key={b.id}
                type="button"
                onClick={() => onOpen(b)}
                className="flex w-full items-center gap-3 border-b border-border-subtle px-4 py-3.5 text-left last:border-b-0 hover:bg-surface-sunken"
              >
                <Avatar name={b.legalName} src={b.logoUrl ?? undefined} size={38} />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-body-sm font-semibold text-ink-strong">{b.legalName}</div>
                  <div className="truncate font-mono text-caption text-ink-muted">
                    {b.publicRef} · {categoryShown(b.category, i18n.language)} · {b.city}
                  </div>
                </div>
                <span className="hidden text-caption text-ink-muted sm:block">{formatDate(b.registeredAt, i18n.language)}</span>
                {b.registryAlert && (
                  <span
                    title={t('admin.businesses.registry.queueHint')}
                    className="inline-flex items-center gap-1 rounded-pill bg-status-danger-bg px-2.5 py-1 text-caption font-semibold text-status-danger-fg"
                  >
                    <Icon name="shield-alert" size={13} aria-hidden="true" />
                    {t('admin.businesses.registry.queueBadge')}
                  </span>
                )}
                <span className={cn('rounded-pill px-2.5 py-1 text-caption font-semibold', kycStatusClassName(b.kycStatus))}>
                  {t(`admin.businesses.statusLabels.${b.kycStatus}`)}
                </span>
                <Icon name="chevron-right" size={16} className="shrink-0 text-ink-subtle" />
              </button>
            ))}
          </div>
        )}
      </div>
    </>
  )
}

export function AdminBusinessesPage() {
  const { t, i18n } = useTranslation()
  const location = useLocation()
  const navigate = useNavigate()
  const session = useSession()
  const { id } = useParams<{ id?: string }>()
  const [searchParams] = useSearchParams()

  // spec §13.2: "chaque carte [Actions requises] est un raccourci qui pré-filtre la section
  // cible" — the overview's KYC shortcut card links here with ?status=ATTENTE.
  const initialStatus = searchParams.get('status')
  const [statusFilter, setStatusFilter] = useState<KycStatus | 'all'>(
    initialStatus && STATUS_FILTERS.includes(initialStatus as KycStatus) ? (initialStatus as KycStatus) : 'all',
  )
  const [query, setQuery] = useState('')
  const [list, setList] = useState<AdminBusinessListResponse | null>(null)
  const [listLoading, setListLoading] = useState(true)
  const searchDebounce = useRef<ReturnType<typeof setTimeout>>(undefined)

  const [detail, setDetail] = useState<AdminBusinessDetail | null>(null)
  const [detailLoading, setDetailLoading] = useState(true)
  const [detailError, setDetailError] = useState(false)

  const [viewerDoc, setViewerDoc] = useState<AdminBusinessDocument | null>(null)

  // The document links are signed for five minutes (server lib/kycDocuments.ts): a file opened a
  // while after the page loaded would answer "expired". Each opening asks for fresh links first,
  // and falls back to the one on screen if that request fails.
  async function openDocument(doc: AdminBusinessDocument) {
    const id = detail?.id
    if (!id) return setViewerDoc(doc)
    try {
      const fresh = await adminBusinessesApi.getBusinessDetail(id)
      setViewerDoc(fresh.documents.find((d) => d.kind === doc.kind) ?? doc)
    } catch {
      setViewerDoc(doc)
    }
  }
  const [modalKind, setModalKind] = useState<MotifModalKind | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [toast, setToast] = useState<{ icon: IconName; title: string; body: string } | null>(null)

  const isAdmin = session.user?.role === 'admin' || session.user?.role === 'superadmin'

  function loadList(status: KycStatus | 'all', q: string) {
    setListLoading(true)
    adminBusinessesApi
      .getBusinesses({ status, q })
      .then(setList)
      .catch(() => setList(null))
      .finally(() => setListLoading(false))
  }

  function loadDetail(businessId: string) {
    setDetailLoading(true)
    setDetailError(false)
    adminBusinessesApi
      .getBusinessDetail(businessId)
      .then(setDetail)
      .catch(() => setDetailError(true))
      .finally(() => setDetailLoading(false))
  }

  useEffect(() => {
    if (!isAdmin || id) return
    loadList(statusFilter, query)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAdmin, id, statusFilter])

  useEffect(() => {
    if (!isAdmin || id) return
    clearTimeout(searchDebounce.current)
    searchDebounce.current = setTimeout(() => loadList(statusFilter, query), SEARCH_DEBOUNCE_MS)
    return () => clearTimeout(searchDebounce.current)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query])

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

  async function handleValidate() {
    if (!detail) return
    setSubmitting(true)
    try {
      await adminBusinessesApi.validateBusiness(detail.id)
      loadDetail(detail.id)
      showToast('check', t('admin.businesses.toast.validated.title'), t('admin.businesses.toast.validated.body'))
    } catch {
      showErrorToast()
    } finally {
      setSubmitting(false)
    }
  }

  async function handleMotifSubmit(reason: string, duration: SuspendDuration) {
    if (!detail || !modalKind) return
    setSubmitting(true)
    try {
      if (modalKind === 'reject') {
        await adminBusinessesApi.rejectBusiness(detail.id, reason)
        showToast('x', t('admin.businesses.toast.rejected.title'), t('admin.businesses.toast.rejected.body'))
      } else {
        await adminBusinessesApi.suspendBusiness(detail.id, reason, duration)
        showToast('pause', t('admin.businesses.toast.suspended.title'), t('admin.businesses.toast.suspended.body'))
      }
      setModalKind(null)
      loadDetail(detail.id)
    } catch {
      showErrorToast()
    } finally {
      setSubmitting(false)
    }
  }

  const gate = spaceGate('admin', session, location.pathname)
  if (gate !== null || !session.user) return gate

  const fields: { icon: IconName; label: string; value: string }[] = detail
    ? [
        { icon: 'store', label: t('admin.businesses.detail.legalName'), value: detail.legalName },
        { icon: 'tag', label: t('admin.businesses.detail.category'), value: categoryShown(detail.category, i18n.language) },
        { icon: 'map-pin', label: t('admin.businesses.detail.address'), value: `${detail.address} · ${detail.city}` },
        { icon: 'user', label: t('admin.businesses.detail.owner'), value: detail.ownerFullName },
        { icon: 'phone', label: t('admin.businesses.detail.phone'), value: detail.phone },
        { icon: 'mail', label: t('admin.businesses.detail.email'), value: detail.email },
        { icon: 'file-badge-2', label: t('admin.businesses.detail.rccm'), value: detail.rccm ?? '—' },
        { icon: 'hash', label: t('admin.businesses.detail.niu'), value: detail.niu ?? '—' },
        { icon: 'calendar-days', label: t('admin.businesses.detail.registeredAt'), value: formatDate(detail.registeredAt, i18n.language) },
      ]
    : []

  return (
    <AdminLayout>
      {!id ? (
        <BusinessListView
          list={list}
          loading={listLoading}
          statusFilter={statusFilter}
          query={query}
          onStatusFilter={setStatusFilter}
          onQuery={setQuery}
          onOpen={(b) => navigate(`/admin/entreprises/${b.id}`)}
        />
      ) : (
        <div>
          <button
            type="button"
            onClick={() => navigate('/admin/entreprises')}
            className="mb-4 flex items-center gap-2 text-body-sm font-semibold text-ink-muted hover:text-rose-500"
          >
            <Icon name="arrow-left" size={16} />
            {t('admin.businesses.backList')}
          </button>

          {detailLoading ? (
            <SectionLoading />
          ) : detailError || !detail ? (
            <div className="py-10 text-center text-body-sm text-status-danger-fg">{t('admin.businesses.loadError')}</div>
          ) : (
            <div className="flex flex-col gap-4">
              <div className="overflow-hidden rounded-2xl border border-border-subtle bg-surface-card p-5 shadow-sm">
                {/* The banner as the clients see it, so the review covers the images too. */}
                {detail.bannerUrl && (
                  <img src={detail.bannerUrl} alt="" className="-mx-5 -mt-5 mb-4 aspect-[16/5] w-[calc(100%+2.5rem)] max-w-none object-cover" />
                )}
                <div className="flex flex-wrap items-center gap-3.5">
                  <Avatar name={detail.legalName} src={detail.logoUrl ?? undefined} size={48} />
                  <div className="min-w-0 flex-1">
                    <div className="font-display text-h4 font-semibold text-ink-strong">{detail.legalName}</div>
                    <div className="text-caption text-ink-muted">
                      {categoryShown(detail.category, i18n.language)} · {detail.city}
                    </div>
                  </div>
                  <span className={cn('rounded-pill px-3 py-1 text-caption font-semibold', kycStatusClassName(detail.kycStatus))}>
                    {t(`admin.businesses.statusLabels.${detail.kycStatus}`)}
                  </span>
                </div>

                <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {fields.map((f) => (
                    <div key={f.label} className="flex items-start gap-2.5">
                      <span className="grid size-8 shrink-0 place-items-center rounded-md bg-surface-sunken text-ink-muted">
                        <Icon name={f.icon} size={15} />
                      </span>
                      <div className="min-w-0">
                        <div className="text-caption text-ink-muted">{f.label}</div>
                        <div className="truncate text-body-sm font-semibold text-ink-strong">{f.value}</div>
                      </div>
                    </div>
                  ))}
                </div>

                <RegistryMatchesPanel matches={detail.registryMatches ?? []} />

                {(detail.kycStatus === 'REJETE' || detail.kycStatus === 'SUSPENDU') && detail.kycReason && (
                  <div className="mt-4 flex items-start gap-2.5 rounded-xl border border-status-danger-fg bg-status-danger-bg p-3.5 text-body-sm">
                    <Icon name="alert-triangle" size={16} className="mt-0.5 shrink-0 text-status-danger-fg" />
                    <span>
                      <b>{t('admin.businesses.detail.motifRecorded')}</b> {detail.kycReason}
                    </span>
                  </div>
                )}

                <div className="mt-4.5 flex flex-wrap gap-2.5">
                  <Button onClick={handleValidate} disabled={submitting || detail.kycStatus === 'VALIDE'} className="flex-1">
                    <Icon name="check" size={16} />
                    {t('admin.businesses.actions.validate')}
                  </Button>
                  <Button
                    variant="outline"
                    onClick={() => setModalKind('reject')}
                    // Only a file under review is rejected; a validated business is suspended instead.
                    disabled={submitting || detail.kycStatus !== 'ATTENTE'}
                    className="flex-1 border-status-danger-fg text-status-danger-fg hover:bg-status-danger-bg"
                  >
                    <Icon name="x" size={16} />
                    {t('admin.businesses.actions.reject')}
                  </Button>
                  <Button variant="outline" onClick={() => setModalKind('suspend')} disabled={submitting} className="flex-1">
                    <Icon name="pause" size={16} />
                    {t('admin.businesses.actions.suspend')}
                  </Button>
                </div>
              </div>

              <div className="rounded-2xl border border-border-subtle bg-surface-card p-5 shadow-sm">
                <div className="font-display text-body font-semibold text-ink-strong">{t('admin.businesses.documents.title')}</div>
                <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {detail.documents.map((doc) => (
                    <div key={doc.kind} className="flex items-center gap-3 rounded-xl border border-border-subtle p-3.5">
                      <span className="grid size-9 shrink-0 place-items-center rounded-md bg-surface-brand-soft text-rose-500">
                        <Icon name="file-badge-2" size={17} />
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="text-body-sm font-semibold text-ink-strong">{t(`admin.businesses.detail.${doc.kind.toLowerCase()}`)}</div>
                        <div className="text-caption text-ink-muted">{formatDate(doc.uploadedAt, i18n.language)}</div>
                      </div>
                      <button
                        type="button"
                        onClick={() => void openDocument(doc)}
                        aria-label={t('admin.businesses.documents.view')}
                        className="grid size-10 shrink-0 place-items-center rounded-md border border-border-subtle text-ink-muted hover:border-rose-500 hover:text-rose-500"
                      >
                        <Icon name="eye" size={16} />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      <DocumentViewerModal document={viewerDoc} businessName={detail?.legalName ?? ''} open={Boolean(viewerDoc)} onOpenChange={(o) => !o && setViewerDoc(null)} />
      <MotifModal kind={modalKind} submitting={submitting} onOpenChange={(o) => !o && setModalKind(null)} onSubmit={handleMotifSubmit} />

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

/** "Autre — Salon de tatouage": the category, and the owner's own words when they chose "Autre". */
function categoryShown(category: { nameFr: string; nameEn: string; other?: string | null }, language: string): string {
  const name = language === 'fr' ? category.nameFr : category.nameEn
  return category.other ? `${name} — ${category.other}` : name
}

import { useEffect, useRef, useState } from 'react'
import { spaceGate } from '@/components/SpaceGate'
import { SectionLoading } from '@/components/PageLoading'
import { useTranslation } from 'react-i18next'
import { useLocation } from 'react-router-dom'
import { Icon, type IconName } from '@/components/Icon'
import { Avatar } from '@/components/ui/avatar'
import { useSession } from '@/hooks/useSession'
import { formatDate } from '@/lib/formatting'
import { cn } from '@/lib/utils'
import { AdminLayout } from './AdminLayout'
import { BanConfirmModal } from './components/BanConfirmModal'
import { ModerationSuspendModal } from './components/ModerationSuspendModal'
import * as adminAccountsApi from './lib/adminAccountsApi'
import type { AccountType, AdminAccount, ModerationLogEntry, SuspendDuration } from './lib/adminAccountsApi'
import * as adminBusinessesApi from './lib/adminBusinessesApi'
import { kycStatusClassName } from './lib/kycStatus'

const SEARCH_DEBOUNCE_MS = 300

const LOG_ICONS: Record<string, IconName> = {
  validate: 'check',
  reject: 'x',
  suspend: 'pause',
  ban: 'ban',
  cut_access: 'credit-card',
  admin_create: 'user-plus',
  admin_remove: 'user-x',
  admin_reinvite: 'mail',
  category_create: 'plus',
  category_update: 'pencil',
  category_delete: 'trash-2',
}

export function AdminModerationPage() {
  const { t, i18n } = useTranslation()
  const location = useLocation()
  const session = useSession()

  const [query, setQuery] = useState('')
  const [accounts, setAccounts] = useState<AdminAccount[] | null>(null)
  const [searching, setSearching] = useState(false)
  const searchDebounce = useRef<ReturnType<typeof setTimeout>>(undefined)

  const [log, setLog] = useState<ModerationLogEntry[] | null>(null)

  const [suspendTarget, setSuspendTarget] = useState<AdminAccount | null>(null)
  const [banTarget, setBanTarget] = useState<AdminAccount | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [toast, setToast] = useState<{ icon: IconName; title: string; body: string } | null>(null)

  const isAdmin = session.user?.role === 'admin' || session.user?.role === 'superadmin'

  function loadLog() {
    adminAccountsApi
      .getModerationLog()
      .then((res) => setLog(res.entries))
      .catch(() => setLog(null))
  }

  useEffect(() => {
    if (!isAdmin) return
    loadLog()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAdmin])

  useEffect(() => {
    if (!isAdmin) return
    clearTimeout(searchDebounce.current)
    if (query.trim().length < 2) {
      setAccounts(null)
      return
    }
    setSearching(true)
    searchDebounce.current = setTimeout(() => {
      adminAccountsApi
        .searchAccounts(query.trim())
        .then((res) => setAccounts(res.accounts))
        .catch(() => setAccounts([]))
        .finally(() => setSearching(false))
    }, SEARCH_DEBOUNCE_MS)
    return () => clearTimeout(searchDebounce.current)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, isAdmin])

  function showToast(icon: IconName, title: string, body: string) {
    setToast({ icon, title, body })
    window.setTimeout(() => setToast(null), 4200)
  }

  function showErrorToast() {
    showToast('alert-circle', t('admin.moderation.errors.generic'), t('admin.moderation.errors.generic'))
  }

  function refreshSearch() {
    if (query.trim().length < 2) return
    adminAccountsApi
      .searchAccounts(query.trim())
      .then((res) => setAccounts(res.accounts))
      .catch(() => undefined)
  }

  async function handleSuspend(reason: string, duration: SuspendDuration) {
    if (!suspendTarget) return
    setSubmitting(true)
    try {
      if (suspendTarget.accountType === 'business') {
        await adminBusinessesApi.suspendBusiness(suspendTarget.id, reason, duration)
      } else {
        await adminAccountsApi.suspendClient(suspendTarget.id, reason, duration)
      }
      setSuspendTarget(null)
      refreshSearch()
      loadLog()
      showToast('pause', t('admin.moderation.toast.suspended.title'), t('admin.moderation.toast.suspended.body'))
    } catch {
      showErrorToast()
    } finally {
      setSubmitting(false)
    }
  }

  async function handleReactivate(account: AdminAccount) {
    setSubmitting(true)
    try {
      if (account.accountType === 'business') await adminAccountsApi.reactivateBusiness(account.id)
      else await adminAccountsApi.reactivateClient(account.id)
      refreshSearch()
      loadLog()
      showToast('rotate-ccw', t('admin.moderation.toast.reactivated.title'), t('admin.moderation.toast.reactivated.body'))
    } catch {
      showErrorToast()
    } finally {
      setSubmitting(false)
    }
  }

  async function handleBan() {
    if (!banTarget) return
    setSubmitting(true)
    try {
      if (banTarget.accountType === 'business') await adminAccountsApi.banBusiness(banTarget.id)
      else await adminAccountsApi.banClient(banTarget.id)
      setBanTarget(null)
      refreshSearch()
      loadLog()
      showToast('ban', t('admin.moderation.toast.banned.title'), t('admin.moderation.toast.banned.body'))
    } catch {
      showErrorToast()
    } finally {
      setSubmitting(false)
    }
  }

  const gate = spaceGate('admin', session, location.pathname)
  if (gate !== null || !session.user) return gate

  return (
    <AdminLayout>
      <h1 className="font-display text-h2 font-semibold tracking-[-.02em] text-ink-strong">{t('admin.moderation.title')}</h1>

      <div className="mt-5 flex flex-col gap-4">
        <div className="relative">
          <Icon name="search" size={16} className="absolute top-1/2 left-3 -translate-y-1/2 text-ink-subtle" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('admin.moderation.searchPlaceholder')}
            className="h-11 w-full rounded-md border border-border-subtle bg-surface-card pl-9 pr-3 text-body-sm text-ink-strong outline-none placeholder:text-ink-subtle focus-visible:border-border-brand"
          />
        </div>

        {accounts === null ? (
          <div className="flex flex-col items-center gap-2 rounded-2xl border border-border-subtle bg-surface-card py-14 text-center">
            <Icon name="search" size={28} className="text-ink-subtle" />
            <p className="max-w-sm text-body-sm text-ink-muted">{t('admin.moderation.searchPrompt')}</p>
          </div>
        ) : searching ? (
          <SectionLoading />
        ) : accounts.length === 0 ? (
          <div className="flex flex-col items-center gap-2 rounded-2xl border border-border-subtle bg-surface-card py-14 text-center">
            <Icon name="search-x" size={28} className="text-ink-subtle" />
            <div className="font-display text-body font-semibold text-ink-strong">{t('admin.moderation.empty.title')}</div>
            <p className="max-w-sm text-body-sm text-ink-muted">{t('admin.moderation.empty.body')}</p>
          </div>
        ) : (
          <div className="overflow-hidden rounded-2xl border border-border-subtle bg-surface-card">
            {accounts.map((a) => {
              const banned = a.status === 'BANNI'
              const suspended = a.status === 'SUSPENDU'
              // A business can only be suspended once validated (the API refuses otherwise: the end
              // of a suspension returns it to VALIDE, which must never stand in for a review).
              const canSuspend = a.accountType === 'client' || a.status === 'VALIDE' || suspended
              return (
                <div
                  key={`${a.accountType}-${a.id}`}
                  className={cn('flex flex-wrap items-center gap-3 border-b border-border-subtle px-4 py-3.5 last:border-b-0', banned && 'opacity-55')}
                >
                  <Avatar name={a.name} size={38} />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-body-sm font-semibold text-ink-strong">{a.name}</div>
                    <div className="truncate font-mono text-caption text-ink-muted">{a.contact}</div>
                  </div>
                  <span className="hidden text-caption text-ink-muted sm:block">{t(`admin.moderation.typeLabels.${a.accountType}`)}</span>
                  <span className={cn('rounded-pill px-2.5 py-1 text-caption font-semibold', kycStatusClassName(a.status))}>
                    {/* The API reports an active client as VALIDE, to share the chip colours; the word
                        is a business's KYC word, so a client gets its own. */}
                    {a.accountType === 'client' && a.status === 'VALIDE' ? t('admin.moderation.activeClient') : t(`admin.businesses.statusLabels.${a.status}`)}
                  </span>
                  {banned ? (
                    <span className="font-mono text-caption text-ink-muted">{t('admin.moderation.doneLabel')}</span>
                  ) : (
                    <div className="flex gap-1.5">
                      {suspended && (
                        <button
                          type="button"
                          disabled={submitting}
                          onClick={() => void handleReactivate(a)}
                          className="flex h-9 items-center gap-1.5 rounded-md border border-border-subtle px-3 text-caption font-semibold text-ink-strong hover:border-rose-500 hover:text-rose-500 disabled:opacity-50"
                        >
                          <Icon name="rotate-ccw" size={14} />
                          {t('admin.moderation.reactivate')}
                        </button>
                      )}
                      {canSuspend && (
                      <button
                        type="button"
                        onClick={() => setSuspendTarget(a)}
                        className="flex h-9 items-center gap-1.5 rounded-md border border-border-subtle px-3 text-caption font-semibold text-ink-strong hover:border-rose-500 hover:text-rose-500"
                      >
                        <Icon name="pause" size={14} />
                        {suspended ? t('admin.moderation.changeSuspension') : t('admin.moderation.suspend')}
                      </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setBanTarget(a)}
                        className="flex h-9 items-center gap-1.5 rounded-md border border-status-danger-fg px-3 text-caption font-semibold text-status-danger-fg hover:bg-status-danger-bg"
                      >
                        <Icon name="ban" size={14} />
                        {t('admin.moderation.ban')}
                      </button>
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        )}

        {log && log.length > 0 && (
          <div className="overflow-hidden rounded-2xl border border-border-subtle bg-surface-card">
            <div className="border-b border-border-subtle px-5 py-3.5 font-mono text-caption font-medium tracking-widest text-ink-muted uppercase">
              {t('admin.moderation.logTitle')}
            </div>
            {log.map((entry, i) => (
              <div key={i} className="flex items-start gap-3 border-b border-border-subtle px-5 py-3 last:border-b-0">
                <span className="mt-0.5 grid size-7 shrink-0 place-items-center rounded-md bg-surface-sunken text-ink-muted">
                  <Icon name={LOG_ICONS[entry.action] ?? 'credit-card'} size={14} />
                </span>
                <div className="min-w-0 flex-1 text-body-sm text-ink-strong">
                  <b>{entry.actorName}</b> {t(`admin.moderation.logVerbs.${entry.action}`, entry.action)} <b>{entry.targetLabel}</b>
                  {entry.reason && <span className="text-ink-muted"> — {entry.reason}</span>}
                </div>
                <span className="shrink-0 font-mono text-caption text-ink-muted">{formatDate(entry.createdAt, i18n.language)}</span>
              </div>
            ))}
          </div>
        )}
      </div>

      <ModerationSuspendModal open={Boolean(suspendTarget)} submitting={submitting} onOpenChange={(o) => !o && setSuspendTarget(null)} onSubmit={handleSuspend} />
      <BanConfirmModal
        open={Boolean(banTarget)}
        accountType={(banTarget?.accountType ?? 'client') as AccountType}
        submitting={submitting}
        onOpenChange={(o) => !o && setBanTarget(null)}
        onConfirm={handleBan}
      />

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

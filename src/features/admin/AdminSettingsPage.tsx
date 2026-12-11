import { useEffect, useState } from 'react'
import { spaceGate } from '@/components/SpaceGate'
import { SectionError, SectionLoading } from '@/components/PageLoading'
import { useTranslation } from 'react-i18next'
import { useLocation } from 'react-router-dom'
import { Icon, type IconName } from '@/components/Icon'
import { Button } from '@/components/ui/button'
import { useSession } from '@/hooks/useSession'
import { ApiRequestError } from '@/lib/api'
import { cn } from '@/lib/utils'
import { AdminLayout } from './AdminLayout'
import { SettingsGeneralTab } from './components/SettingsGeneralTab'
import { SettingsMessagesTab, type MessageFilter } from './components/SettingsMessagesTab'
import { SettingsTeamTab } from './components/SettingsTeamTab'
import * as settingsApi from './lib/adminSettingsApi'
import type { AdminAccount, AdminSettings, ContactMessage } from './lib/adminSettingsApi'
import { SOCIAL_NETWORKS, type SocialNetwork } from '@/lib/settingsApi'
import { SettingsCategoriesTab } from './components/SettingsCategoriesTab'

/** The three tabs of §13.3, in the order that section lists them, then the categories. */
const TABS = [
  { key: 'general', icon: 'sliders-horizontal' as IconName },
  { key: 'team', icon: 'users' as IconName },
  { key: 'messages', icon: 'inbox' as IconName },
  { key: 'categories', icon: 'layout-grid' as IconName },
] as const

type TabKey = (typeof TABS)[number]['key']

function isDirty(a: AdminSettings, b: AdminSettings): boolean {
  return (Object.keys(a) as (keyof AdminSettings)[]).some((key) =>
    key === 'socials' ? !sameSocialLinks(a.socials, b.socials) : a[key] !== b[key],
  )
}

/** An emptied field ('') and a link never set (null) are the same thing to the server. */
function sameSocialLinks(a: AdminSettings['socials'] | undefined, b: AdminSettings['socials'] | undefined): boolean {
  return SOCIAL_NETWORKS.every((network) => (a?.[network] ?? '') === (b?.[network] ?? ''))
}

/**
 * Back-office › Paramètres (klnda-spec.md §13.3).
 *
 * Edits live in a draft and reach the server only on Enregistrer. These values apply to the
 * public side immediately once saved (§10.4) — a half-typed price must never be what a visitor
 * sees, and switching the platform into maintenance must be a deliberate, confirmed act rather
 * than the side effect of clicking a toggle.
 */
/** A refused or locked superadmin code: the team tab shows it on the code field itself. */
function isCodeError(err: unknown): boolean {
  return err instanceof ApiRequestError && err.code.startsWith('SUPERADMIN_CODE_')
}

export function AdminSettingsPage() {
  const { t } = useTranslation()
  const location = useLocation()
  const session = useSession()

  const [tab, setTab] = useState<TabKey>('general')
  const [saved, setSaved] = useState<AdminSettings | null>(null)
  const [draft, setDraft] = useState<AdminSettings | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState(false)
  const [saving, setSaving] = useState(false)
  // The network whose link the server refused at the last save, marked on its field.
  const [refusedSocial, setRefusedSocial] = useState<SocialNetwork | null>(null)
  const [toast, setToast] = useState<{ icon: IconName; title: string; body: string } | null>(null)

  const [admins, setAdmins] = useState<AdminAccount[]>([])
  const [messages, setMessages] = useState<ContactMessage[]>([])
  const [unreadCount, setUnreadCount] = useState(0)
  const [messageFilter, setMessageFilter] = useState<MessageFilter>('all')
  const [openMessageId, setOpenMessageId] = useState<string | null>(null)

  useEffect(() => {
    if (session.user?.role !== 'admin' && session.user?.role !== 'superadmin') return
    setLoading(true)
    setLoadError(false)
    // The three tabs load together: the unread badge on the Messages tab has to be right from
    // the first paint, so it cannot wait for that tab to be opened. The two secondary lists fall
    // back on their own rather than failing the whole screen.
    Promise.all([
      settingsApi.getSettings(),
      settingsApi.getAdmins().catch(() => ({ admins: [] })),
      settingsApi.getContactMessages('all').catch(() => ({ messages: [], unreadCount: 0 })),
    ])
      .then(([loadedSettings, loadedAdmins, loadedMessages]) => {
        setSaved(loadedSettings)
        setDraft(loadedSettings)
        setAdmins(loadedAdmins.admins)
        setMessages(loadedMessages.messages)
        setUnreadCount(loadedMessages.unreadCount)
      })
      .catch(() => setLoadError(true))
      .finally(() => setLoading(false))
  }, [session.user?.role])

  function showToast(icon: IconName, title: string, body: string) {
    setToast({ icon, title, body })
    window.setTimeout(() => setToast(null), 4200)
  }

  function replaceMessage(updated: ContactMessage) {
    setMessages((prev) => prev.map((message) => (message.id === updated.id ? updated : message)))
    setUnreadCount((prev) => (updated.status === 'new' ? prev : Math.max(0, prev - 1)))
  }

  async function setMessageStatus(message: ContactMessage, status: 'read' | 'done', announce: boolean) {
    try {
      const updated = await settingsApi.updateContactMessage(message.id, status)
      replaceMessage(updated)
      if (announce) {
        showToast('check', t('admin.settings.toasts.messageUpdated.title'), t('admin.settings.toasts.messageUpdated.body'))
      }
    } catch {
      showToast('alert-circle', t('admin.errors.generic'), t('admin.errors.generic'))
    }
  }

  async function handleSave() {
    if (!draft) return
    setSaving(true)
    try {
      const result = await settingsApi.updateSettings(draft)
      setSaved(result)
      setDraft(result)
      showToast('check', t('admin.settings.toasts.saved.title'), t('admin.settings.toasts.saved.body'))
    } catch (err) {
      // A refused social link names its network: the form marks that field.
      const network = err instanceof ApiRequestError && err.code === 'INVALID_SOCIAL_LINK' ? err.field?.replace(/^socials./, '') : undefined
      setRefusedSocial(network && (SOCIAL_NETWORKS as readonly string[]).includes(network) ? (network as SocialNetwork) : null)
      showToast('alert-circle', t('admin.settings.toasts.saveFailed.title'), t('admin.settings.toasts.saveFailed.body'))
    } finally {
      setSaving(false)
    }
  }

  const gate = spaceGate('admin', session, location.pathname)
  if (gate !== null || !session.user) return gate

  const dirty = saved !== null && draft !== null && isDirty(saved, draft)
  const visibleMessages = messageFilter === 'all' ? messages : messages.filter((message) => message.status === messageFilter)
  const openMessage = messages.find((message) => message.id === openMessageId) ?? null

  return (
    <AdminLayout>
      <h1 className="font-display text-h2 font-semibold tracking-[-.02em] text-ink-strong">{t('admin.settings.title')}</h1>

      <div className="mt-4 flex gap-1.5 overflow-x-auto border-b border-border-subtle [scrollbar-width:none] sm:flex-wrap" role="tablist">
        {TABS.map((item) => (
          <button
            key={item.key}
            type="button"
            role="tab"
            aria-selected={tab === item.key}
            onClick={() => setTab(item.key)}
            className={cn(
              '-mb-px flex flex-none items-center gap-2 border-b-2 px-3.5 py-2.5 text-body-sm font-semibold whitespace-nowrap transition-colors',
              tab === item.key ? 'border-rose-500 text-ink-strong' : 'border-transparent text-ink-muted hover:text-ink-strong',
            )}
          >
            <Icon name={item.icon} size={15} aria-hidden="true" />
            {t(`admin.settings.tabs.${item.key}`)}
            {/* §13.1 puts the unread count on the Paramètres entry; inside the screen it belongs
                on the tab that actually holds them. */}
            {item.key === 'messages' && unreadCount > 0 && (
              <span className="rounded-pill bg-surface-brand-soft px-2 py-0.5 text-caption font-semibold text-rose-500">
                {unreadCount}
              </span>
            )}
          </button>
        ))}
      </div>

      <div className="mt-5">
        {loading ? (
          <SectionLoading />
        ) : loadError || !draft ? (
          <SectionError message={t('admin.errors.generic')} onRetry={() => window.location.reload()} />
        ) : (
          <>
            {tab === 'general' && (
              <>
                <SettingsGeneralTab
                  draft={draft}
                  refusedSocial={refusedSocial}
                  onChange={(patch) => {
                    if (patch.socials) setRefusedSocial(null)
                    setDraft((prev) => (prev ? { ...prev, ...patch } : prev))
                  }}
                />

                <div className="mt-4 flex flex-wrap items-center gap-2.5">
                  <Button onClick={handleSave} disabled={saving || !dirty}>
                    {saving ? t('admin.settings.saving') : t('admin.settings.save')}
                  </Button>
                  <Button variant="outline" onClick={() => setDraft(saved)} disabled={saving || !dirty}>
                    {t('admin.settings.reset')}
                  </Button>
                  {dirty && <span className="text-caption text-ink-muted">{t('admin.settings.unsaved')}</span>}
                </div>
              </>
            )}

            {tab === 'team' && (
              <SettingsTeamTab
                admins={admins}
                canManage={session.user.role === 'superadmin'}
                onCreate={async (input) => {
                  try {
                    const { admin } = await settingsApi.createAdmin(input)
                    setAdmins((prev) => [...prev, admin])
                    showToast('user-plus', t('admin.settings.toasts.adminCreated.title'), t('admin.settings.toasts.adminCreated.body'))
                  } catch (err) {
                    // A refused code is shown on its field by the tab; anything else (an address
                    // already in use, a server error) would otherwise leave no trace at all.
                    if (!isCodeError(err)) {
                      const taken = err instanceof ApiRequestError && err.code === 'EMAIL_TAKEN'
                      showToast(
                        'alert-circle',
                        t(taken ? 'admin.settings.toasts.emailTaken.title' : 'admin.errors.generic'),
                        t(taken ? 'admin.settings.toasts.emailTaken.body' : 'admin.errors.generic'),
                      )
                    }
                    throw err
                  }
                }}
                onReinvite={async (admin, superadminCode) => {
                  try {
                    const { admin: updated } = await settingsApi.reinviteAdmin(admin.id, { superadminCode })
                    setAdmins((prev) => prev.map((item) => (item.id === updated.id ? updated : item)))
                    showToast('mail', t('admin.settings.toasts.adminReinvited.title'), t('admin.settings.toasts.adminReinvited.body'))
                  } catch (err) {
                    if (err instanceof ApiRequestError && err.code === 'ADMIN_ALREADY_ACTIVE') {
                      // The admin finished their first sign-in meanwhile: the list is stale.
                      setAdmins((prev) => prev.map((item) => (item.id === admin.id ? { ...item, invitePending: false } : item)))
                      showToast('info', t('admin.settings.toasts.adminAlreadyActive.title'), t('admin.settings.toasts.adminAlreadyActive.body'))
                    } else if (err instanceof ApiRequestError && err.code === 'ADMIN_INVITE_TOO_SOON') {
                      showToast('mail', t('admin.settings.toasts.inviteTooSoon.title'), t('admin.settings.toasts.inviteTooSoon.body'))
                    } else if (!isCodeError(err)) {
                      showToast('alert-circle', t('admin.errors.generic'), t('admin.errors.generic'))
                    }
                    // Rethrown so the panel can show a refused code on its field and stay open.
                    throw err
                  }
                }}
                onRemove={async (admin) => {
                  try {
                    await settingsApi.removeAdmin(admin.id)
                    setAdmins((prev) => prev.filter((item) => item.id !== admin.id))
                    showToast('user-x', t('admin.settings.toasts.adminRemoved.title'), t('admin.settings.toasts.adminRemoved.body'))
                  } catch {
                    showToast('alert-circle', t('admin.errors.generic'), t('admin.errors.generic'))
                  }
                }}
              />
            )}

            {tab === 'categories' && <SettingsCategoriesTab notify={showToast} />}

            {tab === 'messages' && (
              <SettingsMessagesTab
                messages={visibleMessages}
                filter={messageFilter}
                onFilterChange={(value) => {
                  setMessageFilter(value)
                  setOpenMessageId(null)
                }}
                openMessage={openMessage}
                onOpen={(message) => {
                  setOpenMessageId(message.id)
                  // §13.3: opening a message moves it from new to read on its own. Silent, since
                  // the admin asked to read it rather than to change its status.
                  if (message.status === 'new') void setMessageStatus(message, 'read', false)
                }}
                onClose={() => setOpenMessageId(null)}
                onMarkRead={(message) => void setMessageStatus(message, 'read', true)}
                onMarkHandled={(message) => void setMessageStatus(message, 'done', true)}
              />
            )}
          </>
        )}
      </div>

      {toast && (
        <div className="fixed inset-x-0 bottom-6 z-50 flex justify-center px-5" role="status" aria-live="polite">
          <div className="flex items-start gap-3 rounded-2xl border border-border-subtle bg-surface-card px-4.5 py-3.5 shadow-xl">
            <span
              className={cn(
                'grid size-8 shrink-0 place-items-center rounded-pill',
                toast.icon === 'alert-circle' ? 'bg-status-danger-bg text-status-danger-fg' : 'bg-surface-brand-soft text-rose-500',
              )}
            >
              <Icon name={toast.icon} size={16} aria-hidden="true" />
            </span>
            <div>
              <div className="text-body-sm font-semibold text-ink-strong">{toast.title}</div>
              <div className="text-caption text-ink-muted">{toast.body}</div>
            </div>
          </div>
        </div>
      )}
    </AdminLayout>
  )
}

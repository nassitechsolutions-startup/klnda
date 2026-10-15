import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Navigate, useLocation } from 'react-router-dom'
import { Icon, type IconName } from '@/components/Icon'
import { Button } from '@/components/ui/button'
import { useSession } from '@/hooks/useSession'
import { cn } from '@/lib/utils'
import { AdminLayout } from './AdminLayout'
import { SettingsGeneralTab } from './components/SettingsGeneralTab'
import * as settingsApi from './lib/adminSettingsApi'
import type { AdminSettings } from './lib/adminSettingsApi'

/** §13.3 names three tabs. Only Général has a screen so far; the other two follow. */
const TABS = [{ key: 'general', icon: 'sliders-horizontal' as IconName }] as const

type TabKey = (typeof TABS)[number]['key']

function isDirty(a: AdminSettings, b: AdminSettings): boolean {
  return (Object.keys(a) as (keyof AdminSettings)[]).some((key) => a[key] !== b[key])
}

/**
 * Back-office › Paramètres (klnda-spec.md §13.3).
 *
 * Edits live in a draft and reach the server only on Enregistrer. These values apply to the
 * public side immediately once saved (§10.4) — a half-typed price must never be what a visitor
 * sees, and switching the platform into maintenance must be a deliberate, confirmed act rather
 * than the side effect of clicking a toggle.
 */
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
  const [toast, setToast] = useState<{ icon: IconName; title: string; body: string } | null>(null)

  useEffect(() => {
    if (session.user?.role !== 'admin') return
    setLoading(true)
    setLoadError(false)
    settingsApi
      .getSettings()
      .then((value) => {
        setSaved(value)
        setDraft(value)
      })
      .catch(() => setLoadError(true))
      .finally(() => setLoading(false))
  }, [session.user?.role])

  function showToast(icon: IconName, title: string, body: string) {
    setToast({ icon, title, body })
    window.setTimeout(() => setToast(null), 4200)
  }

  async function handleSave() {
    if (!draft) return
    setSaving(true)
    try {
      const result = await settingsApi.updateSettings(draft)
      setSaved(result)
      setDraft(result)
      showToast('check', t('admin.settings.toasts.saved.title'), t('admin.settings.toasts.saved.body'))
    } catch {
      showToast('alert-circle', t('admin.settings.toasts.saveFailed.title'), t('admin.settings.toasts.saveFailed.body'))
    } finally {
      setSaving(false)
    }
  }

  if (session.loading) return null
  if (!session.user) return <Navigate to="/connexion" state={{ from: location.pathname }} replace />
  if (session.user.role !== 'admin') {
    return (
      <div className="grid min-h-screen place-items-center bg-surface-page px-6 text-center">
        <p className="text-ink-muted">{t('admin.unauthorized')}</p>
      </div>
    )
  }

  const dirty = saved !== null && draft !== null && isDirty(saved, draft)

  return (
    <AdminLayout>
      <h1 className="font-display text-h2 font-semibold tracking-[-.02em] text-ink-strong">{t('admin.settings.title')}</h1>

      <div className="mt-4 flex flex-wrap gap-1.5 border-b border-border-subtle" role="tablist">
        {TABS.map((item) => (
          <button
            key={item.key}
            type="button"
            role="tab"
            aria-selected={tab === item.key}
            onClick={() => setTab(item.key)}
            className={cn(
              '-mb-px flex items-center gap-2 border-b-2 px-3.5 py-2.5 text-body-sm font-semibold transition-colors',
              tab === item.key ? 'border-rose-500 text-ink-strong' : 'border-transparent text-ink-muted hover:text-ink-strong',
            )}
          >
            <Icon name={item.icon} size={15} aria-hidden="true" />
            {t(`admin.settings.tabs.${item.key}`)}
          </button>
        ))}
      </div>

      <div className="mt-5">
        {loading ? (
          <div className="py-10 text-center text-body-sm text-ink-muted">…</div>
        ) : loadError || !draft ? (
          <div className="py-10 text-center text-body-sm text-status-danger-fg">{t('admin.errors.generic')}</div>
        ) : (
          <>
            {tab === 'general' && (
              <SettingsGeneralTab draft={draft} onChange={(patch) => setDraft((prev) => (prev ? { ...prev, ...patch } : prev))} />
            )}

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

import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Icon } from '@/components/Icon'
import { IconInput } from '@/components/IconInput'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { ApiRequestError } from '@/lib/api'
import { validateEmail } from '@/lib/email'
import { formatApptWhen } from '@/lib/formatting'
import { cn } from '@/lib/utils'
import type { AdminAccount } from '../lib/adminSettingsApi'

/** The three errors §6.5 names, in the order the form checks them, and the code lockout. */
export type AddAdminError = 'identity' | 'codeRequired' | 'codeWrong' | 'codeLocked'
type CodeError = Exclude<AddAdminError, 'identity'>

/** Maps a refused superadmin code to the message on the field; anything else is not the field's. */
function codeErrorFrom(err: unknown): CodeError | null {
  if (!(err instanceof ApiRequestError)) return null
  if (err.code === 'SUPERADMIN_CODE_INVALID') return 'codeWrong'
  if (err.code === 'SUPERADMIN_CODE_RATE_LIMITED') return 'codeLocked'
  return null
}

interface SettingsTeamTabProps {
  admins: AdminAccount[]
  onCreate: (input: { fullName: string; email: string; superadminCode: string }) => Promise<void>
  onRemove: (admin: AdminAccount) => Promise<void>
  /** Rejects with the API error so a refused code can be shown on the field. */
  onReinvite: (admin: AdminAccount, superadminCode: string) => Promise<void>
  /**
   * Whether the signed-in admin may add, re-invite and remove admins: the superadmin only (§2). The
   * API enforces it; an ordinary admin sees the team and a note instead of controls that would fail.
   */
  canManage: boolean
}

function initials(fullName: string): string {
  return fullName
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => word[0] ?? '')
    .join('')
    .slice(0, 2)
    .toUpperCase()
}

/**
 * Back-office › Paramètres › Équipe Admin (klnda-spec.md §13.3, §6.5).
 *
 * An admin never self-registers: a superadmin creates one from a name, an e-mail and the
 * superadmin code. The code is a platform secret, so the field is a password input, its value
 * never leaves this component except in the create request, and it is cleared on every outcome.
 */
export function SettingsTeamTab({ admins, onCreate, onRemove, onReinvite, canManage }: SettingsTeamTabProps) {
  const { t, i18n } = useTranslation()
  const [fullName, setFullName] = useState('')
  const [email, setEmail] = useState('')
  const [code, setCode] = useState('')
  const [showCode, setShowCode] = useState(false)
  const [error, setError] = useState<AddAdminError | null>(null)
  const [submitting, setSubmitting] = useState(false)
  /** The id of the admin whose invitation is being resent, if any. */
  const [reinviting, setReinviting] = useState<string | null>(null)
  // Removing an admin ends their access at once: one click on a small bin must not be enough.
  const [toRemove, setToRemove] = useState<AdminAccount | null>(null)
  const [removing, setRemoving] = useState(false)

  async function confirmRemove() {
    if (!toRemove) return
    setRemoving(true)
    try {
      await onRemove(toRemove)
    } finally {
      setRemoving(false)
      setToRemove(null)
    }
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault()
    // §6.5 checks identity first, then the code's presence, then its correctness server-side.
    if (!fullName.trim() || validateEmail(email)) {
      setError('identity')
      return
    }
    if (!code.trim()) {
      setError('codeRequired')
      return
    }

    setError(null)
    setSubmitting(true)
    try {
      await onCreate({ fullName: fullName.trim(), email: email.trim(), superadminCode: code })
      setFullName('')
      setEmail('')
    } catch (err) {
      // Only the wrong-code case belongs on this field (§6.5). Anything else is a request
      // failure the page reports as a toast, not a validation message on an input.
      const codeError = codeErrorFrom(err)
      if (codeError) setError(codeError)
    } finally {
      // Cleared whatever happened: a rejected code must not stay in the field waiting to be
      // resubmitted, and a successful creation must not leave the secret on screen.
      setCode('')
      // Hidden again for the next one: a code shown once must not be shown by default after.
      setShowCode(false)
      setSubmitting(false)
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <section className="rounded-2xl border border-border-subtle bg-surface-card p-5 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <h2 className="font-mono text-overline font-medium uppercase text-rose-500">{t('admin.settings.team.title')}</h2>
          <span className="font-mono text-caption text-ink-muted">{t('admin.settings.team.count', { count: admins.length })}</span>
        </div>

        <ul className="mt-4 flex flex-col gap-2">
          {admins.map((admin) => (
            <li
              key={admin.id}
              className="flex flex-wrap items-center gap-3.5 rounded-xl border border-border-subtle bg-surface-card p-3.5"
            >
              <span className="grid size-10 shrink-0 place-items-center rounded-pill bg-surface-brand-soft text-body-sm font-semibold text-rose-500">
                {initials(admin.fullName)}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-body font-semibold text-ink-strong">{admin.fullName}</span>
                <span className="block truncate text-body-sm text-ink-muted">{admin.email}</span>
              </span>
              <span
                className={cn(
                  'shrink-0 rounded-pill border px-2.5 py-1 text-caption font-semibold',
                  admin.role === 'superadmin'
                    ? 'border-rose-500/30 bg-surface-brand-soft text-rose-500'
                    : 'border-border text-ink-muted',
                )}
              >
                {t(`admin.settings.team.roles.${admin.role}`)}
              </span>
              <span className="shrink-0 text-caption text-ink-muted">
                {/* The API sends an ISO instant; shown in the platform's time zone, like every date here. */}
                {t('admin.settings.team.lastLogin')} {admin.lastLoginAt ? formatApptWhen(admin.lastLoginAt, i18n.language) : t('admin.settings.team.neverLoggedIn')}
                {admin.invitePending && ` · ${t('admin.settings.team.invitePending')}`}
              </span>
              {canManage && admin.invitePending && (
                <button
                  type="button"
                  onClick={() => setReinviting(reinviting === admin.id ? null : admin.id)}
                  aria-label={t('admin.settings.team.reinvite.open', { name: admin.fullName })}
                  aria-expanded={reinviting === admin.id}
                  className="grid size-9 shrink-0 place-items-center rounded-md border border-border-subtle text-ink-muted transition-colors hover:border-rose-500 hover:text-rose-500"
                >
                  <Icon name="mail" size={16} aria-hidden="true" />
                </button>
              )}
              {/* §6.5: a superadmin cannot be removed from the UI, so the control is absent
                  rather than present-and-disabled. */}
              {canManage && admin.role !== 'superadmin' && (
                <button
                  type="button"
                  onClick={() => setToRemove(admin)}
                  aria-label={t('admin.settings.team.remove', { name: admin.fullName })}
                  className="grid size-9 shrink-0 place-items-center rounded-md border border-border-subtle text-ink-muted transition-colors hover:border-status-danger-fg hover:text-status-danger-fg"
                >
                  <Icon name="trash-2" size={16} aria-hidden="true" />
                </button>
              )}
              {/* Gone with the pending state: an admin who activated meanwhile has nothing to resend. */}
              {canManage && admin.invitePending && reinviting === admin.id && (
                <ReinvitePanel admin={admin} onReinvite={onReinvite} onClose={() => setReinviting(null)} />
              )}
            </li>
          ))}
        </ul>
      </section>

      {!canManage && (
        <p className="flex items-center gap-2.5 rounded-2xl border border-border-subtle bg-surface-sunken p-4 text-body-sm text-ink-muted">
          <Icon name="shield-alert" size={17} className="shrink-0 text-rose-500" aria-hidden="true" />
          {t('admin.settings.team.superadminOnly')}
        </p>
      )}
      {canManage && (
      <section className="rounded-2xl border border-border-subtle bg-surface-card p-5 shadow-sm">
        <h2 className="font-mono text-overline font-medium uppercase text-rose-500">{t('admin.settings.team.add')}</h2>

        <form className="mt-4 flex flex-col gap-3.5" onSubmit={handleSubmit} noValidate>
          <div className="grid gap-3.5 sm:grid-cols-2">
            <label className="flex flex-col gap-1.5">
              <span className="text-caption font-medium text-ink-muted">{t('admin.settings.team.fields.name')}</span>
              <IconInput
                icon="user"
                aria-label={t('admin.settings.team.fields.name')}
                placeholder={t('admin.settings.team.placeholders.name')}
                value={fullName}
                error={error === 'identity' && !fullName.trim()}
                onChange={(event) => {
                  setFullName(event.target.value)
                  setError(null)
                }}
              />
            </label>
            <label className="flex flex-col gap-1.5">
              <span className="text-caption font-medium text-ink-muted">{t('admin.settings.team.fields.email')}</span>
              <IconInput
                icon="mail"
                type="email"
                aria-label={t('admin.settings.team.fields.email')}
                placeholder={t('admin.settings.team.placeholders.email')}
                value={email}
                error={error === 'identity' && Boolean(validateEmail(email))}
                onChange={(event) => {
                  setEmail(event.target.value)
                  setError(null)
                }}
              />
            </label>
          </div>

          <div className="flex flex-col gap-1.5">
            <label htmlFor="superadmin-code" className="text-caption font-medium text-ink-muted">
              {t('admin.settings.team.fields.code')} <span className="text-rose-500">*</span>
            </label>
            <IconInput
              id="superadmin-code"
              icon="shield-alert"
              type={showCode ? 'text' : 'password'}
              autoComplete="off"
              placeholder="••••••••"
              value={code}
              trailing={
                <button
                  type="button"
                  onClick={() => setShowCode((s) => !s)}
                  aria-label={t(showCode ? 'admin.settings.team.hideCode' : 'admin.settings.team.showCode')}
                  className="shrink-0 text-ink-subtle hover:text-ink-strong"
                >
                  <Icon name={showCode ? 'eye-off' : 'eye'} size={17} />
                </button>
              }
              error={error === 'codeRequired' || error === 'codeWrong'}
              aria-describedby="superadmin-code-hint"
              onChange={(event) => {
                setCode(event.target.value)
                setError(null)
              }}
            />
            {error && (
              <span className="text-caption text-status-danger-fg" role="alert">
                {t(`admin.settings.team.errors.${error}`)}
              </span>
            )}
            <span id="superadmin-code-hint" className="text-caption text-ink-muted">
              {t('admin.settings.team.codeHint')}
            </span>
          </div>

          <Button type="submit" className="self-start" disabled={submitting}>
            <Icon name="user-plus" size={16} aria-hidden="true" />
            {submitting ? t('admin.settings.team.creating') : t('admin.settings.team.submit')}
          </Button>
        </form>
      </section>
      )}
      <Dialog open={toRemove !== null} onOpenChange={(open) => !open && !removing && setToRemove(null)}>
        <DialogContent className="max-w-md">
          <DialogTitle>{t('admin.settings.team.confirmRemove.title', { name: toRemove?.fullName ?? '' })}</DialogTitle>
          <DialogDescription>{t('admin.settings.team.confirmRemove.body', { email: toRemove?.email ?? '' })}</DialogDescription>
          <div className="mt-4 flex justify-end gap-2">
            <Button variant="outline" disabled={removing} onClick={() => setToRemove(null)}>
              {t('admin.settings.team.confirmRemove.cancel')}
            </Button>
            <Button disabled={removing} onClick={() => void confirmRemove()}>
              {t('admin.settings.team.confirmRemove.confirm')}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}

/**
 * Sends an invited admin a fresh temporary password (§6.5), for when the first e-mail was lost or
 * its 72 hours ran out. Asks for the superadmin code again, handled like the creation form's:
 * masked, never kept after a submission.
 */
function ReinvitePanel({
  admin,
  onReinvite,
  onClose,
}: {
  admin: AdminAccount
  onReinvite: (admin: AdminAccount, superadminCode: string) => Promise<void>
  onClose: () => void
}) {
  const { t } = useTranslation()
  const [code, setCode] = useState('')
  const [error, setError] = useState<CodeError | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const fieldId = `reinvite-code-${admin.id}`

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault()
    if (!code.trim()) {
      setError('codeRequired')
      return
    }
    setError(null)
    setSubmitting(true)
    try {
      await onReinvite(admin, code)
      onClose()
    } catch (err) {
      setError(codeErrorFrom(err))
    } finally {
      // Cleared whatever happened, like the creation form's code.
      setCode('')
      setSubmitting(false)
    }
  }

  return (
    <form className="flex w-full flex-col gap-2.5 border-t border-border-subtle pt-3" onSubmit={handleSubmit} noValidate>
      <p className="text-body-sm text-ink-muted">{t('admin.settings.team.reinvite.body', { email: admin.email })}</p>
      <label htmlFor={fieldId} className="text-caption font-medium text-ink-muted">
        {t('admin.settings.team.fields.code')}
      </label>
      <IconInput
        id={fieldId}
        icon="shield-alert"
        type="password"
        autoComplete="off"
        placeholder="••••••••"
        value={code}
        error={error !== null}
        onChange={(event) => {
          setCode(event.target.value)
          setError(null)
        }}
      />
      {error && (
        <span className="text-caption text-status-danger-fg" role="alert">
          {t(`admin.settings.team.errors.${error}`)}
        </span>
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" size="sm" disabled={submitting}>
          <Icon name="mail" size={15} aria-hidden="true" />
          {submitting ? t('admin.settings.team.reinvite.sending') : t('admin.settings.team.reinvite.submit')}
        </Button>
        <Button type="button" size="sm" variant="outline" onClick={onClose} disabled={submitting}>
          {t('admin.settings.team.reinvite.cancel')}
        </Button>
      </div>
    </form>
  )
}

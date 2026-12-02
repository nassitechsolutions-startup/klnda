import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Icon } from '@/components/Icon'
import { IconInput } from '@/components/IconInput'
import { Button } from '@/components/ui/button'
import { ApiRequestError } from '@/lib/api'
import { validateEmail } from '@/lib/email'
import { cn } from '@/lib/utils'
import type { AdminAccount } from '../lib/adminSettingsApi'

/** The three errors §6.5 names, in the order the form checks them. */
export type AddAdminError = 'identity' | 'codeRequired' | 'codeWrong'

interface SettingsTeamTabProps {
  admins: AdminAccount[]
  onCreate: (input: { fullName: string; email: string; superadminCode: string }) => Promise<void>
  onRemove: (admin: AdminAccount) => Promise<void>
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
export function SettingsTeamTab({ admins, onCreate, onRemove }: SettingsTeamTabProps) {
  const { t } = useTranslation()
  const [fullName, setFullName] = useState('')
  const [email, setEmail] = useState('')
  const [code, setCode] = useState('')
  const [showCode, setShowCode] = useState(false)
  const [error, setError] = useState<AddAdminError | null>(null)
  const [submitting, setSubmitting] = useState(false)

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
      if (err instanceof ApiRequestError && err.code === 'SUPERADMIN_CODE_INVALID') setError('codeWrong')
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
                {t('admin.settings.team.lastLogin')} {admin.lastLoginAt ?? t('admin.settings.team.neverLoggedIn')}
              </span>
              {/* §6.5: a superadmin cannot be removed from the UI, so the control is absent
                  rather than present-and-disabled. */}
              {admin.role !== 'superadmin' && (
                <button
                  type="button"
                  onClick={() => void onRemove(admin)}
                  aria-label={t('admin.settings.team.remove', { name: admin.fullName })}
                  className="grid size-9 shrink-0 place-items-center rounded-md border border-border-subtle text-ink-muted transition-colors hover:border-status-danger-fg hover:text-status-danger-fg"
                >
                  <Icon name="trash-2" size={16} aria-hidden="true" />
                </button>
              )}
            </li>
          ))}
        </ul>
      </section>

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
    </div>
  )
}

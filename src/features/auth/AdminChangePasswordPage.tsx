import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useNavigate } from 'react-router-dom'
import { Icon } from '@/components/Icon'
import { IconInput } from '@/components/IconInput'
import { Logo } from '@/components/Logo'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Field } from '@/components/ui/field'
import { useSession } from '@/hooks/useSession'
import { ApiRequestError } from '@/lib/api'
import { PasswordRulesChecklist } from './components/PasswordRulesChecklist'
import * as authApi from './lib/authApi'
import { adminPasswordRules } from './lib/validation'

type FieldName = 'current' | 'password' | 'passwordConfirm'

// Forced password change on an admin's first login — spec §6.5. Not skippable: there is no back
// link, and the reference mockup (Changement mot de passe - Tech.dc.html) deliberately has no
// language switcher or theme toggle of its own, only the logo and an "admin" badge — this page
// follows that minimal chrome rather than reusing the marketing header pattern.
//
// Reached only after logging in at /connexion with the temporary password a superadmin issued
// (POST /api/auth/login accepts it and returns nextStep: 'change-password') — this screen relies
// on that session rather than asking for an email itself. The "current password" field re-asks
// for the same temporary password as a step-up confirmation before allowing the change.
export function AdminChangePasswordPage() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const session = useSession()

  const [current, setCurrent] = useState('')
  const [password, setPassword] = useState('')
  const [passwordConfirm, setPasswordConfirm] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [touched, setTouched] = useState<Partial<Record<FieldName, boolean>>>({})
  const [saving, setSaving] = useState(false)
  const [serverError, setServerError] = useState<string>()
  const [done, setDone] = useState(false)

  const rules = useMemo(() => adminPasswordRules(password, current, passwordConfirm), [password, current, passwordConfirm])

  const fieldErrors = useMemo(() => {
    const errors: Partial<Record<FieldName, string>> = {}

    if (!current.trim()) errors.current = t('adminChangePassword.errors.currentRequired')
    if (!rules.length || !rules.upperLower || !rules.digit || !rules.different) {
      errors.password = t('adminChangePassword.errors.passwordWeak')
    }
    if (!rules.match) errors.passwordConfirm = t('adminChangePassword.errors.passwordMismatch')

    return errors
  }, [current, rules, t])

  function showError(field: FieldName) {
    return touched[field] ? fieldErrors[field] : undefined
  }

  const ready = Object.keys(fieldErrors).length === 0

  function describeApiError(err: unknown): string {
    if (err instanceof ApiRequestError) {
      switch (err.code) {
        case 'CURRENT_PASSWORD_INCORRECT':
          return t('adminChangePassword.errors.currentIncorrect')
        case 'TEMP_PASSWORD_EXPIRED':
          return t('adminChangePassword.errors.tempExpired')
        case 'PASSWORD_WEAK':
          return t('adminChangePassword.errors.passwordWeak')
        case 'PASSWORD_MISMATCH':
          return t('adminChangePassword.errors.passwordMismatch')
        default:
          return t('auth.errors.generic')
      }
    }
    return t('auth.errors.generic')
  }

  async function handleSubmit() {
    if (!ready) {
      setTouched({ current: true, password: true, passwordConfirm: true })
      return
    }
    setServerError(undefined)
    setSaving(true)
    try {
      await authApi.changePassword({ currentPassword: current, newPassword: password, newPasswordConfirm: passwordConfirm })
      // The API ended every session and opened a fresh one for this tab. Read it now: the app still
      // held the account as it was before (forced change pending, or none at all once the old session
      // ended), and the back-office's gate sent the admin to the change page or the login page
      // instead of in.
      await session.refresh()
      setDone(true)
    } catch (err) {
      if (err instanceof ApiRequestError && err.code === 'UNAUTHENTICATED') {
        navigate('/connexion')
        return
      }
      setServerError(describeApiError(err))
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="relative flex min-h-screen items-center justify-center overflow-hidden bg-surface-sunken p-6 sm:p-10">
      <div
        aria-hidden="true"
        className="absolute inset-0"
        style={{
          backgroundImage:
            'linear-gradient(var(--color-border-subtle) 1px, transparent 1px), linear-gradient(90deg, var(--color-border-subtle) 1px, transparent 1px)',
          backgroundSize: '72px 72px',
          opacity: 0.45,
          maskImage: 'radial-gradient(closest-side at 50% 40%, #000, transparent)',
          WebkitMaskImage: 'radial-gradient(closest-side at 50% 40%, #000, transparent)',
        }}
      />

      <div className="relative w-full max-w-130">
        <div className="flex items-center justify-center gap-2.5">
          <Logo size={28} />
          <span className="rounded-pill bg-surface-brand-soft px-2.5 py-1 font-mono text-caption font-medium tracking-widest text-rose-500 uppercase">
            {t('adminChangePassword.badge')}
          </span>
        </div>

        <Card className="mt-5.5 rounded-xl p-8.5 shadow-xl">
          <div className="flex w-fit items-center gap-2.5 rounded-pill border border-border-subtle bg-surface-sunken px-3.5 py-1.5 font-mono text-caption font-medium tracking-[.08em] text-ink-muted uppercase">
            <span className="size-1.5 rounded-pill bg-rose-500" />
            {t('adminChangePassword.step')}
          </div>
          <h1 className="mt-4.5 font-display text-h1 font-semibold tracking-[-.03em] text-ink-strong">
            {t('adminChangePassword.title')}
          </h1>
          <p className="mt-2 max-w-[46ch] text-body text-ink-muted">{t('adminChangePassword.sub')}</p>

          <div className="mt-5 flex items-start gap-2.5 rounded-md border border-rose-500 bg-surface-brand-soft px-3.5 py-3 text-body-sm text-ink-strong">
            <Icon name="lock" size={17} className="mt-0.5 shrink-0 text-rose-500" />
            <span>{t('adminChangePassword.blocking')}</span>
          </div>

          {serverError && (
            <div className="mt-4 flex items-start gap-2.5 rounded-md border border-status-danger-fg bg-status-danger-bg px-3.5 py-3 text-body-sm text-status-danger-fg">
              <Icon name="alert-circle" size={17} className="mt-0.5 shrink-0" />
              <span>{serverError}</span>
            </div>
          )}

          <div className="mt-5.5 flex flex-col gap-4">
            <Field label={t('adminChangePassword.currentLabel')} htmlFor="current" error={showError('current')}>
              <IconInput
                id="current"
                icon="key-round"
                type="password"
                autoComplete="current-password"
                value={current}
                onChange={(e) => {
                  setCurrent(e.target.value)
                  setServerError(undefined)
                }}
                onBlur={() => setTouched((prev) => ({ ...prev, current: true }))}
                placeholder="••••••••••"
                error={Boolean(showError('current'))}
                inputClassName="font-mono tracking-[.14em]"
              />
            </Field>

            <Field label={t('adminChangePassword.newLabel')} htmlFor="password" error={showError('password')}>
              <IconInput
                id="password"
                icon="lock"
                type={showPassword ? 'text' : 'password'}
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                onBlur={() => setTouched((prev) => ({ ...prev, password: true }))}
                placeholder="••••••••"
                error={Boolean(showError('password'))}
                trailing={
                  <button
                    type="button"
                    onClick={() => setShowPassword((s) => !s)}
                    aria-label={t(showPassword ? 'auth.hidePassword' : 'auth.showPassword')}
                    className="-mr-2 grid size-10 shrink-0 place-items-center text-ink-subtle hover:text-ink-strong"
                  >
                    <Icon name={showPassword ? 'eye-off' : 'eye'} size={17} />
                  </button>
                }
              />
            </Field>

            <Field label={t('adminChangePassword.confirmLabel')} htmlFor="passwordConfirm" error={showError('passwordConfirm')}>
              <IconInput
                id="passwordConfirm"
                icon="lock"
                type={showPassword ? 'text' : 'password'}
                autoComplete="new-password"
                value={passwordConfirm}
                onChange={(e) => setPasswordConfirm(e.target.value)}
                onBlur={() => setTouched((prev) => ({ ...prev, passwordConfirm: true }))}
                placeholder="••••••••"
                error={Boolean(showError('passwordConfirm'))}
              />
            </Field>

            <PasswordRulesChecklist
              items={[
                { id: 'length', label: t('adminChangePassword.rules.length'), ok: rules.length },
                { id: 'upperLower', label: t('adminChangePassword.rules.upperLower'), ok: rules.upperLower },
                { id: 'digit', label: t('adminChangePassword.rules.digit'), ok: rules.digit },
                { id: 'different', label: t('adminChangePassword.rules.different'), ok: rules.different },
                { id: 'match', label: t('adminChangePassword.rules.match'), ok: rules.match },
              ]}
            />

            <Button type="button" onClick={handleSubmit} disabled={!ready || saving} size="lg">
              {saving ? <Icon name="rotate-cw" size={16} className="animate-spin-slow" /> : t('adminChangePassword.cta')}
            </Button>
            <div className="text-center font-mono text-caption text-ink-muted">{t('adminChangePassword.noSkip')}</div>
          </div>
        </Card>
      </div>

      {done && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-surface-overlay p-6 backdrop-blur-md">
          <div className="max-w-95 rounded-2xl border border-border-subtle bg-surface-card p-8.5 text-center shadow-xl">
            <div className="mx-auto grid size-14.5 place-items-center rounded-pill bg-gradient-brand text-white shadow-brand">
              <Icon name="check" size={22} />
            </div>
            <div className="mt-4.5 font-display text-h2 font-semibold tracking-[-.03em] text-ink-strong">
              {t('adminChangePassword.success.title')}
            </div>
            <p className="mt-2 text-body-sm text-ink-muted">{t('adminChangePassword.success.body')}</p>
            <Button asChild size="lg" className="mt-5 w-full">
              <Link to="/admin">
                {t('adminChangePassword.success.cta')}
                <Icon name="arrow-right" size={16} />
              </Link>
            </Button>
          </div>
        </div>
      )}
    </div>
  )
}

import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useSearchParams } from 'react-router-dom'
import { Icon, type IconName } from '@/components/Icon'
import { IconInput } from '@/components/IconInput'
import { Logo } from '@/components/Logo'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Field } from '@/components/ui/field'
import { useTheme } from '@/hooks/useTheme'
import { ApiRequestError } from '@/lib/api'
import { cn } from '@/lib/utils'
import { PasswordRulesChecklist } from './components/PasswordRulesChecklist'
import { PasswordStrengthMeter } from './components/PasswordStrengthMeter'
import { ResetStepper } from './components/ResetStepper'
import * as authApi from './lib/authApi'
import { passwordResetRules, validateEmail } from './lib/validation'

type Screen = 'ask' | 'sent' | 'reset'
type FieldName = 'email' | 'password' | 'passwordConfirm'

const SCREEN_ORDER: Screen[] = ['ask', 'sent', 'reset']
const SCREEN_ICON: Record<Screen, IconName> = { ask: 'key-round', sent: 'mail-check', reset: 'lock' }

// Forgot password — spec §6.4: email step (anti-enumeration response), confirmation step with a
// resend cooldown, and the reset step with live password rules. Mot de passe oublié - Tech.dc.html.
//
// The reset step is normally reached by clicking the link mailed to the user, i.e. a fresh page
// load of /mot-de-passe-oublie?token=... — not a client-side transition from "ask"/"sent". Those
// two screens still exist for the case a token isn't in the URL yet.
export function ForgotPasswordPage() {
  const { t, i18n } = useTranslation()
  const { theme, toggleTheme } = useTheme()
  const [searchParams] = useSearchParams()
  const tokenFromUrl = searchParams.get('token')

  const [screen, setScreen] = useState<Screen>(tokenFromUrl ? 'reset' : 'ask')
  const [resetToken, setResetToken] = useState(tokenFromUrl ?? '')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [passwordConfirm, setPasswordConfirm] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [touched, setTouched] = useState<Partial<Record<FieldName, boolean>>>({})
  const [loading, setLoading] = useState(false)
  const [serverError, setServerError] = useState<string>()
  const [resendLeft, setResendLeft] = useState(0)
  // Dev-only: the API echoes the reset link back in non-production so the "I received the link"
  // shortcut works without a real email provider (see server/src/lib/email.ts). Never set in
  // production — the button that uses it doesn't render without it.
  const [devResetUrl, setDevResetUrl] = useState<string>()
  const [done, setDone] = useState(false)

  const resendInterval = useRef<number | undefined>(undefined)

  useEffect(() => () => window.clearInterval(resendInterval.current), [])

  function startResendCountdown(seconds: number) {
    window.clearInterval(resendInterval.current)
    setResendLeft(seconds)
    resendInterval.current = window.setInterval(() => {
      setResendLeft((s) => {
        if (s <= 1) {
          window.clearInterval(resendInterval.current)
          return 0
        }
        return s - 1
      })
    }, 1000)
  }

  const rules = useMemo(() => passwordResetRules(password, passwordConfirm), [password, passwordConfirm])

  const fieldErrors = useMemo(() => {
    const errors: Partial<Record<FieldName, string>> = {}

    if (screen === 'ask') {
      const emailError = validateEmail(email)
      if (emailError) errors.email = t(emailError === 'required' ? 'forgotPassword.errors.emailRequired' : 'forgotPassword.errors.emailInvalid')
    }

    if (screen === 'reset') {
      if (!rules.length) errors.password = t('forgotPassword.errors.passwordTooShort')
      if (passwordConfirm && !rules.match) errors.passwordConfirm = t('forgotPassword.errors.passwordMismatch')
    }

    return errors
  }, [screen, email, passwordConfirm, rules, t])

  function showError(field: FieldName) {
    return touched[field] ? fieldErrors[field] : undefined
  }

  function markTouched(field: FieldName) {
    setTouched((prev) => ({ ...prev, [field]: true }))
  }

  const askReady = email.trim() !== '' && !fieldErrors.email
  const resetReady = rules.length && rules.match

  function describeApiError(err: unknown): string {
    if (err instanceof ApiRequestError) {
      switch (err.code) {
        case 'PASSWORD_TOO_SHORT':
          return t('forgotPassword.errors.passwordTooShort')
        case 'PASSWORD_MISMATCH':
          return t('forgotPassword.errors.passwordMismatch')
        default:
          return t('auth.errors.generic')
      }
    }
    return t('auth.errors.generic')
  }

  async function handleSendLink() {
    if (!askReady) {
      markTouched('email')
      return
    }
    setServerError(undefined)
    setLoading(true)
    try {
      const result = await authApi.forgotPassword({ email: email.trim() })
      setScreen('sent')
      setDevResetUrl(result.devResetUrl)
      startResendCountdown(result.resendAfterSeconds)
    } catch (err) {
      setServerError(describeApiError(err))
    } finally {
      setLoading(false)
    }
  }

  async function handleResend() {
    if (resendLeft > 0) return
    try {
      const result = await authApi.forgotPassword({ email: email.trim() })
      setDevResetUrl(result.devResetUrl)
      startResendCountdown(result.resendAfterSeconds)
    } catch (err) {
      setServerError(describeApiError(err))
    }
  }

  async function handleSavePassword() {
    if (!resetReady) {
      setTouched((prev) => ({ ...prev, password: true, passwordConfirm: true }))
      return
    }
    setServerError(undefined)
    setLoading(true)
    try {
      await authApi.resetPassword({ token: resetToken, password, passwordConfirm })
      setDone(true)
    } catch (err) {
      if (err instanceof ApiRequestError && err.code === 'LINK_EXPIRED') {
        setScreen('ask')
        setResetToken('')
        setPassword('')
        setPasswordConfirm('')
        setTouched({})
        setServerError(t('forgotPassword.errors.expiredLink'))
      } else {
        setServerError(describeApiError(err))
      }
    } finally {
      setLoading(false)
    }
  }

  const tips = t('forgotPassword.tips', { returnObjects: true }) as string[]
  const stepIndex = SCREEN_ORDER.indexOf(screen)
  const stepLabels = t('forgotPassword.steps', { returnObjects: true }) as string[]

  return (
    <div className="flex min-h-screen flex-col bg-surface-page">
      <div className="flex items-center justify-between border-b border-border-subtle px-6 py-5 sm:px-10">
        <Link to="/" className="flex items-center">
          <Logo size={26} />
        </Link>
        <div className="flex items-center gap-2">
          <div className="flex overflow-hidden rounded-md border border-border-subtle font-mono text-caption font-medium">
            <button
              type="button"
              onClick={() => i18n.changeLanguage('fr')}
              className={cn('px-2.5 py-1.5', i18n.language === 'fr' ? 'bg-rose-500 text-white' : 'text-ink-muted')}
            >
              FR
            </button>
            <button
              type="button"
              onClick={() => i18n.changeLanguage('en')}
              className={cn('px-2.5 py-1.5', i18n.language === 'en' ? 'bg-rose-500 text-white' : 'text-ink-muted')}
            >
              EN
            </button>
          </div>
          <button
            type="button"
            onClick={toggleTheme}
            aria-label="Theme"
            className="grid size-9 place-items-center rounded-md border border-border-subtle text-ink-muted transition-colors hover:border-rose-500 hover:text-rose-500"
          >
            <Icon name={theme === 'dark' ? 'sun' : 'moon'} size={17} />
          </button>
        </div>
      </div>

      <div className="flex flex-1 items-center justify-center px-6 py-10">
        <div className="w-full max-w-125">
          <ResetStepper current={stepIndex} labels={stepLabels} />

          <Card className="mt-5.5 rounded-xl p-8.5 shadow-xl">
            <div className="grid size-11.5 place-items-center rounded-md bg-surface-brand-soft text-rose-500">
              <Icon name={SCREEN_ICON[screen]} size={20} />
            </div>
            <h1 className="mt-4.5 font-display text-h2 font-semibold tracking-[-.03em] text-ink-strong">
              {t(`forgotPassword.screens.${screen}.title`)}
            </h1>
            <p className="mt-2 max-w-[44ch] text-body text-ink-muted">{t(`forgotPassword.screens.${screen}.sub`)}</p>

            {serverError && (
              <div className="mt-5 flex items-start gap-2.5 rounded-md border border-status-danger-fg bg-status-danger-bg px-3.5 py-3 text-body-sm text-status-danger-fg">
                <Icon name="alert-circle" size={17} className="mt-0.5 shrink-0" />
                <span>{serverError}</span>
              </div>
            )}

            {screen === 'ask' && (
              <div className="mt-6 flex flex-col gap-4">
                <Field label={t('forgotPassword.email.label')} htmlFor="email" error={showError('email')}>
                  <IconInput
                    id="email"
                    type="email"
                    icon="mail"
                    autoComplete="email"
                    value={email}
                    onChange={(e) => {
                      setEmail(e.target.value)
                      setServerError(undefined)
                    }}
                    onBlur={() => markTouched('email')}
                    placeholder="vous@exemple.cm"
                    error={Boolean(showError('email'))}
                  />
                </Field>
                <Button type="button" onClick={handleSendLink} disabled={!askReady || loading} size="lg">
                  {loading ? <Icon name="rotate-cw" size={16} className="animate-spin-slow" /> : t('forgotPassword.send')}
                </Button>
                <Link
                  to="/connexion"
                  className="flex items-center justify-center gap-2 text-body-sm font-semibold text-rose-500 hover:text-rose-600"
                >
                  <Icon name="arrow-left" size={15} />
                  {t('forgotPassword.backToLogin')}
                </Link>
              </div>
            )}

            {screen === 'sent' && (
              <div className="mt-6 flex flex-col gap-3.5">
                <div className="flex items-center gap-3 rounded-md border border-border-subtle bg-surface-sunken px-4 py-4">
                  <span className="grid size-8.5 shrink-0 place-items-center rounded-md border border-border-subtle bg-surface-card text-rose-500">
                    <Icon name="at-sign" size={16} />
                  </span>
                  <div className="min-w-0">
                    <div className="font-mono text-overline text-ink-muted uppercase">{t('forgotPassword.sentTo')}</div>
                    <div className="truncate text-body-sm font-semibold text-ink-strong">{email || 'vous@exemple.cm'}</div>
                  </div>
                </div>

                <div className="flex flex-col gap-2">
                  {tips.map((tip) => (
                    <div key={tip} className="flex items-start gap-2.5 text-body-sm text-ink-muted">
                      <Icon name="check" size={15} className="mt-0.5 shrink-0 text-rose-500" />
                      <span>{tip}</span>
                    </div>
                  ))}
                </div>

                <Button type="button" variant="outline" size="lg" onClick={handleResend} disabled={resendLeft > 0}>
                  {resendLeft > 0 ? t('forgotPassword.resendIn', { seconds: resendLeft }) : t('forgotPassword.resend')}
                </Button>
                {devResetUrl && (
                  <Button type="button" size="lg" onClick={() => window.location.assign(devResetUrl)}>
                    {t('forgotPassword.openLink')}
                  </Button>
                )}
                <Link
                  to="/connexion"
                  className="flex items-center justify-center gap-2 text-body-sm font-semibold text-rose-500 hover:text-rose-600"
                >
                  <Icon name="arrow-left" size={15} />
                  {t('forgotPassword.backToLogin')}
                </Link>
              </div>
            )}

            {screen === 'reset' && (
              <div className="mt-6 flex flex-col gap-4">
                <div className="flex flex-col gap-2">
                  <label htmlFor="password" className="text-body-sm font-semibold text-ink-strong">
                    {t('forgotPassword.password.label')}
                  </label>
                  <IconInput
                    id="password"
                    icon="lock"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    value={password}
                    onChange={(e) => {
                      setPassword(e.target.value)
                      setServerError(undefined)
                    }}
                    onBlur={() => markTouched('password')}
                    placeholder="••••••••"
                    error={Boolean(showError('password'))}
                    trailing={
                      <button
                        type="button"
                        onClick={() => setShowPassword((s) => !s)}
                        aria-label={t(showPassword ? 'auth.hidePassword' : 'auth.showPassword')}
                        className="shrink-0 text-ink-subtle hover:text-ink-strong"
                      >
                        <Icon name={showPassword ? 'eye-off' : 'eye'} size={17} />
                      </button>
                    }
                  />
                  {showError('password') && <span className="text-caption text-status-danger-fg">{showError('password')}</span>}
                  {password && <PasswordStrengthMeter password={password} />}
                </div>

                <Field label={t('forgotPassword.passwordConfirm.label')} htmlFor="passwordConfirm" error={showError('passwordConfirm')}>
                  <IconInput
                    id="passwordConfirm"
                    icon="lock"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    value={passwordConfirm}
                    onChange={(e) => {
                      setPasswordConfirm(e.target.value)
                      setServerError(undefined)
                    }}
                    onBlur={() => markTouched('passwordConfirm')}
                    placeholder="••••••••"
                    error={Boolean(showError('passwordConfirm'))}
                  />
                </Field>

                <PasswordRulesChecklist
                  items={[
                    { id: 'length', label: t('forgotPassword.rules.length'), ok: rules.length },
                    { id: 'digit', label: t('forgotPassword.rules.digit'), ok: rules.digit },
                    { id: 'match', label: t('forgotPassword.rules.match'), ok: rules.match },
                  ]}
                />

                <Button type="button" onClick={handleSavePassword} disabled={!resetReady || loading} size="lg">
                  {loading ? <Icon name="rotate-cw" size={16} className="animate-spin-slow" /> : t('forgotPassword.save')}
                </Button>
              </div>
            )}
          </Card>
        </div>
      </div>

      {done && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-surface-overlay p-6 backdrop-blur-md">
          <div className="max-w-90 rounded-2xl border border-border-subtle bg-surface-card p-8.5 text-center shadow-xl">
            <div className="mx-auto grid size-14.5 place-items-center rounded-pill bg-gradient-brand text-white shadow-brand">
              <Icon name="check" size={22} />
            </div>
            <div className="mt-4.5 font-display text-h2 font-semibold tracking-[-.03em] text-ink-strong">
              {t('forgotPassword.success.title')}
            </div>
            <p className="mt-2 text-body-sm text-ink-muted">{t('forgotPassword.success.body')}</p>
            <Button asChild size="lg" className="mt-5 w-full">
              <Link to="/connexion">{t('forgotPassword.success.cta')}</Link>
            </Button>
          </div>
        </div>
      )}
    </div>
  )
}

import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { Icon } from '@/components/Icon'
import { IconInput } from '@/components/IconInput'
import { LanguageSwitch } from '@/components/LanguageSwitch'
import { Logo } from '@/components/Logo'
import { ThemeToggle } from '@/components/ThemeToggle'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Field } from '@/components/ui/field'
import { useSession } from '@/hooks/useSession'
import { destinationAfterLogin } from '@/lib/spaceHome'
import { cn } from '@/lib/utils'
import { ApiRequestError } from '@/lib/api'
import { navigateAway } from '@/lib/browserNavigation'
import { AuthVisualPanel } from './components/AuthVisualPanel'
import { GoogleGlyph } from './components/GoogleGlyph'
import { OtpInput } from './components/OtpInput'
import { PasswordStrengthMeter } from './components/PasswordStrengthMeter'
import * as authApi from './lib/authApi'
import { PHONE_COUNTRIES } from './lib/countries'
import { isOtpComplete, validateEmail, validateName, validatePassword, validatePasswordConfirm, validatePhone } from './lib/validation'

type Screen = 'login' | 'signup' | 'profile' | 'otp'
type NoticeReason = 'login' | 'google' | 'signup'
type FieldName = 'name' | 'email' | 'password' | 'passwordConfirm' | 'phone' | 'terms'

/**
 * What /api/auth/google/callback sends back in ?google= (server/src/routes/googleAuth.ts). The
 * successes lead to a screen; everything else is a message. An unknown value reads as "failed".
 */
const GOOGLE_ERROR_KEYS: Record<string, string> = {
  cancelled: 'auth.errors.googleCancelled',
  failed: 'auth.errors.googleFailed',
  email_taken: 'auth.errors.googleEmailTaken',
  email_taken_pro: 'auth.errors.proEmailTaken',
  client_account: 'auth.errors.googleClientAccount',
  email_unverified: 'auth.errors.googleEmailUnverified',
  banned: 'auth.errors.accountBanned',
  not_allowed: 'auth.errors.googleNotAllowed',
  unavailable: 'auth.errors.googleUnavailable',
}

/** A path inside the app, never another site: the same rule the API applies to ?from=. */
function safeFrom(raw: string | null | undefined): string | undefined {
  if (!raw || !raw.startsWith('/') || raw.startsWith('//') || /[\\\s]/.test(raw)) return undefined
  return raw
}

const EMPTY_CODE = ['', '', '', '', '', '']
const REDIRECT_DELAY_MS = 1200

// Login, signup, the mandatory phone step, and OTP verification — spec §6.1-6.3.1. Forgot
// password, admin password change, and company onboarding are separate mockups/screens, out of
// scope for this page.
export function AuthPage({ initialScreen = 'login' }: { initialScreen?: 'login' | 'signup' }) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const location = useLocation()
  const session = useSession()

  const [screen, setScreen] = useState<Screen>(initialScreen)
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [passwordConfirm, setPasswordConfirm] = useState('')
  const [country, setCountry] = useState<string>(PHONE_COUNTRIES[0].code)
  const [phone, setPhone] = useState('')
  const [termsAccepted, setTermsAccepted] = useState(false)
  const [showPassword, setShowPassword] = useState(false)
  const [touched, setTouched] = useState<Partial<Record<FieldName, boolean>>>({})
  const [code, setCode] = useState<string[]>(EMPTY_CODE)
  const [otpError, setOtpError] = useState(false)
  const [resendLeft, setResendLeft] = useState(0)
  const [loading, setLoading] = useState(false)
  const [serverError, setServerError] = useState<string>()
  const [noticeReason, setNoticeReason] = useState<NoticeReason>()
  const [success, setSuccess] = useState(false)
  // Undefined while asking the API; the button explains itself when Google is off.
  const [googleAvailable, setGoogleAvailable] = useState<boolean>()

  const timeouts = useRef<number[]>([])
  const resendInterval = useRef<number | undefined>(undefined)

  useEffect(
    () => () => {
      timeouts.current.forEach((id) => window.clearTimeout(id))
      window.clearInterval(resendInterval.current)
    },
    [],
  )

  useEffect(() => {
    let cancelled = false
    authApi
      .getProviders()
      .then((providers) => !cancelled && setGoogleAvailable(providers.google))
      .catch(() => !cancelled && setGoogleAvailable(false))
    return () => {
      cancelled = true
    }
  }, [])

  // Already signed in, on the login or signup page (a bookmark, the back button): straight to the
  // account's own place, rather than a form that would open a second session. Checked once the
  // session is known, on arrival only — the signup itself goes through screens that keep the
  // person here while signed in (phone, code). A client still missing a verified phone is taken to
  // the phone step instead.
  // Decided at the first render: a return from Google is not an arrival (the Google effect below
  // clears ?google= from the URL before the session is known), and neither is anything after the
  // person has started a login, a signup or a Google sign-in on this page (handleSubmit, handleGoogleAuth).
  const arrivalChecked = useRef(new URLSearchParams(location.search).has('google'))
  useEffect(() => {
    if (arrivalChecked.current || session.loading) return
    arrivalChecked.current = true
    const me = session.user
    if (!me) return
    if (me.role === 'client' && !me.phoneVerifiedAt) {
      // Signed in but the phone step was never finished: that step, not the login form again.
      setScreen('profile')
      setNoticeReason('login')
      return
    }
    navigate(destinationAfterLogin(me, (location.state as { from?: string } | null)?.from), { replace: true })
    // Runs once, when the session is first known.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session.loading])

  // Back from Google (§6.2): the API has already opened the session when it says so.
  useEffect(() => {
    const params = new URLSearchParams(location.search)
    const outcome = params.get('google')
    if (!outcome) return
    const from = safeFrom(params.get('from'))
    // Consumed once: a reload or the back button must not replay it.
    navigate({ pathname: location.pathname, search: '' }, { replace: true, state: from ? { from } : location.state })
    if (outcome === 'profile') {
      void session.refresh()
      setScreen('profile')
      setNoticeReason('google')
      setTouched({})
    } else if (outcome === 'done') {
      finish(from)
    } else if (outcome === 'pro-onboarding') {
      setSuccess(true)
      void session.refresh().then(() => after(REDIRECT_DELAY_MS, () => navigate('/onboarding-entreprise')))
    } else {
      setServerError(t(GOOGLE_ERROR_KEYS[outcome] ?? 'auth.errors.googleFailed'))
    }
    // Runs once, on arrival.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  function after(ms: number, run: () => void) {
    timeouts.current.push(window.setTimeout(run, ms))
  }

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

  const isLogin = screen === 'login'
  const isSignup = screen === 'signup'
  const isProfile = screen === 'profile'
  const isOtp = screen === 'otp'
  // No dedicated pro-signup screen exists in the reference mockups (the Auth screen has no role
  // picker) — reusing the exact same form, distinguished only by entry URL, was the deliberate
  // choice over inventing UI the design never specified.
  const isProSignup = new URLSearchParams(location.search).get('type') === 'pro'

  const fieldErrors = useMemo(() => {
    const errors: Partial<Record<FieldName, string>> = {}

    if (isSignup) {
      if (validateName(name)) errors.name = t('auth.errors.nameRequired')
    }

    if (isLogin || isSignup) {
      const emailError = validateEmail(email)
      if (emailError) errors.email = t(emailError === 'required' ? 'auth.errors.emailRequired' : 'auth.errors.emailInvalid')

      const passwordError = validatePassword(password)
      if (passwordError) errors.password = t(passwordError === 'required' ? 'auth.errors.passwordRequired' : 'auth.errors.passwordTooShort')
    }

    if (isSignup && validatePasswordConfirm(password, passwordConfirm)) {
      errors.passwordConfirm = t('auth.errors.passwordMismatch')
    }

    if (isProfile) {
      const phoneError = validatePhone(phone)
      if (phoneError) errors.phone = t(phoneError === 'required' ? 'auth.errors.phoneRequired' : 'auth.errors.phoneIncomplete')
    }

    return errors
  }, [isLogin, isSignup, isProfile, name, email, password, passwordConfirm, phone, t])

  const termsMissing = isSignup && !termsAccepted
  const otpIncomplete = isOtp && !isOtpComplete(code)
  // Spec §6.3: the phone step's Continue stays disabled until the number is valid; the other
  // screens let the client submit and surface the errors instead.
  const blocked = (isProfile && Boolean(fieldErrors.phone)) || (isOtp && otpIncomplete)

  function showError(field: FieldName) {
    return touched[field] ? fieldErrors[field] : undefined
  }

  function markTouched(field: FieldName) {
    setTouched((prev) => ({ ...prev, [field]: true }))
  }

  function finish(fromOverride?: string) {
    setSuccess(true)
    // A page that requires a session (e.g. booking) redirects here with location.state.from —
    // send the user back there instead of always landing on the role's default. Without one, a
    // business_owner lands on the espace pro, a client on "Mes rendez-vous", and an admin or
    // superadmin on the back-office (a forced password change, if any, already happened before
    // this point — see the 'change-password' branch above, a separate screen entirely).
    const from = fromOverride ?? (location.state as { from?: string } | null)?.from
    session.refresh().then((me) => {
      // Back to the page tried only if this account may open it (lib/spaceHome.ts).
      const destination = destinationAfterLogin(me, from)
      after(REDIRECT_DELAY_MS, () => navigate(destination))
    })
  }

  // Codes the UI doesn't special-case (below) fall back to this generic banner message. In
  // normal operation the client-side checks above already prevent most of these from ever
  // reaching the server — this is the defense-in-depth backstop, not the primary path.
  function describeApiError(err: unknown): string {
    if (err instanceof ApiRequestError) {
      switch (err.code) {
        case 'INVALID_CREDENTIALS':
          return t('auth.errors.serverBadCredentials')
        case 'EMAIL_TAKEN':
          // One account, one role: on the business signup, say how to get a business account.
          return t(isProSignup ? 'auth.errors.proEmailTaken' : 'auth.errors.serverEmailTaken')
        case 'PHONE_TAKEN':
          return t('auth.errors.serverPhoneTaken')
        case 'ACCOUNT_SUSPENDED':
          return t('auth.errors.accountSuspended')
        case 'ACCOUNT_BANNED':
          return t('auth.errors.accountBanned')
        case 'OTP_RATE_LIMITED':
          return t('auth.errors.otpRateLimited')
        // The code could not leave on WhatsApp: most often a number without WhatsApp (SMS is off).
        case 'OTP_DELIVERY_FAILED':
          return t('auth.errors.otpDeliveryFailed')
        // Retrying right after a failed send: said plainly instead of the generic error.
        case 'OTP_RESEND_TOO_SOON':
          return t('auth.errors.otpResendTooSoon')
        default:
          return t('auth.errors.generic')
      }
    }
    return t('auth.errors.generic')
  }

  async function handleSubmit() {
    arrivalChecked.current = true
    if (Object.keys(fieldErrors).length > 0 || termsMissing) {
      setTouched({ name: true, email: true, password: true, passwordConfirm: true, phone: true, terms: true })
      return
    }

    setServerError(undefined)
    setLoading(true)

    try {
      if (isSignup) {
        await authApi.signup({
          fullName: name.trim(),
          email: email.trim(),
          password,
          passwordConfirm,
          cguAccepted: termsAccepted,
          role: isProSignup ? 'business_owner' : 'client',
        })
        // A pro account skips the client-only phone/OTP requirement entirely (spec §6.3 applies
        // to "l'espace client" specifically) and goes straight to onboarding — there's no
        // business row yet, so it can't land on /pro the way a normal login eventually will.
        if (isProSignup) {
          setSuccess(true)
          await session.refresh()
          after(REDIRECT_DELAY_MS, () => navigate('/onboarding-entreprise'))
          return
        }
        setScreen('profile')
        setNoticeReason('signup')
        setTouched({})
      } else if (isLogin) {
        const result = await authApi.login({ email: email.trim(), password })
        if (result.nextStep === 'done') {
          finish()
        } else if (result.nextStep === 'change-password') {
          // Admin/superadmin forced first-login change (spec §6.5) — a different page entirely,
          // not one of this page's own screens.
          navigate('/admin/changement-mot-de-passe')
        } else {
          setScreen('profile')
          setNoticeReason('login')
          setTouched({})
        }
      } else if (isProfile) {
        await authApi.completeProfile({ countryCode: country, phone })
        const sent = await authApi.sendCode()
        setScreen('otp')
        setCode(EMPTY_CODE)
        setTouched({})
        startResendCountdown(sent.resendAfterSeconds)
      } else if (isOtp) {
        await authApi.verifyCode({ code: code.join('') })
        finish()
      }
    } catch (err) {
      if (err instanceof ApiRequestError && err.code === 'UNAUTHENTICATED') {
        // The session died mid-flow (revoked, cookie cleared, …) — nothing left to do but
        // start over from login rather than let the phone/OTP screens keep failing silently.
        setScreen('login')
        setNoticeReason(undefined)
        setTouched({})
        setServerError(t('auth.errors.sessionExpired'))
      } else if (isOtp && err instanceof ApiRequestError && (err.code === 'OTP_INVALID' || err.code === 'OTP_EXPIRED')) {
        setOtpError(true)
      } else {
        setServerError(describeApiError(err))
      }
    } finally {
      setLoading(false)
    }
  }

  // §6.2. A full-page navigation to the API, which sends the browser on to Google. When this
  // deployment has no Google client configured, the button says so plainly instead.
  function handleGoogleAuth() {
    arrivalChecked.current = true
    if (!googleAvailable) {
      setServerError(t('auth.errors.googleUnavailable'))
      return
    }
    const from = safeFrom((location.state as { from?: string } | null)?.from)
    navigateAway(authApi.googleStartUrl(isProSignup ? 'pro' : 'client', from))
  }

  function handleSwitchScreen() {
    setScreen(isLogin ? 'signup' : 'login')
    setTouched({})
    setServerError(undefined)
  }

  async function handleResend() {
    if (resendLeft > 0) return
    setOtpError(false)
    try {
      const sent = await authApi.sendCode()
      setCode(EMPTY_CODE)
      startResendCountdown(sent.resendAfterSeconds)
    } catch (err) {
      setServerError(describeApiError(err))
    }
  }

  function handleBackToPhone() {
    window.clearInterval(resendInterval.current)
    setResendLeft(0)
    setOtpError(false)
    setScreen('profile')
    setTouched({})
  }

  const passwordAutoComplete = isSignup ? 'new-password' : 'current-password'

  return (
    <div className="relative flex min-h-screen bg-surface-page">
      <AuthVisualPanel />

      <div className="flex flex-1 flex-col">
        <div className="flex items-center justify-between px-6 py-6 sm:px-10">
          <Link to="/" className="flex items-center">
            <Logo size={26} />
          </Link>
          <div className="flex items-center gap-2">
            <LanguageSwitch />
            <ThemeToggle />
          </div>
        </div>

        <div className="flex flex-1 flex-col justify-center px-6 pb-10 sm:px-10">
          <div className="mx-auto w-full max-w-105">
            {(isProfile || isOtp) && (
              <div className="mb-3.5 flex items-center gap-2 font-mono text-overline text-ink-muted uppercase">
                <span className="text-rose-500">{t(`auth.screens.${screen}.stepTag`)}</span>
                <span className="h-px flex-1 bg-border-subtle" />
              </div>
            )}

            <h1 className="font-display text-h1 font-semibold tracking-[-.035em] text-ink-strong">
              {t(`auth.screens.${screen}.title`)}
            </h1>
            <p className="mt-2.5 text-body text-ink-muted">{t(`auth.screens.${screen}.sub`)}</p>

            {isProfile && noticeReason && (
              <div className="mt-5 flex items-start gap-2.5 rounded-md border border-rose-500 bg-surface-brand-soft px-3.5 py-3 text-body-sm text-ink-strong">
                <Icon name="info" size={17} className="mt-0.5 shrink-0 text-rose-500" />
                <span>{t(`auth.notices.${noticeReason}`)}</span>
              </div>
            )}

            {serverError && (
              <div className="mt-5 flex items-start gap-2.5 rounded-md border border-status-danger-fg bg-status-danger-bg px-3.5 py-3 text-body-sm text-status-danger-fg">
                <Icon name="alert-circle" size={17} className="mt-0.5 shrink-0" />
                <span>{serverError}</span>
              </div>
            )}

            <div className="mt-5.5 flex flex-col gap-3.5">
              {isSignup && (
                <Field label={t('auth.fields.name.label')} htmlFor="name" error={showError('name')}>
                  <IconInput
                    id="name"
                    icon="user"
                    autoComplete="name"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    onBlur={() => markTouched('name')}
                    placeholder={t('auth.fields.name.placeholder')}
                    error={Boolean(showError('name'))}
                  />
                </Field>
              )}

              {(isLogin || isSignup) && (
                <Field label={t('auth.fields.email.label')} htmlFor="email" error={showError('email')}>
                  <IconInput
                    id="email"
                    type="email"
                    icon="mail"
                    autoComplete="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    onBlur={() => markTouched('email')}
                    placeholder="vous@exemple.cm"
                    error={Boolean(showError('email'))}
                  />
                </Field>
              )}

              {(isLogin || isSignup) && (
                <div className="flex flex-col gap-2">
                  <div className="flex items-baseline justify-between">
                    <label htmlFor="password" className="text-body-sm font-semibold text-ink-strong">
                      {t('auth.fields.password.label')}
                    </label>
                    {isLogin && (
                      <Link to="/mot-de-passe-oublie" className="text-body-sm font-semibold text-rose-500 hover:text-rose-600">
                        {t('auth.forgotPassword')}
                      </Link>
                    )}
                  </div>
                  <IconInput
                    id="password"
                    icon="lock"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete={passwordAutoComplete}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    onBlur={() => markTouched('password')}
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
                  {showError('password') && <span className="text-caption text-status-danger-fg">{showError('password')}</span>}
                  {isSignup && password && <PasswordStrengthMeter password={password} />}
                </div>
              )}

              {isSignup && (
                <Field label={t('auth.fields.passwordConfirm.label')} htmlFor="passwordConfirm" error={showError('passwordConfirm')}>
                  <IconInput
                    id="passwordConfirm"
                    icon="lock"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    value={passwordConfirm}
                    onChange={(e) => setPasswordConfirm(e.target.value)}
                    onBlur={() => markTouched('passwordConfirm')}
                    placeholder="••••••••"
                    error={Boolean(showError('passwordConfirm'))}
                  />
                </Field>
              )}

              {isProfile && (
                <Field
                  label={t('auth.fields.phone.label')}
                  htmlFor="phone"
                  error={showError('phone')}
                  hint={t('auth.fields.phone.hint')}
                >
                  <div
                    className={cn(
                      'flex items-stretch overflow-hidden rounded-md border bg-surface-card',
                      showError('phone') ? 'border-status-danger-fg' : 'border-border',
                    )}
                  >
                    <select
                      value={country}
                      onChange={(e) => setCountry(e.target.value)}
                      aria-label={t('auth.fields.phone.countryAria')}
                      className="border-0 border-r border-border bg-transparent px-3 font-mono text-body text-ink-strong outline-none"
                    >
                      {PHONE_COUNTRIES.map((c) => (
                        <option key={c.code} value={c.code}>
                          {c.label}
                        </option>
                      ))}
                    </select>
                    <input
                      id="phone"
                      inputMode="tel"
                      autoComplete="tel-national"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      onBlur={() => markTouched('phone')}
                      placeholder="6 XX XX XX XX"
                      className="h-13 min-w-0 flex-1 border-0 bg-transparent px-3.5 text-body text-ink-strong outline-none placeholder:text-ink-subtle"
                    />
                  </div>
                </Field>
              )}

              {isOtp && (
                <div className="flex flex-col gap-3">
                  <div className="flex items-center gap-2.5 rounded-md border border-border bg-surface-card px-3.5 py-2.5">
                    <span className="grid size-7.5 shrink-0 place-items-center rounded-pill bg-surface-brand-soft text-rose-500">
                      <Icon name="message-circle" size={16} />
                    </span>
                    <span className="min-w-0 flex-1 text-body-sm text-ink-muted">
                      {t('auth.otp.sentTo')}{' '}
                      <span className="font-mono text-body-sm font-medium text-ink-strong">
                        {country} {phone}
                      </span>
                    </span>
                    <button type="button" onClick={handleBackToPhone} className="shrink-0 text-body-sm font-semibold text-rose-500">
                      {t('auth.otp.change')}
                    </button>
                  </div>

                  <span className="text-body-sm font-semibold text-ink-strong">{t('auth.otp.label')}</span>
                  <OtpInput
                    value={code}
                    onChange={(next) => {
                      setCode(next)
                      setOtpError(false)
                    }}
                    error={otpError}
                    digitAriaLabel={(position) => `${t('auth.otp.digitAria')} ${position}`}
                  />

                  {otpError && (
                    <span className="flex items-center gap-1.5 text-caption text-status-danger-fg">
                      <Icon name="alert-circle" size={14} />
                      {t('auth.errors.otpInvalid')}
                    </span>
                  )}
                  <span className="flex items-center gap-2 text-caption text-ink-muted">
                    <Icon name="smartphone" size={14} className="text-rose-500" />
                    {t('auth.otp.channelHint')}
                  </span>
                </div>
              )}

              {isSignup && (
                <div className="mt-0.5 flex flex-col gap-1.5">
                  <label className="flex items-start gap-2.5">
                    <Checkbox
                      checked={termsAccepted}
                      onCheckedChange={(checked) => setTermsAccepted(checked === true)}
                      onBlur={() => markTouched('terms')}
                      className="mt-0.5"
                    />
                    <span className="text-body-sm text-ink-muted">
                      {t('auth.terms.prefix')}{' '}
                      <Link to="/cgu" className="font-semibold text-rose-500 hover:text-rose-600">
                        {t('auth.terms.cgu')}
                      </Link>{' '}
                      {t('auth.terms.and')}{' '}
                      <Link to="/confidentialite" className="font-semibold text-rose-500 hover:text-rose-600">
                        {t('auth.terms.privacy')}
                      </Link>
                      .
                    </span>
                  </label>
                  {touched.terms && termsMissing && (
                    <span className="text-caption text-status-danger-fg">{t('auth.errors.termsRequired')}</span>
                  )}
                </div>
              )}

              <Button type="button" onClick={handleSubmit} disabled={blocked || loading} size="lg" className="mt-1">
                {loading ? <Icon name="rotate-cw" size={16} className="animate-spin-slow" /> : t(`auth.screens.${screen}.submit`)}
              </Button>

              {isOtp && (
                <div className="-mt-1 flex justify-center">
                  <button
                    type="button"
                    onClick={handleResend}
                    disabled={resendLeft > 0}
                    className={cn('py-1.5 text-body-sm font-semibold', resendLeft > 0 ? 'text-ink-muted' : 'text-rose-500')}
                  >
                    {resendLeft > 0 ? t('auth.otp.resendIn', { seconds: resendLeft }) : t('auth.otp.resend')}
                  </button>
                </div>
              )}

              {(isLogin || isSignup) && (
                <div className="flex flex-col gap-3.5">
                  <div className="flex items-center gap-3.5 text-caption text-ink-muted">
                    <span className="h-px flex-1 bg-border-subtle" />
                    {t('auth.or')}
                    <span className="h-px flex-1 bg-border-subtle" />
                  </div>
                  <Button type="button" variant="outline" size="lg" onClick={handleGoogleAuth}>
                    <GoogleGlyph />
                    {t('auth.google')}
                  </Button>
                  {googleAvailable && (
                    // A new account created through Google accepts the terms here, as the checkbox
                    // does for the e-mail signup (§6.1): the API records it.
                    <p className="text-center text-caption text-ink-muted">
                      {t('auth.googleTerms.prefix')}{' '}
                      <Link to="/cgu" className="font-semibold text-rose-500 hover:text-rose-600">
                        {t('auth.terms.cgu')}
                      </Link>{' '}
                      {t('auth.terms.and')}{' '}
                      <Link to="/confidentialite" className="font-semibold text-rose-500 hover:text-rose-600">
                        {t('auth.terms.privacy')}
                      </Link>
                      .
                    </p>
                  )}
                </div>
              )}

              {(isLogin || isSignup) && (
                <div className="flex justify-center gap-1.5 text-body text-ink-muted">
                  {t(`auth.screens.${screen}.switchText`)}
                  <button type="button" onClick={handleSwitchScreen} className="font-semibold text-rose-500 hover:text-rose-600">
                    {t(`auth.screens.${screen}.switchLink`)}
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {success && (
        <div className="absolute inset-0 z-40 flex items-center justify-center bg-surface-page/85 p-6 backdrop-blur-md">
          <div className="max-w-90 rounded-2xl border border-border-subtle bg-surface-card p-8.5 text-center shadow-xl">
            <div className="mx-auto grid size-14.5 place-items-center rounded-pill bg-gradient-brand text-white shadow-brand">
              <Icon name="check" size={22} />
            </div>
            <div className="mt-4.5 font-display text-h2 font-semibold tracking-[-.03em] text-ink-strong">
              {t('auth.success.title')}
            </div>
            <p className="mt-2 text-body-sm text-ink-muted">{t('auth.success.body')}</p>
            <div className="mt-4 flex items-center justify-center gap-2 font-mono text-caption text-ink-muted uppercase tracking-[.1em]">
              <Icon name="rotate-cw" size={13} className="animate-spin-slow" />
              {t('auth.success.redirecting')}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

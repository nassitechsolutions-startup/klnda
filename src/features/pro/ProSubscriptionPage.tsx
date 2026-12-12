import { useEffect, useState } from 'react'
import { spaceGate } from '@/components/SpaceGate'
import { SectionError, SectionLoading } from '@/components/PageLoading'
import { useTranslation } from 'react-i18next'
import { useLocation } from 'react-router-dom'
import { Icon, type IconName } from '@/components/Icon'
import { Button } from '@/components/ui/button'
import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { useSession } from '@/hooks/useSession'
import { formatFcfa } from '@/lib/currency'
import { ApiRequestError } from '@/lib/api'
import { cn } from '@/lib/utils'
import { CancelSubscriptionModal } from './components/CancelSubscriptionModal'
import { formatDate } from '@/lib/formatting'
import * as proApi from './lib/proApi'
import type { ProPayment, ProSubscription, SubscriptionPlan } from './lib/proApi'
import { subscriptionStatusClassName } from './lib/subscriptionStatus'
import { ProLayout } from './ProLayout'

function daysBetween(fromKey: string, toKey: string): number {
  return Math.round((new Date(`${toKey}T00:00:00Z`).getTime() - new Date(`${fromKey}T00:00:00Z`).getTime()) / 86_400_000)
}

/** Every five seconds, for about four minutes: long enough for a payer to find their phone. */
const PAYMENT_POLL_INTERVAL_MS = 5_000
const PAYMENT_POLL_ATTEMPTS = 48

/** +237677123456 -> "677 12 34 56": the way a Cameroonian number is read and typed. */
function localNumber(e164: string | null | undefined): string {
  const digits = (e164 ?? '').replace(/\D/g, '').replace(/^237(?=\d{9}$)/, '')
  return digits.length === 9 ? `${digits.slice(0, 3)} ${digits.slice(3, 5)} ${digits.slice(5, 7)} ${digits.slice(7)}` : ''
}

export function ProSubscriptionPage() {
  const { t, i18n } = useTranslation()
  const location = useLocation()
  const session = useSession()

  const [subscription, setSubscription] = useState<ProSubscription | null>(null)
  const [payments, setPayments] = useState<ProPayment[] | null>(null)
  const [selectedPlan, setSelectedPlan] = useState<Exclude<SubscriptionPlan, 'trial'>>('monthly')
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState(false)
  const [activating, setActivating] = useState(false)
  const [pendingPayment, setPendingPayment] = useState<proApi.PendingPayment | null>(null)
  const [paymentError, setPaymentError] = useState<string | null>(null)
  /** The Mobile Money number to debit: the account's by default, any MTN or Orange number the payer types. */
  const [msisdn, setMsisdn] = useState('')
  const [reactivating, setReactivating] = useState(false)
  const [cancelModalOpen, setCancelModalOpen] = useState(false)
  const [cancelSubmitting, setCancelSubmitting] = useState(false)
  const [toast, setToast] = useState<{ icon: IconName; title: string; body: string } | null>(null)
  /** The file is not validated yet: no subscription exists, the trial starts at validation (§10.2). */
  const [awaiting, setAwaiting] = useState<proApi.AwaitingValidation | null>(null)

  function load() {
    setLoading(true)
    setLoadError(false)
    Promise.all([proApi.getSubscription(), proApi.getPayments()])
      .then(([sub, pay]) => {
        setPayments(pay.payments)
        if (proApi.isAwaitingValidation(sub)) {
          setAwaiting(sub)
          return
        }
        setAwaiting(null)
        setSubscription(sub)
        setMsisdn((current) => current || localNumber(sub.defaultMsisdn))
        if (sub.plan === 'monthly' || sub.plan === 'yearly') setSelectedPlan(sub.plan)
        // A payment still waiting for approval (page reloaded, tab reopened): show it again, with
        // the Orange Money page when there is one, and keep watching it. Without this the button
        // came back while the server refused a second attempt.
        const pending = pay.payments.find((p) => p.status === 'PENDING')
        if (pending && pending.msisdn) {
          setPendingPayment({ id: pending.id, amountXaf: pending.amountXaf, msisdn: pending.msisdn, status: 'PENDING', checkoutUrl: pending.checkoutUrl ?? null })
          void waitForPayment(pending.id)
        }
      })
      .catch(() => setLoadError(true))
      .finally(() => setLoading(false))
  }

  useEffect(() => {
    if (session.user?.role === 'business_owner') load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session.user?.role])

  function showToast(icon: IconName, title: string, body: string) {
    setToast({ icon, title, body })
    window.setTimeout(() => setToast(null), 4200)
  }

  function showErrorToast(err: unknown) {
    showToast('alert-circle', t('pro.errors.generic'), err instanceof ApiRequestError && err.code === 'READ_ONLY' ? t('pro.readOnlyNotice') : t('pro.errors.generic'))
  }

  /**
   * §10.5: starting a collection is not paying for it.
   *
   * The server pushes a Mobile Money request to the subscriber's handset and answers 202. The
   * subscription becomes ACTIF only when SasPay's signed webhook settles the payment, so this waits
   * for that rather than showing success the moment the request was accepted — which is what the
   * screen did while the backend synthesised an instant payment.
   */
  async function handleActivate() {
    setActivating(true)
    setPaymentError(null)
    try {
      const started = await proApi.activateSubscription(selectedPlan, msisdn.trim() || undefined)
      setSubscription(started.subscription)
      setPendingPayment(started.pendingPayment)
      proApi.getPayments().then((p) => setPayments(p.payments))
      void waitForPayment(started.pendingPayment.id)
    } catch (err) {
      setPaymentError(describePaymentError(err))
    } finally {
      setActivating(false)
    }
  }

  /**
   * Polls until the payment settles.
   *
   * Every five seconds: often enough to feel immediate without hammering the API. The ceiling is
   * generous enough to cover a subscriber who takes a while to approve on their phone (MTN) or on
   * SasPay's payment page (Orange Money). Giving up only stops the polling — the payment itself is still settled by the
   * webhook or by the reconciliation job, so the next page load shows the truth either way.
   */
  async function waitForPayment(paymentId: string) {
    for (let attempt = 0; attempt < PAYMENT_POLL_ATTEMPTS; attempt++) {
      await new Promise((resolve) => window.setTimeout(resolve, PAYMENT_POLL_INTERVAL_MS))

      let payments: proApi.ProPayment[]
      let subscriptionNow: proApi.ProSubscriptionView
      try {
        ;[subscriptionNow, payments] = await Promise.all([
          proApi.getSubscription(),
          proApi.getPayments().then((p) => p.payments),
        ])
      } catch {
        // A failed poll is not a failed payment. Try again on the next tick.
        continue
      }

      // The file left VALIDE during the payment (rejected, suspended): stop and show the screen as it is.
      if (proApi.isAwaitingValidation(subscriptionNow)) {
        load()
        return
      }
      setSubscription(subscriptionNow)
      setPayments(payments)

      const payment = payments.find((candidate) => candidate.id === paymentId)
      if (!payment || payment.status === 'PENDING') continue

      setPendingPayment(null)
      if (payment.status === 'PAYE') {
        showToast('smartphone', t('pro.subscription.toasts.activated.title'), t('pro.subscription.toasts.activated.body'))
      } else {
        setPaymentError(t('pro.subscription.payment.failed'))
      }
      return
    }

    // Still pending after the ceiling. The request may yet be approved, so this says "we stopped
    // watching", not "it failed".
    setPendingPayment(null)
    setPaymentError(t('pro.subscription.payment.stillPending'))
  }

  /**
   * The payment-specific answers the server can give, each of which the professional can act on.
   *
   * Anything else falls through to the generic message rather than surfacing a code.
   */
  function describePaymentError(err: unknown): string {
    if (err instanceof ApiRequestError) {
      switch (err.code) {
        case 'PAYMENTS_NOT_CONFIGURED':
          return t('pro.subscription.payment.notConfigured')
        case 'PAYMENT_INIT_FAILED':
          return t('pro.subscription.payment.initFailed')
        case 'PAYMENT_ALREADY_PENDING':
          return t('pro.subscription.payment.alreadyPending')
        case 'PHONE_INVALID':
          return t('pro.subscription.payment.phoneInvalid')
        case 'READ_ONLY':
          return t('pro.readOnlyNotice')
        default:
          return t('pro.errors.generic')
      }
    }
    return t('pro.errors.generic')
  }

  async function handleReactivate() {
    setReactivating(true)
    try {
      const updated = await proApi.reactivateSubscription()
      setSubscription(updated)
      showToast('rotate-ccw', t('pro.subscription.toasts.reactivated.title'), t('pro.subscription.toasts.reactivated.body'))
    } catch (err) {
      showErrorToast(err)
    } finally {
      setReactivating(false)
    }
  }

  async function handleCancelConfirm() {
    setCancelSubmitting(true)
    try {
      const updated = await proApi.cancelSubscription()
      setSubscription(updated)
      setCancelModalOpen(false)
      const dateLabel = updated.accessEndsAt ? formatDate(updated.accessEndsAt, i18n.language) : ''
      showToast('calendar-check', t('pro.subscription.toasts.cancelled.title'), t('pro.subscription.toasts.cancelled.body', { date: dateLabel }))
    } catch (err) {
      showErrorToast(err)
    } finally {
      setCancelSubmitting(false)
    }
  }

  async function handleDownloadReceipt(payment: ProPayment) {
    if (!payment.hasReceipt) {
      showToast('alert-circle', t('pro.subscription.toasts.receiptUnavailable.title'), t('pro.subscription.toasts.receiptUnavailable.body'))
      return
    }
    try {
      const blob = await proApi.downloadReceipt(payment.id)
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = `recu-${payment.periodLabel.replace(/\s+/g, '-')}.txt`
      link.click()
      URL.revokeObjectURL(url)
      showToast('receipt', t('pro.subscription.toasts.receiptDownloaded.title'), t('pro.subscription.toasts.receiptDownloaded.body'))
    } catch {
      showErrorToast(new Error('download failed'))
    }
  }

  const gate = spaceGate('pro', session, location.pathname)
  if (gate !== null || !session.user) return gate

  if (!loading && awaiting) {
    const wording = awaiting.kycStatus === 'REJETE' ? 'rejected' : awaiting.kycStatus === 'ATTENTE' ? 'pending' : 'suspended'
    return (
      <ProLayout>
        <h1 className="font-display text-h2 font-semibold tracking-[-.02em] text-ink-strong">{t('pro.subscription.title')}</h1>
        <section className="mt-6 max-w-150 rounded-2xl border border-border-subtle bg-surface-card p-6 shadow-sm">
          <span className="inline-flex items-center gap-2 rounded-pill bg-surface-brand-soft px-3 py-1 text-caption font-semibold text-rose-500">
            <Icon name="clock" size={14} aria-hidden="true" />
            {t(`pro.subscription.awaiting.${wording}.badge`)}
          </span>
          <h2 className="mt-4 font-display text-h3 font-semibold text-ink-strong">
            {t(`pro.subscription.awaiting.${wording}.title`, { count: awaiting.trialLengthDays })}
          </h2>
          <p className="mt-2 text-body text-ink-muted">{t(`pro.subscription.awaiting.${wording}.body`)}</p>
          <p className="mt-4 text-body-sm text-ink-muted">
            {t('pro.subscription.awaiting.prices', { monthly: formatFcfa(awaiting.prices.monthlyXaf), yearly: formatFcfa(awaiting.prices.yearlyXaf) })}
          </p>
        </section>
      </ProLayout>
    )
  }

  if (loading || !subscription) {
    return (
      <ProLayout>
        <h1 className="font-display text-h2 font-semibold tracking-[-.02em] text-ink-strong">{t('pro.subscription.title')}</h1>
        {loadError ? (
          <SectionError message={t('pro.errors.generic')} onRetry={() => window.location.reload()} />
        ) : (
          <SectionLoading />
        )}
      </ProLayout>
    )
  }

  const sub = subscription
  const planName = (plan: SubscriptionPlan | null) =>
    plan === 'yearly' ? t('pro.subscription.plans.yearly.name') : plan === 'monthly' ? t('pro.subscription.plans.monthly.name') : '—'

  const headline =
    sub.status === 'ESSAI'
      ? t('pro.subscription.headline.trial')
      : sub.status === 'ACTIF'
        ? t(`pro.subscription.headline.${sub.plan === 'yearly' ? 'yearly' : 'monthly'}`)
        : sub.status === 'RESILIE'
          ? t('pro.subscription.headline.RESILIE', { date: sub.accessEndsAt ? formatDate(sub.accessEndsAt, i18n.language) : '' })
          : t(`pro.subscription.headline.${sub.status}`)

  const body =
    sub.status === 'ESSAI' ? t('pro.subscription.body.trial') : sub.status === 'ACTIF' || sub.status === 'RESILIE' ? t('pro.subscription.body.paid') : t(`pro.subscription.body.${sub.status}`)

  const rows: { label: string; value: string }[] =
    sub.status === 'IMPAYE'
      ? [
          { label: t('pro.subscription.rows.plan'), value: planName(sub.plan) },
          { label: t('pro.subscription.rows.next'), value: sub.nextDueOn ? formatDate(sub.nextDueOn, i18n.language) : '—' },
          ...(sub.pastDueSince
            ? [{ label: t('pro.subscription.rows.late'), value: t('pro.subscription.lateDays', { count: daysBetween(sub.pastDueSince, new Date().toISOString().slice(0, 10)) }) }]
            : []),
          { label: t('pro.subscription.rows.amount'), value: formatFcfa(sub.amountXaf) },
          { label: t('pro.subscription.rows.method'), value: t('pro.subscription.payMobileMoney') },
        ]
      : sub.status === 'COUPE'
        ? [
            { label: t('pro.subscription.rows.plan'), value: planName(sub.plan) },
            { label: t('pro.subscription.rows.cutOff'), value: sub.cutOffAt ? formatDate(sub.cutOffAt, i18n.language) : '—' },
            { label: t('pro.subscription.rows.amount'), value: formatFcfa(sub.amountXaf) },
            { label: t('pro.subscription.rows.method'), value: t('pro.subscription.payMobileMoney') },
          ]
        : sub.status === 'ESSAI'
          ? [
              { label: t('pro.subscription.rows.plan'), value: t('pro.subscription.statusLabels.ESSAI') },
              { label: t('pro.subscription.rows.trialEnd'), value: sub.trialEndsAt ? formatDate(sub.trialEndsAt, i18n.language) : '—' },
              { label: t('pro.subscription.rows.amount'), value: formatFcfa(0) },
              { label: t('pro.subscription.rows.method'), value: t('pro.subscription.payMobileMoney') },
            ]
          : sub.status === 'EXPIRE'
            ? [
                { label: t('pro.subscription.rows.plan'), value: '—' },
                { label: t('pro.subscription.rows.trialEnd'), value: sub.trialEndsAt ? formatDate(sub.trialEndsAt, i18n.language) : '—' },
                { label: t('pro.subscription.rows.amount'), value: '—' },
                { label: t('pro.subscription.rows.method'), value: t('pro.subscription.payMobileMoney') },
              ]
            : sub.status === 'RESILIE'
              ? [
                  { label: t('pro.subscription.rows.plan'), value: planName(sub.previousPlan) },
                  { label: t('pro.subscription.rows.cancelled'), value: sub.cancelRequestedAt ? formatDate(sub.cancelRequestedAt, i18n.language) : '—' },
                  { label: t('pro.subscription.rows.accessEnd'), value: sub.accessEndsAt ? formatDate(sub.accessEndsAt, i18n.language) : '—' },
                  { label: t('pro.subscription.rows.renewal'), value: t('pro.subscription.rows.renewalOff') },
                ]
              : [
                  { label: t('pro.subscription.rows.plan'), value: planName(sub.plan) },
                  { label: t('pro.subscription.rows.start'), value: sub.currentPeriodStart ? formatDate(sub.currentPeriodStart, i18n.language) : '—' },
                  { label: t('pro.subscription.rows.next'), value: sub.nextDueOn ? formatDate(sub.nextDueOn, i18n.language) : '—' },
                  { label: t('pro.subscription.rows.amount'), value: formatFcfa(sub.amountXaf) },
                  { label: t('pro.subscription.rows.method'), value: t('pro.subscription.payMobileMoney') },
                ]

  const plans: { key: Exclude<SubscriptionPlan, 'trial'>; name: string; price: string; per: string; note: string; badge?: string }[] = [
    { key: 'monthly', name: t('pro.subscription.plans.monthly.name'), price: formatFcfa(sub.prices.monthlyXaf), per: t('pro.subscription.plans.monthly.per'), note: t('pro.subscription.plans.monthly.note') },
    {
      key: 'yearly',
      name: t('pro.subscription.plans.yearly.name'),
      price: formatFcfa(sub.prices.yearlyXaf),
      per: t('pro.subscription.plans.yearly.per'),
      note: t('pro.subscription.plans.yearly.note'),
      badge: sub.prices.yearlyDiscountPct > 0 ? `−${sub.prices.yearlyDiscountPct}%` : undefined,
    },
  ]

  return (
    <ProLayout>
      <h1 className="font-display text-h2 font-semibold tracking-[-.02em] text-ink-strong">{t('pro.subscription.title')}</h1>

      {/* PAYMENTS_MODE=test: SasPay's sandbox, no real money. Said where payment happens, so nobody
          takes a test subscription for a paid one. */}
      {sub.paymentsMode === 'test' && (
        <div role="note" className="mt-4 flex items-start gap-3 rounded-xl border border-status-warning-fg/30 bg-status-warning-bg p-4 text-body-sm text-status-warning-fg">
          <Icon name="info" size={18} aria-hidden="true" className="mt-0.5 shrink-0" />
          <span>
            <b>{t('pro.subscription.testMode.title')}</b> {t('pro.subscription.testMode.body')}
          </span>
        </div>
      )}

      <div className="mt-5 flex flex-col gap-4">
        <div className="rounded-2xl border border-border-subtle bg-surface-card p-6 shadow-sm">
          <div className="flex flex-col gap-6 lg:flex-row lg:items-start">
            <div className="min-w-0 flex-1">
              <span className={cn('inline-flex items-center rounded-pill px-3 py-1 text-caption font-semibold', subscriptionStatusClassName(sub.status))}>
                {t(`pro.subscription.statusLabels.${sub.status}`)}
              </span>
              <div className="mt-3.5 font-display text-h2 font-semibold tracking-[-.03em] text-ink-strong">{headline}</div>
              <p className="mt-2 max-w-[52ch] text-body text-ink-muted">{body}</p>

              {sub.status === 'ESSAI' && sub.trialDaysLeft !== null && (
                <div className="mt-4.5 flex max-w-[420px] flex-col gap-1.5">
                  <div className="h-2 overflow-hidden rounded-pill border border-border-subtle bg-surface-sunken">
                    <div
                      className="h-full bg-gradient-brand"
                      style={{ width: `${Math.round((1 - sub.trialDaysLeft / Math.max(sub.trialLengthDays, 1)) * 100)}%` }}
                    />
                  </div>
                  <div className="flex justify-between font-mono text-caption text-ink-muted">
                    <span>{t('pro.subscription.meterFrom', { done: sub.trialLengthDays - sub.trialDaysLeft, total: sub.trialLengthDays })}</span>
                    <span>{t('pro.subscription.meterTo', { left: sub.trialDaysLeft })}</span>
                  </div>
                </div>
              )}

              {/* §10.5: the request has been pushed to a handset and is waiting to be approved.
                  Saying so — and naming the number — is the difference between a screen that looks
                  stuck and one that tells the professional what to do next. */}
              {pendingPayment && (
                <div
                  role="status"
                  className="mt-5 flex items-start gap-3 rounded-lg border border-rose-300 bg-surface-brand-soft px-4 py-3.5"
                >
                  <Icon name="smartphone" size={18} className="mt-0.5 shrink-0 text-rose-500" />
                  {pendingPayment.checkoutUrl?.startsWith('https://') ? (
                    <div>
                      <div className="font-semibold text-ink-strong">{t('pro.subscription.payment.checkoutTitle')}</div>
                      <div className="mt-0.5 text-body-sm text-ink-muted">{t('pro.subscription.payment.checkoutBody')}</div>
                      {/* A link the user clicks, not an automatic redirect: this page keeps watching
                          the payment while the approval happens in the other tab. */}
                      <a
                        href={pendingPayment.checkoutUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="mt-3 inline-flex items-center gap-2 rounded-md bg-rose-500 px-4 py-2 text-body-sm font-semibold text-white hover:bg-rose-600"
                      >
                        <Icon name="external-link" size={16} />
                        {t('pro.subscription.payment.checkoutOpen')}
                      </a>
                    </div>
                  ) : (
                    <div>
                      <div className="font-semibold text-ink-strong">{t('pro.subscription.payment.pendingTitle')}</div>
                      <div className="mt-0.5 text-body-sm text-ink-muted">
                        {t('pro.subscription.payment.pendingBody', { msisdn: pendingPayment.msisdn })}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {paymentError && (
                <div role="alert" className="mt-5 rounded-lg border border-rose-300 bg-surface-brand-soft px-4 py-3.5 text-body-sm text-rose-600">
                  {paymentError}
                </div>
              )}

              {sub.status !== 'RESILIE' && !pendingPayment && (
                <Field
                  htmlFor="payment-msisdn"
                  label={t('pro.subscription.payment.numberLabel')}
                  hint={t('pro.subscription.payment.numberHint')}
                  className="mt-5 max-w-sm"
                >
                  <Input
                    id="payment-msisdn"
                    type="tel"
                    inputMode="tel"
                    autoComplete="tel"
                    placeholder="6XX XX XX XX"
                    value={msisdn}
                    onChange={(e) => setMsisdn(e.target.value)}
                    maxLength={20}
                  />
                </Field>
              )}

              <div className="mt-5 flex flex-wrap gap-2.5">
                {sub.status === 'RESILIE' && (
                  <Button onClick={handleReactivate} disabled={reactivating} className="bg-status-success-fg shadow-none">
                    <Icon name="rotate-ccw" size={16} />
                    {t('pro.subscription.reactivate')}
                  </Button>
                )}
                {sub.status !== 'RESILIE' && (
                  <Button onClick={handleActivate} disabled={activating || pendingPayment !== null}>
                    {activating || pendingPayment ? (
                      <Icon name="rotate-cw" size={16} className="animate-spin-slow" />
                    ) : (
                      <Icon name="smartphone" size={16} />
                    )}
                    {pendingPayment ? t('pro.subscription.payment.waiting') : t('pro.subscription.payMobileMoney')}
                  </Button>
                )}
                {sub.status === 'ACTIF' && (
                  <Button variant="outline" onClick={() => setCancelModalOpen(true)}>
                    {t('pro.subscription.cancelCta')}
                  </Button>
                )}
              </div>
            </div>

            <div className="w-full flex-none rounded-xl border border-border-subtle bg-surface-sunken p-4.5 lg:w-72">
              <div className="font-mono text-[10px] font-medium tracking-widest text-ink-muted uppercase">{t('pro.subscription.details')}</div>
              <div className="mt-3.5 flex flex-col gap-3">
                {rows.map((r) => (
                  <div key={r.label} className="flex items-baseline justify-between gap-3.5">
                    <span className="text-caption text-ink-muted">{r.label}</span>
                    <span className="text-right text-body-sm font-semibold text-ink-strong">{r.value}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {plans.map((p) => (
            <button
              key={p.key}
              type="button"
              onClick={() => setSelectedPlan(p.key)}
              className={cn(
                'relative rounded-2xl border p-5 text-left shadow-sm transition-colors',
                selectedPlan === p.key ? 'border-rose-500 bg-surface-brand-soft' : 'border-border-subtle bg-surface-card hover:border-border-brand',
              )}
            >
              {p.badge && (
                <span className="absolute -top-2.5 right-4.5 rounded-pill bg-gradient-brand px-3 py-1 font-mono text-caption font-semibold text-white">
                  {p.badge}
                </span>
              )}
              <div className="flex items-center justify-between gap-3">
                <span className="font-display text-body font-semibold text-ink-strong">{p.name}</span>
                <span
                  className={cn(
                    'grid size-5 place-items-center rounded-pill border',
                    selectedPlan === p.key ? 'border-rose-500 bg-rose-500 text-white' : 'border-border-subtle text-transparent',
                  )}
                >
                  <Icon name="check" size={12} />
                </span>
              </div>
              <div className="mt-3 flex items-baseline gap-1.5">
                <span className="font-display text-h2 font-semibold tracking-[-.03em] text-ink-strong">{p.price}</span>
                <span className="text-caption text-ink-muted">{p.per}</span>
              </div>
              <div className={cn('mt-1 font-mono text-caption', p.badge ? 'text-rose-500' : 'text-ink-muted')}>{p.note}</div>
            </button>
          ))}
        </div>

        <div className="overflow-hidden rounded-xl border border-border-subtle bg-surface-card shadow-sm">
          <div className="border-b border-border-subtle px-4.5 py-3.5 font-mono text-caption font-medium tracking-widest text-rose-500 uppercase">
            {t('pro.subscription.history')}
          </div>
          {payments && payments.length > 0 ? (
            payments.map((p) => (
              <div key={p.id} className="flex flex-wrap items-center gap-3.5 border-b border-border-subtle px-4.5 py-3.5">
                <span className="grid size-9 shrink-0 place-items-center rounded-md bg-surface-sunken text-ink-muted">
                  <Icon name="smartphone" size={16} />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="text-body-sm font-semibold text-ink-strong">{p.periodLabel}</div>
                  <div className="font-mono text-caption text-ink-muted">
                    {formatDate(p.attemptedAt, i18n.language)} · {t('pro.subscription.payMobileMoney')}
                  </div>
                </div>
                <span className="shrink-0 text-body-sm font-semibold text-ink-strong">{formatFcfa(p.amountXaf)}</span>
                <span
                  className={cn(
                    'shrink-0 rounded-pill px-2.5 py-1 text-caption font-semibold',
                    p.status === 'PAYE' ? 'bg-status-success-bg text-status-success-fg' : 'bg-status-danger-bg text-status-danger-fg',
                  )}
                >
                  {t(`pro.subscription.paymentStatus.${p.status}`)}
                </span>
                <button
                  type="button"
                  onClick={() => handleDownloadReceipt(p)}
                  aria-label={t('pro.subscription.receipt')}
                  className="grid size-8.5 shrink-0 place-items-center rounded-md border border-border-subtle text-ink-muted transition-colors hover:border-rose-500 hover:text-rose-500"
                >
                  <Icon name="download" size={15} />
                </button>
              </div>
            ))
          ) : (
            <div className="flex flex-col items-center gap-2.5 px-6 py-10 text-center">
              <span className="grid size-11 place-items-center rounded-xl bg-surface-sunken text-ink-muted">
                <Icon name="receipt" size={20} />
              </span>
              <div className="text-body font-semibold text-ink-strong">{t('pro.subscription.historyEmpty.title')}</div>
              <p className="max-w-[40ch] text-body-sm text-ink-muted">{t('pro.subscription.historyEmpty.body')}</p>
            </div>
          )}
        </div>
      </div>

      <CancelSubscriptionModal
        open={cancelModalOpen}
        accessEndsAtLabel={sub.currentPeriodEnd ? formatDate(sub.currentPeriodEnd, i18n.language) : ''}
        submitting={cancelSubmitting}
        onOpenChange={setCancelModalOpen}
        onConfirm={handleCancelConfirm}
      />

      {toast && (
        <div className="fixed inset-x-0 bottom-6 z-50 flex justify-center px-5">
          <div className="flex items-start gap-3 rounded-2xl border border-border-subtle bg-surface-card px-4.5 py-3.5 shadow-xl">
            <span
              className={cn(
                'grid size-8 shrink-0 place-items-center rounded-pill',
                toast.icon === 'alert-circle' ? 'bg-status-danger-bg text-status-danger-fg' : 'bg-surface-brand-soft text-rose-500',
              )}
            >
              <Icon name={toast.icon} size={16} />
            </span>
            <div>
              <div className="text-body-sm font-semibold text-ink-strong">{toast.title}</div>
              <div className="text-caption text-ink-muted">{toast.body}</div>
            </div>
          </div>
        </div>
      )}
    </ProLayout>
  )
}

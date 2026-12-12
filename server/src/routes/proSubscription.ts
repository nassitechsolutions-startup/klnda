import type { FastifyInstance, FastifyPluginOptions, FastifyReply, FastifyRequest } from 'fastify'
import type { PaymentsMode } from '../lib/paymentsMode.js'
import type { Queryable } from '../db.js'
import { hasPaidEntitlement } from '../lib/entitlement.js'
import { Errors } from '../lib/errors.js'
import { requirePro } from '../lib/proAuth.js'
import { ensureTrialSubscription, loadPlatformPrices, trialDaysFromUnit, type PlatformPrices } from '../lib/subscriptions.js'
import { pgDateToKey } from '../lib/timezone.js'
import { activateSubscriptionBodySchema } from '../lib/validation.js'
import { periodFor, periodLabel } from '../lib/payments.js'
import { buildReceiptPdf, receiptFilename } from '../lib/receiptPdf.js'
import { applyPaymentFailure, loadSettleablePayment } from '../lib/paymentsStore.js'
import { FAILURE_CODES } from '../lib/payments.js'
import { PaymentGatewayError, type PaymentGateway } from '../lib/providers/paymentGateway.js'

interface ProSubscriptionRoutesOptions extends FastifyPluginOptions {
  db: Queryable
  /** PAYMENTS_MODE: recorded on every payment, and told to the page (lib/paymentsMode.ts). */
  paymentsMode?: PaymentsMode
  /** Absent when SasPay is not configured: /subscription/activate then answers 503. */
  paymentGateway?: PaymentGateway
}

type SubscriptionPlan = 'trial' | 'monthly' | 'yearly'
type SubscriptionStatus = 'ESSAI' | 'ACTIF' | 'IMPAYE' | 'COUPE' | 'RESILIE' | 'EXPIRE'

interface SubscriptionRow {
  id: string
  business_id: string
  plan: SubscriptionPlan
  status: SubscriptionStatus
  amount_xaf: number
  trial_started_at: Date | null
  trial_ends_at: Date | null
  current_period_start: Date | null
  current_period_end: Date | null
  next_due_on: Date | null
  auto_renew: boolean
  past_due_since: Date | null
  cut_off_at: Date | null
  cancel_requested_at: Date | null
  access_ends_at: Date | null
  previous_plan: SubscriptionPlan | null
}

interface PaymentRow {
  id: string
  provider_ref: string | null
  msisdn: string | null
  amount_xaf: number
  period_label: string
  status: 'PENDING' | 'PAYE' | 'ECHEC'
  attempted_at: Date
  paid_at: Date | null
  failure_code: string | null
  failure_message: string | null
  checkout_url: string | null
}

// spec §10.2: "l'essai démarre à la validation du dossier KYC" — the KYC-validation endpoint
// (adminBusinesses.ts) is the authoritative caller of ensureTrialSubscription. This is a fallback
// for a validated business that reaches this screen without one (a row that predates that
// endpoint, or any other edge case); ensureTrialSubscription is idempotent.
//
// Only for a validated business. It used to run for any business, so one whose file was still
// under review started its trial by opening this screen, and the validation, finding a row
// already there, changed nothing: the days of the review came off the trial. Before validation
// there is no subscription (null), nothing runs and nothing can be paid.
async function loadOrInitSubscription(db: Queryable, business: { id: string; kyc_status: string }): Promise<SubscriptionRow | null> {
  const businessId = business.id
  const existing = await db.query<SubscriptionRow>('SELECT * FROM subscriptions WHERE business_id = $1 ORDER BY created_at DESC LIMIT 1', [
    businessId,
  ])
  if (existing.rows[0]) return existing.rows[0]
  if (business.kyc_status !== 'VALIDE') return null

  await ensureTrialSubscription(db, businessId)
  const inserted = await db.query<SubscriptionRow>('SELECT * FROM subscriptions WHERE business_id = $1 ORDER BY created_at DESC LIMIT 1', [
    businessId,
  ])
  const row = inserted.rows[0]
  if (!row) throw new Error('subscription insert returned no row')
  return row
}

/**
 * Accepts the shapes a Cameroonian number is actually typed in and returns E.164.
 *
 * The same leniency as the onboarding phone field: nine digits, the same with a leading zero, or
 * already carrying the country code. Returns null for anything that is not a Cameroonian mobile
 * number, so the caller refuses it with a field error rather than sending it to the provider.
 */
function normalizeMsisdn(raw: string | undefined): string | null {
  if (!raw?.trim()) return null
  let digits = raw.replace(/\D/g, '')
  if (digits.startsWith('237') && digits.length === 12) digits = digits.slice(3)
  if (digits.length === 10 && digits.startsWith('0')) digits = digits.slice(1)
  return digits.length === 9 && digits.startsWith('6') ? `+237${digits}` : null
}

function serializeSubscription(row: SubscriptionRow, prices: PlatformPrices) {
  const trialDaysLeft =
    row.status === 'ESSAI' && row.trial_ends_at ? Math.max(0, Math.ceil((row.trial_ends_at.getTime() - Date.now()) / 86_400_000)) : null
  return {
    status: row.status,
    plan: row.plan,
    amountXaf: row.amount_xaf,
    trialStartedAt: row.trial_started_at?.toISOString() ?? null,
    trialEndsAt: row.trial_ends_at?.toISOString() ?? null,
    trialDaysLeft,
    trialLengthDays: trialDaysFromUnit(prices.trialLength, prices.trialUnit),
    currentPeriodStart: row.current_period_start?.toISOString() ?? null,
    currentPeriodEnd: row.current_period_end?.toISOString() ?? null,
    nextDueOn: row.next_due_on ? pgDateToKey(row.next_due_on) : null,
    autoRenew: row.auto_renew,
    pastDueSince: row.past_due_since ? pgDateToKey(row.past_due_since) : null,
    cutOffAt: row.cut_off_at?.toISOString() ?? null,
    cancelRequestedAt: row.cancel_requested_at?.toISOString() ?? null,
    accessEndsAt: row.access_ends_at?.toISOString() ?? null,
    previousPlan: row.previous_plan,
    prices: { monthlyXaf: prices.monthlyXaf, yearlyXaf: prices.yearlyXaf, yearlyDiscountPct: prices.yearlyDiscountPct },
    // Whether the business has the paid product right now, from the dates that bound it — the same
    // rule as write access and search visibility (lib/entitlement.ts). `status` only becomes true
    // when a scheduled job runs, so a screen that needs "is it active" reads this, not the status.
    hasAccess: hasPaidEntitlement({
      status: row.status,
      trialEndsAt: row.trial_ends_at,
      currentPeriodEnd: row.current_period_end,
      pastDueSince: row.past_due_since,
      accessEndsAt: row.access_ends_at,
    }),
  }
}

function serializePayment(row: PaymentRow) {
  return {
    id: row.id,
    providerRef: row.provider_ref,
    msisdn: row.msisdn,
    amountXaf: row.amount_xaf,
    periodLabel: row.period_label,
    status: row.status,
    attemptedAt: row.attempted_at.toISOString(),
    paidAt: row.paid_at?.toISOString() ?? null,
    failureCode: row.failure_code,
    failureMessage: row.failure_message,
    hasReceipt: row.status === 'PAYE',
    // The approval page matters only while the payment waits for it.
    checkoutUrl: row.status === 'PENDING' ? row.checkout_url : null,
  }
}

export async function proSubscriptionRoutes(fastify: FastifyInstance, opts: ProSubscriptionRoutesOptions) {
  const { db, paymentGateway, paymentsMode = 'live' } = opts

  fastify.get('/subscription', async (request: FastifyRequest, reply: FastifyReply) => {
    const { user, business } = await requirePro(db, request)
    const prices = await loadPlatformPrices(db)
    const subscription = await loadOrInitSubscription(db, business)
    if (!subscription) {
      // §10.2: the file is not validated yet. No trial runs and nothing can be paid; the screen says
      // when the trial will start, and how long it will last.
      reply.send({
        awaitingValidation: true,
        // Under review, rejected (to correct and resubmit) or suspended: the screen words each.
        kycStatus: business.kyc_status,
        plan: 'trial',
        hasAccess: false,
        trialLengthDays: trialDaysFromUnit(prices.trialLength, prices.trialUnit),
        prices: { monthlyXaf: prices.monthlyXaf, yearlyXaf: prices.yearlyXaf, yearlyDiscountPct: prices.yearlyDiscountPct },
        paymentsMode,
      })
      return
    }
    // The number the payment form starts from: the owner's own, else the business line (the same
    // COALESCE activate uses). The owner's own data, shown to the owner only; they can change it.
    const owner = await db.query<{ phone: string | null }>(
      'SELECT COALESCE(u.phone_e164, b.phone_e164) AS phone FROM users u JOIN businesses b ON b.id = $2 WHERE u.id = $1',
      [user.id, business.id],
    )
    const defaultMsisdn = owner.rows[0]?.phone ?? null
    // paymentsMode travels with the subscription itself, so the test-mode banner does not depend on
    // the public settings having loaded.
    reply.send({ ...serializeSubscription(subscription, prices), paymentsMode, defaultMsisdn })
  })

  /**
   * §10.5: starts a real Mobile Money collection through SasPay.
   *
   * This endpoint used to synthesize an immediately-successful payment — it inserted a PAYE row
   * and activated the subscription without any money moving. That was a deliberate stopgap while
   * no provider was reachable, and in production it would have handed out free subscriptions.
   *
   * The real flow is asynchronous and cannot be otherwise: the subscriber has to approve the debit
   * on their own handset or on the Orange Money page. So this creates a PENDING payment, asks
   * SasPay to start the collection, and
   * returns. The subscription is *not* activated here — that happens when the signed webhook
   * arrives (routes/webhooks.ts) or when the reconciliation job sees the result
   * (lib/jobs/reconcilePayments.ts). Activating optimistically would be the same bug in a new
   * place.
   */
  fastify.post('/subscription/activate', async (request: FastifyRequest, reply: FastifyReply) => {
    const { user, business } = await requirePro(db, request)
    if (business.kyc_status === 'SUSPENDU') throw Errors.readOnly()
    // §10.2: no payment before validation, whatever rows exist (one the old fallback created during
    // the review, or one kept by a business rejected after being validated).
    if (business.kyc_status !== 'VALIDE') throw Errors.kycNotValidated()
    const body = activateSubscriptionBodySchema.parse(request.body)
    if (body.plan !== 'monthly' && body.plan !== 'yearly') throw Errors.validation('plan', 'INVALID')

    // No credentials, no payments. Refusing is the point: the alternative is granting the
    // subscription without taking payment.
    if (!paymentGateway) throw Errors.paymentsNotConfigured()

    const prices = await loadPlatformPrices(db)
    const subscription = await loadOrInitSubscription(db, business)
    // §10.2: no payment before validation. A rejected file would leave money to refund by hand.
    if (!subscription) throw Errors.kycNotValidated()
    const amountXaf = body.plan === 'yearly' ? prices.yearlyXaf : prices.monthlyXaf

    // One collection at a time. A second push for the same period would ask the subscriber to
    // approve two debits, and §10.5 counts every attempt as its own payments row. Only the current
    // gateway's rows count: a row left PENDING by a retired provider can never settle (nothing asks
    // that provider any more), and must not block the business for good.
    const pending = await db.query<{ id: string }>(
      "SELECT id FROM payments WHERE subscription_id = $1 AND status = 'PENDING' AND provider = $2 LIMIT 1",
      [subscription.id, paymentGateway.name],
    )
    if (pending.rows[0]) throw Errors.paymentAlreadyPending()

    // The owner's own number, falling back to the line the business declared at onboarding
    // (NOT NULL), unless the caller named one. Same COALESCE the scheduled jobs use to address a
    // business: an owner who signed up with Google has no personal number on file, which is a
    // reason to use the business line rather than to refuse the payment.
    const owner = await db.query<{ phone: string | null; email: string; full_name: string }>(
      'SELECT COALESCE(u.phone_e164, b.phone_e164) AS phone, u.email, u.full_name FROM users u JOIN businesses b ON b.id = $2 WHERE u.id = $1',
      [user.id, business.id],
    )
    // A number the caller typed is used or refused, never swapped for another one: falling back to
    // the account's number on a typo would send the debit to a phone the payer did not choose.
    const typed = body.msisdn?.trim() ? normalizeMsisdn(body.msisdn) : null
    if (body.msisdn?.trim() && !typed) throw Errors.validation('msisdn', 'PHONE_INVALID')
    const msisdn = typed ?? owner.rows[0]?.phone ?? null
    if (!msisdn) throw Errors.validation('msisdn', 'REQUIRED')

    // The operator has to be known before the amount is sent: the debit goes down that rail. SasPay
    // has no lookup, so its client reads the number's prefix and refuses an unknown one
    // (lib/providers/saspay.ts) rather than guessing.
    const operator = await paymentGateway.operatorOf(msisdn).catch(() => null)
    if (!operator) throw Errors.validation('msisdn', 'PHONE_INVALID')

    const now = new Date()
    const { periodStart, periodEnd } = periodFor(body.plan, now)

    // The row exists before the provider is called, and its id is what travels as SasPay's
    // idempotency key and metadata. That ordering matters: a callback can arrive before our own HTTP response does,
    // and it has to find a row to settle.
    const paymentResult = await db.query<{ id: string }>(
      `INSERT INTO payments (subscription_id, business_id, provider, amount_xaf, period_label,
                             period_start, period_end, msisdn, status, idempotency_key, is_test)
       VALUES ($1, $2, $9, $3, $4, $5, $6, $7, 'PENDING', gen_random_uuid(), $8)
       RETURNING id`,
      [
        subscription.id,
        business.id,
        amountXaf,
        periodLabel(body.plan, now),
        periodStart.toISOString().slice(0, 10),
        periodEnd.toISOString().slice(0, 10),
        msisdn,
        paymentsMode === 'test',
        paymentGateway.name,
      ],
    )
    const paymentId = paymentResult.rows[0]?.id
    if (!paymentId) throw new Error('payment insert returned no row')

    // The plan is recorded now so the webhook knows which period the payment buys. The status is
    // deliberately untouched: nothing has been paid yet.
    await db.query('UPDATE subscriptions SET plan = $1, amount_xaf = $2, updated_at = now() WHERE id = $3', [
      body.plan,
      amountXaf,
      subscription.id,
    ])

    // Orange Money through SasPay sends no push: the payer approves on a SasPay page instead.
    let checkoutUrl: string | null = null
    try {
      const collection = await paymentGateway.initiateCollection({
        externalId: paymentId,
        amountXaf,
        msisdn,
        operator,
        description: `klnda — abonnement ${body.plan === 'yearly' ? 'annuel' : 'mensuel'}`,
        // SasPay requires the payer on the collection; the account owner is who is paying.
        customer: owner.rows[0] ? { email: owner.rows[0].email, fullName: owner.rows[0].full_name } : undefined,
      })
      checkoutUrl = collection.checkoutUrl ?? null
      if (checkoutUrl) await db.query('UPDATE payments SET checkout_url = $1 WHERE id = $2', [checkoutUrl, paymentId])

      if (collection.providerRef) {
        await db.query('UPDATE payments SET provider_ref = $1 WHERE id = $2', [collection.providerRef, paymentId])
      }
    } catch (err) {
      // The attempt is recorded as a failure rather than left PENDING: it will never settle, and
      // §10.5 counts attempts — two failures make the subscription IMPAYE. Silently discarding
      // the row would make a provider outage invisible in the payment history.
      const settleable = await loadSettleablePayment(db, paymentId, null)
      if (settleable) {
        await applyPaymentFailure(db, settleable, {
          code: FAILURE_CODES.PROVIDER_ERROR,
          message: err instanceof PaymentGatewayError ? err.message : 'The payment provider could not be reached',
          // A provider that refused or did not answer put no debit to the payer: this is not one
          // of §10.5's two failed debits, and must not make the subscription IMPAYE. If the
          // provider did create the debit after all, its webhook finds this row (by our id in the
          // metadata) and reports it for manual reconciliation.
          countsAsAttempt: false,
        })
      }
      request.log.error({ paymentId, error: err instanceof Error ? err.message : String(err) }, 'Could not start a Mobile Money collection')
      throw Errors.paymentInitFailed()
    }

    // A plain read: the row was there before the collection, and nothing after a Mobile Money
    // request has gone out may answer as if the payment had been refused.
    const reread = await db.query<SubscriptionRow>('SELECT * FROM subscriptions WHERE id = $1', [subscription.id])
    const updated = reread.rows[0]
    if (!updated) throw new Error('subscription vanished during an activation')
    // 202, not 200: the request was accepted and is awaiting the subscriber's approval. The
    // pending payment is returned so the screen can say which number to approve it on.
    reply.code(202).send({
      subscription: serializeSubscription(updated, prices),
      pendingPayment: { id: paymentId, amountXaf, msisdn, status: 'PENDING' as const, checkoutUrl },
    })
  })

  // spec §10.6: only a currently-ACTIF subscription can be self-cancelled (IMPAYE/COUPE go
  // through payment or support instead, matching the mockup's own cancelShow condition). The
  // typed-RESILIER confirmation is a client-side affordance, not a security control — the
  // session + ownership checks in requirePro are what actually authorize this.
  fastify.post('/subscription/cancel', async (request: FastifyRequest, reply: FastifyReply) => {
    const { business } = await requirePro(db, request)
    const prices = await loadPlatformPrices(db)
    const subscription = await loadOrInitSubscription(db, business)
    if (!subscription) throw Errors.kycNotValidated()
    if (subscription.status !== 'ACTIF') throw Errors.invalidTransition()

    const updated = await db.query<SubscriptionRow>(
      `UPDATE subscriptions SET status = 'RESILIE', auto_renew = false, cancel_requested_at = now(),
              access_ends_at = current_period_end, previous_plan = plan, updated_at = now()
       WHERE id = $1 RETURNING *`,
      [subscription.id],
    )
    const row = updated.rows[0]
    if (!row) throw new Error('subscription update returned no row')
    reply.send(serializeSubscription(row, prices))
  })

  // spec §10.6: "reprend previous_plan et le renouvellement automatique" — no new payment, just
  // resuming the period that was already paid for.
  fastify.post('/subscription/reactivate', async (request: FastifyRequest, reply: FastifyReply) => {
    const { business } = await requirePro(db, request)
    const prices = await loadPlatformPrices(db)
    const subscription = await loadOrInitSubscription(db, business)
    if (!subscription) throw Errors.kycNotValidated()
    if (subscription.status !== 'RESILIE') throw Errors.invalidTransition()

    const updated = await db.query<SubscriptionRow>(
      `UPDATE subscriptions SET status = 'ACTIF', plan = COALESCE(previous_plan, plan), auto_renew = true,
              cancel_requested_at = NULL, access_ends_at = NULL, updated_at = now()
       WHERE id = $1 RETURNING *`,
      [subscription.id],
    )
    const row = updated.rows[0]
    if (!row) throw new Error('subscription update returned no row')
    reply.send(serializeSubscription(row, prices))
  })

  fastify.get('/payments', async (request: FastifyRequest, reply: FastifyReply) => {
    const { business } = await requirePro(db, request)
    const result = await db.query<PaymentRow>(
      `SELECT id, provider_ref, msisdn, amount_xaf, period_label, status, attempted_at, paid_at, failure_code, failure_message, checkout_url
       FROM payments WHERE business_id = $1 ORDER BY attempted_at DESC`,
      [business.id],
    )
    reply.send({ payments: result.rows.map(serializePayment) })
  })

  // spec §10.5: "un paiement en échec n'a pas de reçu" — 404s rather than serving anything for a
  // non-PAYE payment.
  fastify.get('/payments/:id/receipt', async (request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) => {
    const { business } = await requirePro(db, request)
    const result = await db.query<{
      status: string
      period_label: string
      amount_xaf: number
      paid_at: Date | null
      provider_ref: string | null
      msisdn: string | null
      public_ref: string | null
      is_test: boolean
    }>(
      `SELECT p.status, p.period_label, p.amount_xaf, p.paid_at, p.provider_ref, p.msisdn, b.public_ref, p.is_test
         FROM payments p JOIN businesses b ON b.id = p.business_id
        WHERE p.id = $1 AND p.business_id = $2`,
      [request.params.id, business.id],
    )
    const payment = result.rows[0]
    if (!payment || payment.status !== 'PAYE') throw Errors.notFound()

    // §10.5: "Reçu PDF téléchargeable pour chaque paiement réussi." A plain-text file stood in
    // here while the payment integration was the open question; it is neither what the spec asks for
    // nor what a business hands to its accountant.
    const pdf = buildReceiptPdf({
      businessName: business.legal_name,
      periodLabel: payment.period_label,
      amountXaf: payment.amount_xaf,
      paidAt: payment.paid_at,
      providerRef: payment.provider_ref,
      publicRef: payment.public_ref,
      msisdn: payment.msisdn,
      isTest: payment.is_test,
    })

    reply
      .header('Content-Type', 'application/pdf')
      .header('Content-Disposition', `attachment; filename="${receiptFilename(payment.period_label)}"`)
      // Generated per request and not public: a receipt names a business and the number that was
      // debited, so it must not sit in a shared cache (ASVS L3 V14).
      .header('Cache-Control', 'private, no-store')
      .send(pdf)
  })
}

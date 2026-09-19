import type { FastifyInstance, FastifyPluginOptions, FastifyReply, FastifyRequest } from 'fastify'
import type { Queryable } from '../db.js'
import { Errors } from '../lib/errors.js'
import { requirePro } from '../lib/proAuth.js'
import { pgDateToKey } from '../lib/timezone.js'
import { activateSubscriptionBodySchema } from '../lib/validation.js'

interface ProSubscriptionRoutesOptions extends FastifyPluginOptions {
  db: Queryable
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

interface PlatformPrices {
  monthlyXaf: number
  yearlyXaf: number
  yearlyDiscountPct: number
  trialLength: number
  trialUnit: 'days' | 'weeks' | 'months'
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
}

function trialDaysFromUnit(length: number, unit: 'days' | 'weeks' | 'months'): number {
  if (unit === 'weeks') return length * 7
  if (unit === 'months') return length * 30
  return length
}

async function loadPlatformPrices(db: Queryable): Promise<PlatformPrices> {
  const result = await db.query<{
    price_monthly_xaf: number
    price_yearly_xaf: number
    yearly_discount_pct: number
    trial_length: number
    trial_unit: 'days' | 'weeks' | 'months'
  }>('SELECT price_monthly_xaf, price_yearly_xaf, yearly_discount_pct, trial_length, trial_unit FROM platform_settings WHERE id = 1')
  const row = result.rows[0]
  // Falls back to the column defaults (klnda-spec.md §10.3/§10.4) if the singleton row is
  // somehow missing, rather than failing every subscription read.
  return {
    monthlyXaf: row?.price_monthly_xaf ?? 12000,
    yearlyXaf: row?.price_yearly_xaf ?? 120000,
    yearlyDiscountPct: row?.yearly_discount_pct ?? 17,
    trialLength: row?.trial_length ?? 14,
    trialUnit: row?.trial_unit ?? 'days',
  }
}

// spec §10.2: "l'essai démarre à la validation du dossier KYC" — the admin KYC-validation
// endpoint that should create this row doesn't exist yet (back-office is a later phase), so this
// stands in for it: the first time a validated business opens its subscription screen starts the
// trial. TODO(admin-kyc): move trial creation to the real KYC-approval action once it exists.
async function loadOrInitSubscription(db: Queryable, businessId: string, prices: PlatformPrices): Promise<SubscriptionRow> {
  const existing = await db.query<SubscriptionRow>('SELECT * FROM subscriptions WHERE business_id = $1 ORDER BY created_at DESC LIMIT 1', [
    businessId,
  ])
  if (existing.rows[0]) return existing.rows[0]

  const trialEndsAt = new Date(Date.now() + trialDaysFromUnit(prices.trialLength, prices.trialUnit) * 86_400_000)
  const inserted = await db.query<SubscriptionRow>(
    `INSERT INTO subscriptions (business_id, plan, status, trial_started_at, trial_ends_at, next_due_on)
     VALUES ($1, 'trial', 'ESSAI', now(), $2, $3) RETURNING *`,
    [businessId, trialEndsAt, trialEndsAt.toISOString().slice(0, 10)],
  )
  const row = inserted.rows[0]
  if (!row) throw new Error('subscription insert returned no row')
  return row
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
  }
}

export async function proSubscriptionRoutes(fastify: FastifyInstance, opts: ProSubscriptionRoutesOptions) {
  const { db } = opts

  fastify.get('/subscription', async (request: FastifyRequest, reply: FastifyReply) => {
    const { business } = await requirePro(db, request)
    const prices = await loadPlatformPrices(db)
    const subscription = await loadOrInitSubscription(db, business.id, prices)
    reply.send(serializeSubscription(subscription, prices))
  })

  // spec §10.5: KPay isn't wired up yet (needs real credentials/sandbox access) — this
  // synthesizes an immediately-successful Mobile Money payment so the subscription and payment
  // history UI are real end-to-end ahead of that integration.
  fastify.post('/subscription/activate', async (request: FastifyRequest, reply: FastifyReply) => {
    const { business } = await requirePro(db, request)
    if (business.kyc_status === 'SUSPENDU') throw Errors.readOnly()
    const body = activateSubscriptionBodySchema.parse(request.body)
    if (body.plan !== 'monthly' && body.plan !== 'yearly') throw Errors.validation('plan', 'INVALID')

    const prices = await loadPlatformPrices(db)
    const subscription = await loadOrInitSubscription(db, business.id, prices)
    const amountXaf = body.plan === 'yearly' ? prices.yearlyXaf : prices.monthlyXaf

    const periodStart = new Date()
    const periodEnd = new Date(periodStart)
    if (body.plan === 'yearly') periodEnd.setUTCFullYear(periodEnd.getUTCFullYear() + 1)
    else periodEnd.setUTCMonth(periodEnd.getUTCMonth() + 1)
    const periodLabel =
      body.plan === 'yearly' ? String(periodStart.getUTCFullYear()) : periodStart.toLocaleString('fr-FR', { month: 'short', year: 'numeric', timeZone: 'UTC' })

    const paymentResult = await db.query<{ id: string }>(
      `INSERT INTO payments (subscription_id, business_id, provider, provider_ref, amount_xaf, period_label, period_start, period_end, status, paid_at, idempotency_key)
       VALUES ($1, $2, 'kpay', $3, $4, $5, $6, $7, 'PAYE', now(), gen_random_uuid())
       RETURNING id`,
      [
        subscription.id,
        business.id,
        `MM-${Math.floor(1_000_000 + Math.random() * 8_999_999)}`,
        amountXaf,
        periodLabel,
        periodStart.toISOString().slice(0, 10),
        periodEnd.toISOString().slice(0, 10),
      ],
    )
    const paymentId = paymentResult.rows[0]?.id
    if (paymentId) await db.query('UPDATE payments SET receipt_url = $1 WHERE id = $2', [`/api/pro/payments/${paymentId}/receipt`, paymentId])

    const updated = await db.query<SubscriptionRow>(
      `UPDATE subscriptions SET plan = $1, status = 'ACTIF', amount_xaf = $2, current_period_start = $3, current_period_end = $4,
              next_due_on = $5, auto_renew = true, failed_attempts = 0, past_due_since = NULL, cut_off_at = NULL,
              cancel_requested_at = NULL, access_ends_at = NULL, updated_at = now()
       WHERE id = $6 RETURNING *`,
      [body.plan, amountXaf, periodStart, periodEnd, periodEnd.toISOString().slice(0, 10), subscription.id],
    )
    const row = updated.rows[0]
    if (!row) throw new Error('subscription update returned no row')
    reply.send(serializeSubscription(row, prices))
  })

  // spec §10.6: only a currently-ACTIF subscription can be self-cancelled (IMPAYE/COUPE go
  // through payment or support instead, matching the mockup's own cancelShow condition). The
  // typed-RESILIER confirmation is a client-side affordance, not a security control — the
  // session + ownership checks in requirePro are what actually authorize this.
  fastify.post('/subscription/cancel', async (request: FastifyRequest, reply: FastifyReply) => {
    const { business } = await requirePro(db, request)
    const prices = await loadPlatformPrices(db)
    const subscription = await loadOrInitSubscription(db, business.id, prices)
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
    const subscription = await loadOrInitSubscription(db, business.id, prices)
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
      `SELECT id, provider_ref, msisdn, amount_xaf, period_label, status, attempted_at, paid_at, failure_code, failure_message
       FROM payments WHERE business_id = $1 ORDER BY attempted_at DESC`,
      [business.id],
    )
    reply.send({ payments: result.rows.map(serializePayment) })
  })

  // spec §10.5: "un paiement en échec n'a pas de reçu" — 404s rather than serving anything for a
  // non-PAYE payment.
  fastify.get('/payments/:id/receipt', async (request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) => {
    const { business } = await requirePro(db, request)
    const result = await db.query<{ status: string; period_label: string; amount_xaf: number; paid_at: Date | null; provider_ref: string | null }>(
      'SELECT status, period_label, amount_xaf, paid_at, provider_ref FROM payments WHERE id = $1 AND business_id = $2',
      [request.params.id, business.id],
    )
    const payment = result.rows[0]
    if (!payment || payment.status !== 'PAYE') throw Errors.notFound()

    // STUB: a real PDF receipt template is a separate concern from the KPay integration itself —
    // this plain-text placeholder keeps the "download a receipt" flow real end-to-end for now.
    const lines = [
      'klnda — reçu de paiement',
      `Entreprise : ${business.legal_name}`,
      `Période : ${payment.period_label}`,
      `Montant : ${payment.amount_xaf} FCFA`,
      `Payé le : ${payment.paid_at?.toISOString() ?? ''}`,
      `Référence : ${payment.provider_ref ?? ''}`,
    ]
    reply
      .header('Content-Type', 'text/plain; charset=utf-8')
      .header('Content-Disposition', `attachment; filename="recu-${payment.period_label.replace(/\s+/g, '-')}.txt"`)
      .send(lines.join('\n'))
  })
}

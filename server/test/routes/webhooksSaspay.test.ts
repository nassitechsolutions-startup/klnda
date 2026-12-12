import { createHmac } from 'node:crypto'
import Fastify from 'fastify'
import { describe, expect, it } from 'vitest'
import type { PaymentSnapshot } from '../../src/lib/providers/kpay.js'
import { webhookRoutes } from '../../src/routes/webhooks.js'
import { createTestBusiness, unique } from '../helpers/fixtures.js'
import { RecordingPaymentGateway, TEST_KPAY_WEBHOOK_SECRET, TEST_SASPAY_WEBHOOK_SECRET, TEST_ZINDUA_WEBHOOK_SECRET } from '../helpers/testApp.js'
import { testDb } from '../helpers/testDb.js'

const SASPAY_ID = () => crypto.randomUUID()

/** The webhook routes alone, with a SasPay gateway the test controls. */
async function saspayApp(opts: { secret?: string; gateway?: RecordingPaymentGateway | null } = {}) {
  const gateway = opts.gateway === undefined ? Object.assign(new RecordingPaymentGateway(), { name: 'saspay' as const }) : opts.gateway
  const app = Fastify()
  await app.register(webhookRoutes, {
    prefix: '/api/webhooks',
    db: testDb(),
    kpayWebhookSecret: TEST_KPAY_WEBHOOK_SECRET,
    saspayWebhookSecret: opts.secret ?? TEST_SASPAY_WEBHOOK_SECRET,
    whatsappWebhookSecret: TEST_ZINDUA_WEBHOOK_SECRET,
    paymentGateway: gateway ?? undefined,
    isProduction: true,
  })
  return { app, gateway }
}

function sign(timestamp: string, body: string, secret = TEST_SASPAY_WEBHOOK_SECRET) {
  return createHmac('sha256', secret).update(`${timestamp}.${body}`, 'utf8').digest('hex')
}

/** Posts one exact string, signed over `timestamp.body`, as SasPay does. */
function post(
  app: Awaited<ReturnType<typeof saspayApp>>['app'],
  payload: unknown,
  opts: { secret?: string; timestamp?: string; event?: string; signature?: string } = {},
) {
  const body = JSON.stringify(payload)
  const timestamp = opts.timestamp ?? String(Math.floor(Date.now() / 1000))
  const event = opts.event ?? (payload as { event?: string }).event ?? ''
  return app.inject({
    method: 'POST',
    url: '/api/webhooks/saspay',
    payload: body,
    headers: {
      'content-type': 'application/json',
      'x-webhook-timestamp': timestamp,
      'x-webhook-event': event,
      'x-webhook-signature': opts.signature ?? sign(timestamp, body, opts.secret),
    },
  })
}

/** A business with one PENDING SasPay collection, as /subscription/activate leaves it. */
async function aPendingSaspayPayment(opts: { amountXaf?: number; status?: 'PENDING' | 'PAYE' | 'ECHEC'; provider?: string } = {}) {
  const db = testDb()
  const { businessId } = await createTestBusiness({ subscriptionStatus: 'ESSAI' })
  const amount = opts.amountXaf ?? 5000
  const sub = await db.query<{ id: string }>(
    "UPDATE subscriptions SET plan = 'monthly', amount_xaf = $1 WHERE business_id = $2 RETURNING id",
    [amount, businessId],
  )
  const subscriptionId = sub.rows[0]!.id
  const saspayId = SASPAY_ID()
  const payment = await db.query<{ id: string }>(
    `INSERT INTO payments (subscription_id, business_id, provider, provider_ref, amount_xaf, period_label, status, idempotency_key, attempted_at)
     VALUES ($1, $2, $3, $4, $5, 'test', $6, $7, now()) RETURNING id`,
    [subscriptionId, businessId, opts.provider ?? 'saspay', saspayId, amount, opts.status ?? 'PENDING', unique()],
  )
  return { paymentId: payment.rows[0]!.id, subscriptionId, saspayId }
}

function snapshot(saspayId: string, overrides: Partial<PaymentSnapshot> = {}): PaymentSnapshot {
  return {
    providerRef: saspayId,
    kpayId: null,
    status: 'paid',
    netAmountXaf: 4900,
    feeAmountXaf: 100,
    requestedAmountXaf: 5000,
    currency: 'XAF',
    msisdn: null,
    failureCode: null,
    failureMessage: null,
    ...overrides,
  }
}

async function paymentStatus(id: string) {
  const r = await testDb().query<{ status: string }>('SELECT status FROM payments WHERE id = $1', [id])
  return r.rows[0]!.status
}

async function subscriptionStatus(id: string) {
  const r = await testDb().query<{ status: string; failed_attempts: number }>('SELECT status, failed_attempts FROM subscriptions WHERE id = $1', [id])
  return r.rows[0]!
}

const success = (id: string) => ({ event: 'transaction.success', data: { id, status: 'SUCCESS', amount: '5000.00' } })

describe('POST /api/webhooks/saspay — authentication', () => {
  it('refuses every callback when no signing secret is configured', async () => {
    const { app } = await saspayApp({ secret: '' })
    const { saspayId, paymentId } = await aPendingSaspayPayment()
    const response = await post(app, success(saspayId))
    expect(response.statusCode).toBe(503)
    expect(await paymentStatus(paymentId)).toBe('PENDING')
  })

  it('refuses a callback signed with another secret', async () => {
    const { app, gateway } = await saspayApp()
    const { saspayId, paymentId } = await aPendingSaspayPayment()
    const response = await post(app, success(saspayId), { secret: 'not-the-secret' })
    expect(response.statusCode).toBe(401)
    expect(response.json()).toEqual({ error: { code: 'INVALID_SIGNATURE' } })
    expect(gateway!.verified).toHaveLength(0)
    expect(await paymentStatus(paymentId)).toBe('PENDING')
  })

  it('refuses a correctly signed callback replayed after five minutes', async () => {
    const { app } = await saspayApp()
    const { saspayId, paymentId } = await aPendingSaspayPayment()
    const old = String(Math.floor(Date.now() / 1000) - 600)
    const response = await post(app, success(saspayId), { timestamp: old })
    expect(response.statusCode).toBe(401)
    expect(await paymentStatus(paymentId)).toBe('PENDING')
  })

  it('refuses an unsigned callback', async () => {
    const { app } = await saspayApp()
    const response = await app.inject({ method: 'POST', url: '/api/webhooks/saspay', payload: '{}', headers: { 'content-type': 'application/json' } })
    expect(response.statusCode).toBe(401)
  })

  it("answers the dashboard's signed test event", async () => {
    const { app } = await saspayApp()
    const response = await post(app, { event: 'webhook.test', data: {} })
    expect(response.statusCode).toBe(200)
    expect(response.json()).toEqual({ status: 'ok' })
  })
})

describe('POST /api/webhooks/saspay — settling (§10.5)', () => {
  it('settles only after SasPay itself confirms the payment', async () => {
    const { app, gateway } = await saspayApp()
    const { saspayId, paymentId, subscriptionId } = await aPendingSaspayPayment()
    gateway!.snapshot = snapshot(saspayId)

    const response = await post(app, success(saspayId))

    expect(response.json()).toEqual({ status: 'paid' })
    expect(gateway!.verified).toEqual([saspayId])
    expect(await paymentStatus(paymentId)).toBe('PAYE')
    expect((await subscriptionStatus(subscriptionId)).status).toBe('ACTIF')
  })

  // The payload is never believed: a signed "success" for a payment SasPay reports as pending
  // (a leaked secret, or an event from the other environment) grants nothing.
  it('does not settle a signed success that verify reports as pending', async () => {
    const { app, gateway } = await saspayApp()
    const { saspayId, paymentId } = await aPendingSaspayPayment()
    gateway!.snapshot = snapshot(saspayId, { status: 'pending' })

    const response = await post(app, success(saspayId))

    expect(response.json()).toEqual({ status: 'pending' })
    expect(await paymentStatus(paymentId)).toBe('PENDING')
  })

  it('does not settle a payment verify does not know (other environment)', async () => {
    const { app, gateway } = await saspayApp()
    const { saspayId, paymentId } = await aPendingSaspayPayment()
    gateway!.snapshot = null

    const response = await post(app, success(saspayId))

    expect(response.json()).toEqual({ status: 'ignored', reason: 'not-verifiable' })
    expect(await paymentStatus(paymentId)).toBe('PENDING')
  })

  it.each([
    ['less than the price', { requestedAmountXaf: 100 }],
    ['more than the price', { requestedAmountXaf: 50000 }],
    ['no amount at all', { requestedAmountXaf: null }],
    ['another currency', { currency: 'XOF' }],
  ])('refuses a paid status for %s', async (_label, overrides) => {
    const { app, gateway } = await saspayApp()
    const { saspayId, paymentId } = await aPendingSaspayPayment()
    gateway!.snapshot = snapshot(saspayId, overrides)

    const response = await post(app, success(saspayId))

    expect(response.json()).toEqual({ status: 'ignored', reason: 'amount-mismatch' })
    expect(await paymentStatus(paymentId)).toBe('PENDING')
  })

  it('records a failure SasPay confirms', async () => {
    const { app, gateway } = await saspayApp()
    const { saspayId, paymentId, subscriptionId } = await aPendingSaspayPayment()
    gateway!.snapshot = snapshot(saspayId, { status: 'failed', failureCode: 'INSUFFICIENT_FUNDS', failureMessage: 'Insufficient balance' })

    const response = await post(app, { event: 'transaction.failed', data: { id: saspayId } })

    expect(response.json()).toEqual({ status: 'failed' })
    expect(await paymentStatus(paymentId)).toBe('ECHEC')
    expect((await subscriptionStatus(subscriptionId)).failed_attempts).toBe(1)
  })

  it('settles once when the same success is delivered twice', async () => {
    const { app, gateway } = await saspayApp()
    const { saspayId, paymentId } = await aPendingSaspayPayment()
    gateway!.snapshot = snapshot(saspayId)

    const [first, second] = await Promise.all([post(app, success(saspayId)), post(app, success(saspayId))])

    const statuses = [first.json().status, second.json().status].sort()
    expect(statuses).toEqual(['already-settled', 'paid'])
    const rows = await testDb().query<{ n: string }>("SELECT count(*) AS n FROM payments WHERE id = $1 AND status = 'PAYE'", [paymentId])
    expect(rows.rows[0]!.n).toBe('1')
  })
})

describe('POST /api/webhooks/saspay — a collection that timed out on our side', () => {
  /** As activate leaves a row when SasPay did not answer in time: no SasPay id stored. */
  async function aTimedOutPayment(status: 'PENDING' | 'ECHEC') {
    const created = await aPendingSaspayPayment({ status })
    await testDb().query('UPDATE payments SET provider_ref = NULL WHERE id = $1', [created.paymentId])
    return created
  }

  it('finds a still-pending row by our own id in the metadata, and settles it after verify', async () => {
    const { app, gateway } = await saspayApp()
    const { paymentId, saspayId } = await aTimedOutPayment('PENDING')
    gateway!.snapshot = snapshot(saspayId)

    const response = await post(app, { event: 'transaction.success', data: { id: saspayId, metadata: { payment_id: paymentId } } })

    expect(response.json()).toEqual({ status: 'paid' })
    const row = await testDb().query<{ provider_ref: string; net_amount_xaf: string; fee_amount_xaf: string }>(
      'SELECT provider_ref, net_amount_xaf, fee_amount_xaf FROM payments WHERE id = $1',
      [paymentId],
    )
    // SasPay's id is stored, and what the platform receives after the deducted fee is recorded.
    expect(row.rows[0]).toEqual({ provider_ref: saspayId, net_amount_xaf: '4900.00', fee_amount_xaf: '100.00' })
  })

  it('reports money taken for a row already written off, without settling it', async () => {
    const { app, gateway } = await saspayApp()
    const { paymentId, saspayId } = await aTimedOutPayment('ECHEC')
    gateway!.snapshot = snapshot(saspayId)

    const response = await post(app, { event: 'transaction.success', data: { id: saspayId, metadata: { payment_id: paymentId } } })

    expect(response.json()).toEqual({ status: 'already-settled' })
    expect(await paymentStatus(paymentId)).toBe('ECHEC')
  })

  // The metadata cannot redirect a SasPay event onto a row that already belongs to another payment.
  it('never matches a row that already has another SasPay id', async () => {
    const { app, gateway } = await saspayApp()
    const victim = await aPendingSaspayPayment()
    const otherSaspayId = SASPAY_ID()
    gateway!.snapshot = snapshot(otherSaspayId)

    const response = await post(app, { event: 'transaction.success', data: { id: otherSaspayId, metadata: { payment_id: victim.paymentId } } })

    expect(response.json()).toEqual({ status: 'ignored' })
    expect(await paymentStatus(victim.paymentId)).toBe('PENDING')
  })

  it('keeps the callback that settled a payment when a later event arrives', async () => {
    const { app, gateway } = await saspayApp()
    const { paymentId, saspayId } = await aPendingSaspayPayment()
    gateway!.snapshot = snapshot(saspayId)
    await post(app, success(saspayId))

    await post(app, { event: 'transaction.cancelled', data: { id: saspayId } })

    const row = await testDb().query<{ raw_callback: { event: string } }>('SELECT raw_callback FROM payments WHERE id = $1', [paymentId])
    expect(row.rows[0]!.raw_callback.event).toBe('transaction.success')
  })
})

describe('POST /api/webhooks/saspay — inert cases', () => {
  it('ignores events that are not a transaction outcome', async () => {
    const { app, gateway } = await saspayApp()
    const { saspayId, paymentId } = await aPendingSaspayPayment()
    for (const event of ['transaction.created', 'settlement.success', 'wallet_transfer.completed']) {
      const response = await post(app, { event, data: { id: saspayId } })
      expect(response.json()).toEqual({ status: 'ignored', reason: 'not-a-payment-event' })
    }
    expect(gateway!.verified).toHaveLength(0)
    expect(await paymentStatus(paymentId)).toBe('PENDING')
  })

  it('accepts a signed callback for a payment it does not have', async () => {
    const { app } = await saspayApp()
    const response = await post(app, success(SASPAY_ID()))
    expect(response.json()).toEqual({ status: 'ignored' })
  })

  // A KPay row with the same reference must never be settled by a SasPay event.
  it('does not touch a KPay payment', async () => {
    const { app, gateway } = await saspayApp()
    const { saspayId, paymentId } = await aPendingSaspayPayment({ provider: 'kpay' })
    gateway!.snapshot = snapshot(saspayId)
    const response = await post(app, success(saspayId))
    expect(response.json()).toEqual({ status: 'ignored' })
    expect(await paymentStatus(paymentId)).toBe('PENDING')
  })

  it('answers 503 so SasPay retries when SasPay is not the configured gateway', async () => {
    const { app } = await saspayApp({ gateway: null })
    const { saspayId, paymentId } = await aPendingSaspayPayment()
    const response = await post(app, success(saspayId))
    expect(response.statusCode).toBe(503)
    expect(await paymentStatus(paymentId)).toBe('PENDING')
  })

  it('answers 503 so SasPay retries when verify cannot be reached', async () => {
    const gateway = Object.assign(new RecordingPaymentGateway(), { name: 'saspay' as const })
    gateway.getPayment = async () => {
      throw new Error('SasPay did not answer')
    }
    const { app } = await saspayApp({ gateway })
    const { saspayId, paymentId } = await aPendingSaspayPayment()
    const response = await post(app, success(saspayId))
    expect(response.statusCode).toBe(503)
    expect(await paymentStatus(paymentId)).toBe('PENDING')
  })
})

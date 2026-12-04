import { createHmac } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { createTestBusiness, createVerifiedClientSession, unique } from '../helpers/fixtures.js'
import { buildTestApp, TEST_KPAY_WEBHOOK_SECRET, TEST_ZINDUA_WEBHOOK_SECRET } from '../helpers/testApp.js'
import { testDb } from '../helpers/testDb.js'

function sign(body: string, secret: string): string {
  return createHmac('sha256', secret).update(body, 'utf8').digest('hex')
}

/**
 * Posts a signed callback the way a provider does: one exact string, signed, then sent as the
 * body. Signing a re-serialised object would be a different string and would not test anything.
 */
function signedPost(app: ReturnType<typeof buildTestApp>['app'], url: string, payload: unknown, secret: string, headers: Record<string, string> = {}) {
  const body = JSON.stringify(payload)
  return app.inject({
    method: 'POST',
    url,
    payload: body,
    headers: { 'content-type': 'application/json', 'x-kpay-signature': sign(body, secret), ...headers },
  })
}

interface PendingPayment {
  paymentId: string
  subscriptionId: string
  businessId: string
}

/** A business on a monthly plan with one PENDING collection, as /subscription/activate leaves it. */
async function aPendingPayment(opts: { plan?: 'monthly' | 'yearly'; subscriptionStatus?: 'ESSAI' | 'ACTIF' | 'IMPAYE' | 'COUPE'; failedAttempts?: number; providerRef?: string } = {}): Promise<PendingPayment> {
  const db = testDb()
  const { businessId } = await createTestBusiness({ subscriptionStatus: opts.subscriptionStatus ?? 'ESSAI' })

  const subscription = await db.query<{ id: string }>(
    `UPDATE subscriptions SET plan = $1, amount_xaf = 5000, failed_attempts = $2 WHERE business_id = $3 RETURNING id`,
    [opts.plan ?? 'monthly', opts.failedAttempts ?? 0, businessId],
  )
  const subscriptionId = subscription.rows[0]?.id
  if (!subscriptionId) throw new Error('subscription update returned no row')

  const payment = await db.query<{ id: string }>(
    `INSERT INTO payments (subscription_id, business_id, provider, provider_ref, amount_xaf, period_label,
                           status, idempotency_key, attempted_at)
     VALUES ($1, $2, 'kpay', $3, 5000, 'test', 'PENDING', $4, now())
     RETURNING id`,
    [subscriptionId, businessId, opts.providerRef ?? `KPAY-${unique()}`, unique()],
  )
  const paymentId = payment.rows[0]?.id
  if (!paymentId) throw new Error('payment insert returned no row')

  return { paymentId, subscriptionId, businessId }
}

async function paymentRow(id: string) {
  const result = await testDb().query<{
    status: string
    paid_at: Date | null
    receipt_url: string | null
    failure_code: string | null
    failure_message: string | null
    msisdn: string | null
    raw_callback: unknown
  }>('SELECT status, paid_at, receipt_url, failure_code, failure_message, msisdn, raw_callback FROM payments WHERE id = $1', [id])
  const row = result.rows[0]
  if (!row) throw new Error('payment not found')
  return row
}

async function subscriptionRow(id: string) {
  const result = await testDb().query<{
    status: string
    plan: string
    failed_attempts: number
    past_due_since: Date | null
    next_due_on: Date | null
    current_period_end: Date | null
    cut_off_at: Date | null
  }>(
    'SELECT status, plan, failed_attempts, past_due_since, next_due_on, current_period_end, cut_off_at FROM subscriptions WHERE id = $1',
    [id],
  )
  const row = result.rows[0]
  if (!row) throw new Error('subscription not found')
  return row
}

function completedCallback(externalId: string, overrides: Record<string, unknown> = {}) {
  return {
    event: 'payment.completed',
    paymentId: 'pay_abc123',
    reference: 'KPAY-20260514-ABC123',
    status: 'COMPLETED',
    amount: 5000,
    phoneNumber: '237653456789',
    externalId,
    completedAt: '2026-05-14T10:02:30.000Z',
    failedAt: null,
    failureReason: null,
    timestamp: '2026-05-14T10:02:31.000Z',
    ...overrides,
  }
}

describe('POST /api/webhooks/mobile-money — authentication', () => {
  // The control standing between a stranger's POST and a free subscription. An unsigned request
  // must never settle anything.
  it('refuses an unsigned callback', async () => {
    const { app } = buildTestApp()
    const { paymentId } = await aPendingPayment()

    const response = await app.inject({
      method: 'POST',
      url: '/api/webhooks/mobile-money',
      headers: { 'content-type': 'application/json' },
      payload: JSON.stringify(completedCallback(paymentId)),
    })

    expect(response.statusCode).toBe(401)
    expect((await paymentRow(paymentId)).status).toBe('PENDING')
  })

  it('refuses a callback signed with the wrong secret', async () => {
    const { app } = buildTestApp()
    const { paymentId } = await aPendingPayment()

    const response = await signedPost(app, '/api/webhooks/mobile-money', completedCallback(paymentId), 'not-the-secret')

    expect(response.statusCode).toBe(401)
    expect((await paymentRow(paymentId)).status).toBe('PENDING')
  })

  // The signature covers the exact bytes received, which is why the route keeps the raw body.
  // Tampering with one character after signing must invalidate it.
  it('refuses a body altered after it was signed', async () => {
    const { app } = buildTestApp()
    const { paymentId } = await aPendingPayment()
    const body = JSON.stringify(completedCallback(paymentId))

    const response = await app.inject({
      method: 'POST',
      url: '/api/webhooks/mobile-money',
      headers: { 'content-type': 'application/json', 'x-kpay-signature': sign(body, TEST_KPAY_WEBHOOK_SECRET) },
      payload: body.replace('5000', '9999'),
    })

    expect(response.statusCode).toBe(401)
    expect((await paymentRow(paymentId)).status).toBe('PENDING')
  })

  // The response must not describe what was wrong with the signature.
  it('says nothing about why the signature failed', async () => {
    const { app } = buildTestApp()

    const response = await signedPost(app, '/api/webhooks/mobile-money', completedCallback('whatever'), 'wrong')

    expect(response.json()).toEqual({ error: { code: 'INVALID_SIGNATURE' } })
  })
})

describe('POST /api/webhooks/mobile-money — settling a payment (§10.5)', () => {
  it('marks the payment paid and activates the subscription', async () => {
    const { app } = buildTestApp()
    const { paymentId, subscriptionId } = await aPendingPayment({ subscriptionStatus: 'ESSAI' })

    const response = await signedPost(app, '/api/webhooks/mobile-money', completedCallback(paymentId), TEST_KPAY_WEBHOOK_SECRET)

    expect(response.statusCode).toBe(200)
    expect(response.json()).toMatchObject({ status: 'paid' })

    const payment = await paymentRow(paymentId)
    expect(payment.status).toBe('PAYE')
    expect(payment.paid_at).not.toBeNull()
    // §17.15: a paid payment gets its receipt.
    expect(payment.receipt_url).toBe(`/api/pro/payments/${paymentId}/receipt`)
    // Recorded from the callback: the number actually debited.
    expect(payment.msisdn).toBe('237653456789')

    const subscription = await subscriptionRow(subscriptionId)
    expect(subscription.status).toBe('ACTIF')
    expect(subscription.failed_attempts).toBe(0)
    expect(subscription.next_due_on).not.toBeNull()
    expect(subscription.current_period_end).not.toBeNull()
  })

  // §10.5: "Un paiement réussi depuis IMPAYE ou COUPE restaure ACTIF, remet failed_attempts = 0
  // et recalcule next_due_on."
  it.each(['IMPAYE', 'COUPE'] as const)('restores a %s subscription to ACTIF', async (status) => {
    const { app } = buildTestApp()
    const { paymentId, subscriptionId } = await aPendingPayment({ subscriptionStatus: status, failedAttempts: 2 })
    await testDb().query("UPDATE subscriptions SET past_due_since = current_date - 3, cut_off_at = now() WHERE id = $1", [subscriptionId])

    await signedPost(app, '/api/webhooks/mobile-money', completedCallback(paymentId), TEST_KPAY_WEBHOOK_SECRET)

    const subscription = await subscriptionRow(subscriptionId)
    expect(subscription.status).toBe('ACTIF')
    expect(subscription.failed_attempts).toBe(0)
    // Neither is true any more, so neither may be left behind: a stale past_due_since would
    // keep the admin's "N jours de retard" showing on a subscription that is paid up.
    expect(subscription.past_due_since).toBeNull()
    expect(subscription.cut_off_at).toBeNull()
  })

  it('finds the payment by KPay reference when the callback carries no externalId', async () => {
    const { app } = buildTestApp()
    const providerRef = `KPAY-${unique()}`
    const { paymentId } = await aPendingPayment({ providerRef })

    const response = await signedPost(
      app,
      '/api/webhooks/mobile-money',
      completedCallback('', { externalId: null, reference: providerRef }),
      TEST_KPAY_WEBHOOK_SECRET,
    )

    expect(response.statusCode).toBe(200)
    expect((await paymentRow(paymentId)).status).toBe('PAYE')
  })

  it('buys a year on the yearly plan', async () => {
    const { app } = buildTestApp()
    const { paymentId, subscriptionId } = await aPendingPayment({ plan: 'yearly' })

    await signedPost(app, '/api/webhooks/mobile-money', completedCallback(paymentId), TEST_KPAY_WEBHOOK_SECRET)

    const subscription = await subscriptionRow(subscriptionId)
    const periodEnd = subscription.current_period_end
    expect(periodEnd).not.toBeNull()
    // Roughly a year out, not roughly a month.
    expect(periodEnd!.getTime() - Date.now()).toBeGreaterThan(300 * 86_400_000)
  })
})

describe('POST /api/webhooks/mobile-money — failures (§10.5)', () => {
  it('records the failure without making the subscription unpaid on the first attempt', async () => {
    const { app } = buildTestApp()
    const { paymentId, subscriptionId } = await aPendingPayment({ subscriptionStatus: 'ACTIF', failedAttempts: 0 })

    const response = await signedPost(
      app,
      '/api/webhooks/mobile-money',
      completedCallback(paymentId, { event: 'payment.failed', status: 'FAILED', failureReason: 'PAYER_LIMIT_REACHED' }),
      TEST_KPAY_WEBHOOK_SECRET,
      { 'x-kpay-event': 'payment.failed' },
    )

    expect(response.statusCode).toBe(200)
    const payment = await paymentRow(paymentId)
    expect(payment.status).toBe('ECHEC')
    expect(payment.failure_code).toBe('LIMIT_EXCEEDED')
    // The provider's own wording is kept, so an unmapped code is still readable.
    expect(payment.failure_message).toBe('PAYER_LIMIT_REACHED')
    // §17.15: a failed payment has no receipt.
    expect(payment.receipt_url).toBeNull()
    expect(payment.paid_at).toBeNull()

    const subscription = await subscriptionRow(subscriptionId)
    expect(subscription.failed_attempts).toBe(1)
    expect(subscription.status).toBe('ACTIF')
  })

  // "Deux prélèvements échoués ⇒ statut IMPAYE."
  it('moves the subscription to IMPAYE on the second failure', async () => {
    const { app } = buildTestApp()
    const { paymentId, subscriptionId } = await aPendingPayment({ subscriptionStatus: 'ACTIF', failedAttempts: 1 })

    await signedPost(
      app,
      '/api/webhooks/mobile-money',
      completedCallback(paymentId, { status: 'FAILED', failureReason: 'UNSPECIFIED_FAILURE' }),
      TEST_KPAY_WEBHOOK_SECRET,
    )

    const subscription = await subscriptionRow(subscriptionId)
    expect(subscription.status).toBe('IMPAYE')
    expect(subscription.failed_attempts).toBe(2)
    // The admin's "N jours de retard" counts from here.
    expect(subscription.past_due_since).not.toBeNull()
  })

  // A subscriber who declined the push made an attempt that did not pay.
  it('counts a cancelled payment as a failed attempt', async () => {
    const { app } = buildTestApp()
    const { paymentId, subscriptionId } = await aPendingPayment({ subscriptionStatus: 'ACTIF' })

    await signedPost(
      app,
      '/api/webhooks/mobile-money',
      completedCallback(paymentId, { status: 'CANCELLED', failureReason: 'PAYMENT_NOT_APPROVED' }),
      TEST_KPAY_WEBHOOK_SECRET,
    )

    expect((await paymentRow(paymentId)).status).toBe('ECHEC')
    expect((await paymentRow(paymentId)).failure_code).toBe('CANCELLED')
    expect((await subscriptionRow(subscriptionId)).failed_attempts).toBe(1)
  })
})

describe('POST /api/webhooks/mobile-money — idempotency and inert cases', () => {
  // Every provider redelivers; KPay documents three attempts. A redelivery is normal traffic, so
  // it is accepted and changes nothing (§119).
  it('accepts a redelivered callback without settling twice', async () => {
    const { app } = buildTestApp()
    const { paymentId, subscriptionId } = await aPendingPayment()

    await signedPost(app, '/api/webhooks/mobile-money', completedCallback(paymentId), TEST_KPAY_WEBHOOK_SECRET)
    const firstPaidAt = (await paymentRow(paymentId)).paid_at

    const second = await signedPost(app, '/api/webhooks/mobile-money', completedCallback(paymentId), TEST_KPAY_WEBHOOK_SECRET)

    expect(second.statusCode).toBe(200)
    expect(second.json()).toMatchObject({ status: 'already-settled' })
    // Not re-stamped: a second settlement would recompute the period from a later instant.
    expect((await paymentRow(paymentId)).paid_at).toEqual(firstPaidAt)
    expect((await subscriptionRow(subscriptionId)).status).toBe('ACTIF')
  })

  // A failure arriving after a success must not undo the payment.
  it('does not let a late failure overturn a settled success', async () => {
    const { app } = buildTestApp()
    const { paymentId, subscriptionId } = await aPendingPayment()

    await signedPost(app, '/api/webhooks/mobile-money', completedCallback(paymentId), TEST_KPAY_WEBHOOK_SECRET)
    await signedPost(
      app,
      '/api/webhooks/mobile-money',
      completedCallback(paymentId, { status: 'FAILED', failureReason: 'UNSPECIFIED_FAILURE' }),
      TEST_KPAY_WEBHOOK_SECRET,
    )

    expect((await paymentRow(paymentId)).status).toBe('PAYE')
    expect((await subscriptionRow(subscriptionId)).status).toBe('ACTIF')
  })

  // 200, not 4xx: a provider that gets an error retries, and retrying will not make the row
  // appear. A 404 here would buy an infinite redelivery loop.
  it('accepts a signed callback for an unknown payment and changes nothing', async () => {
    const { app } = buildTestApp()

    const response = await signedPost(
      app,
      '/api/webhooks/mobile-money',
      completedCallback('11111111-1111-4111-8111-111111111111'),
      TEST_KPAY_WEBHOOK_SECRET,
    )

    expect(response.statusCode).toBe(200)
    expect(response.json()).toMatchObject({ status: 'ignored' })
  })

  // An externalId that is not a uuid must not reach the uuid cast, and must not be treated as a
  // reason to fail.
  it('ignores a callback whose externalId is not a uuid', async () => {
    const { app } = buildTestApp()

    const response = await signedPost(
      app,
      '/api/webhooks/mobile-money',
      completedCallback('ORDER-12345', { reference: null }),
      TEST_KPAY_WEBHOOK_SECRET,
    )

    expect(response.statusCode).toBe(200)
    expect(response.json()).toMatchObject({ status: 'ignored' })
  })

  // payout.* and refund.* arrive here whenever no type-specific callback URL is configured in the
  // dashboard. Acting on one would move the wrong row.
  it('ignores a payout or refund event', async () => {
    const { app } = buildTestApp()
    const { paymentId } = await aPendingPayment()

    const response = await signedPost(
      app,
      '/api/webhooks/mobile-money',
      completedCallback(paymentId, { event: 'refund.completed' }),
      TEST_KPAY_WEBHOOK_SECRET,
      { 'x-kpay-event': 'refund.completed' },
    )

    expect(response.statusCode).toBe(200)
    expect(response.json()).toMatchObject({ status: 'ignored', reason: 'not-a-payment-event' })
    expect((await paymentRow(paymentId)).status).toBe('PENDING')
  })

  // A status we do not understand leaves the payment alone rather than guessing. The body is still
  // recorded, so a shape mismatch is diagnosable from the database.
  it('leaves the payment pending on an unrecognised status, but records the body', async () => {
    const { app } = buildTestApp()
    const { paymentId } = await aPendingPayment()

    const response = await signedPost(
      app,
      '/api/webhooks/mobile-money',
      completedCallback(paymentId, { status: 'SOMETHING_NEW' }),
      TEST_KPAY_WEBHOOK_SECRET,
    )

    expect(response.statusCode).toBe(200)
    expect(response.json()).toMatchObject({ status: 'pending' })
    const payment = await paymentRow(paymentId)
    expect(payment.status).toBe('PENDING')
    expect(payment.raw_callback).not.toBeNull()
  })

  it('records the raw callback even for a payment it settles', async () => {
    const { app } = buildTestApp()
    const { paymentId } = await aPendingPayment()

    await signedPost(app, '/api/webhooks/mobile-money', completedCallback(paymentId), TEST_KPAY_WEBHOOK_SECRET)

    expect((await paymentRow(paymentId)).raw_callback).toMatchObject({ event: 'payment.completed' })
  })

  // A body that is not JSON cannot be a legitimate callback and will not become one on retry.
  it('does not fail on a body that is not JSON', async () => {
    const { app } = buildTestApp()
    const body = 'not json at all'

    const response = await app.inject({
      method: 'POST',
      url: '/api/webhooks/mobile-money',
      headers: { 'content-type': 'application/json', 'x-kpay-signature': sign(body, TEST_KPAY_WEBHOOK_SECRET) },
      payload: body,
    })

    expect(response.statusCode).toBe(200)
    expect(response.json()).toMatchObject({ status: 'ignored' })
  })
})

describe('POST /api/webhooks/whatsapp (§15)', () => {
  interface QueuedWhatsApp {
    notificationId: string
    providerRef: string
    idempotencyKey: string
  }

  async function aSentWhatsAppMessage(templateKey = 'appt_confirmed_client'): Promise<QueuedWhatsApp> {
    const db = testDb()
    const { app } = buildTestApp()
    const client = await createVerifiedClientSession(app)
    const providerRef = `wamid.${unique()}`
    const idempotencyKey = `appt:${unique()}:${templateKey}:whatsapp`

    const inserted = await db.query<{ id: string }>(
      `INSERT INTO notifications (channel, template_key, recipient_user_id, to_address, locale, payload,
                                  idempotency_key, status, provider_ref, sent_at)
       VALUES ('whatsapp', $1, $2, '+237653456789', 'fr', '{}'::jsonb, $3, 'sent', $4, now())
       RETURNING id`,
      [templateKey, client.id, idempotencyKey, providerRef],
    )
    const notificationId = inserted.rows[0]?.id
    if (!notificationId) throw new Error('notification insert returned no row')
    return { notificationId, providerRef, idempotencyKey }
  }

  function signedZindua(app: ReturnType<typeof buildTestApp>['app'], payload: unknown, secret = TEST_ZINDUA_WEBHOOK_SECRET) {
    const body = JSON.stringify(payload)
    return app.inject({
      method: 'POST',
      url: '/api/webhooks/whatsapp',
      payload: body,
      // Zindua formats the value as `sha256=…`, which the verifier accepts.
      headers: { 'content-type': 'application/json', 'x-zindua-signature': `sha256=${sign(body, secret)}` },
    })
  }

  async function notificationRow(id: string) {
    const result = await testDb().query<{ status: string; delivered_at: Date | null; error: string | null }>(
      'SELECT status, delivered_at, error FROM notifications WHERE id = $1',
      [id],
    )
    const row = result.rows[0]
    if (!row) throw new Error('notification not found')
    return row
  }

  // A forged delivery status would not move money, but it would let a stranger make the platform
  // send SMS fallbacks at our expense.
  it('refuses an unsigned callback', async () => {
    const { app } = buildTestApp()
    const { providerRef } = await aSentWhatsAppMessage()

    const response = await app.inject({
      method: 'POST',
      url: '/api/webhooks/whatsapp',
      headers: { 'content-type': 'application/json' },
      payload: JSON.stringify({ event: 'email.failed', data: { channel: 'whatsapp', messageId: providerRef } }),
    })

    expect(response.statusCode).toBe(401)
  })

  // §5.8: delivered_at is what the 120-second rule reads. Recording it is what stops the fallback
  // firing for a message that did arrive.
  it('records a delivery acknowledgement', async () => {
    const { app } = buildTestApp()
    const { notificationId, providerRef } = await aSentWhatsAppMessage()

    const response = await signedZindua(app, { event: 'email.delivered', data: { channel: 'whatsapp', messageId: providerRef } })

    expect(response.statusCode).toBe(200)
    const row = await notificationRow(notificationId)
    expect(row.delivered_at).not.toBeNull()
    expect(row.status).toBe('sent')
  })

  // SMS off (decision of 2026-12-04): the callback records the failure and arms nothing.
  it('arms no SMS fallback when SMS is turned off', async () => {
    const { app } = buildTestApp({ smsEnabled: false })
    const { notificationId, providerRef } = await aSentWhatsAppMessage()

    const response = await signedZindua(app, {
      event: 'email.failed',
      data: { channel: 'whatsapp', messageId: providerRef, reason: 'no whatsapp account' },
    })

    expect(response.statusCode).toBe(200)
    expect(response.json()).toMatchObject({ status: 'failed', fallbackQueued: false })
    expect((await notificationRow(notificationId)).status).toBe('failed')
    const fallback = await testDb().query('SELECT 1 FROM notifications WHERE fallback_of = $1', [notificationId])
    expect(fallback.rows).toHaveLength(0)
  })

  // §15: a failed status is one of the four triggers that arm the SMS fallback.
  it('arms the SMS fallback on a failed delivery', async () => {
    const { app } = buildTestApp()
    const { notificationId, providerRef } = await aSentWhatsAppMessage()

    const response = await signedZindua(app, {
      event: 'email.failed',
      data: { channel: 'whatsapp', messageId: providerRef, reason: 'no whatsapp account' },
    })

    expect(response.statusCode).toBe(200)
    expect(response.json()).toMatchObject({ status: 'failed', fallbackQueued: true })
    expect((await notificationRow(notificationId)).status).toBe('failed')

    // §15: the fallback is a separate SMS row, linked by fallback_of, keyed ':sms'.
    const fallback = await testDb().query<{ channel: string; idempotency_key: string }>(
      'SELECT channel, idempotency_key FROM notifications WHERE fallback_of = $1',
      [notificationId],
    )
    expect(fallback.rows[0]?.channel).toBe('sms')
    expect(fallback.rows[0]?.idempotency_key).toMatch(/:sms$/)
  })

  // The ':sms' key is UNIQUE, so a redelivered failure cannot queue a second SMS.
  it('does not queue a second SMS when the failure is redelivered', async () => {
    const { app } = buildTestApp()
    const { notificationId, providerRef } = await aSentWhatsAppMessage()
    const payload = { event: 'email.failed', data: { channel: 'whatsapp', messageId: providerRef } }

    await signedZindua(app, payload)
    const second = await signedZindua(app, payload)

    expect(second.statusCode).toBe(200)
    const fallbacks = await testDb().query('SELECT 1 FROM notifications WHERE fallback_of = $1', [notificationId])
    expect(fallbacks.rows).toHaveLength(1)
  })

  // Zindua sends e-mail failures through the same `email.failed` event, telling the two apart by
  // data.channel. An e-mail that bounced must not arm a WhatsApp message's SMS fallback.
  it('ignores an email failure', async () => {
    const { app } = buildTestApp()
    const { notificationId, providerRef } = await aSentWhatsAppMessage()

    const response = await signedZindua(app, { event: 'email.failed', data: { channel: 'email', messageId: providerRef } })

    expect(response.statusCode).toBe(200)
    expect(response.json()).toMatchObject({ status: 'ignored', reason: 'not-whatsapp' })
    expect((await notificationRow(notificationId)).status).toBe('sent')
  })

  // Guessing 'failed' would send an SMS for a message that may well have arrived.
  it('changes nothing on an unrecognised event', async () => {
    const { app } = buildTestApp()
    const { notificationId, providerRef } = await aSentWhatsAppMessage()

    const response = await signedZindua(app, { event: 'email.queued', data: { channel: 'whatsapp', messageId: providerRef } })

    expect(response.statusCode).toBe(200)
    expect((await notificationRow(notificationId)).status).toBe('sent')
  })

  it('accepts a callback for a message it does not have', async () => {
    const { app } = buildTestApp()

    const response = await signedZindua(app, { event: 'email.failed', data: { channel: 'whatsapp', messageId: 'wamid.unknown' } })

    expect(response.statusCode).toBe(200)
    expect(response.json()).toMatchObject({ status: 'ignored' })
  })
})

describe('POST /api/webhooks/mobile-money — the amount is checked, not trusted', () => {
  // Defence in depth: the payload is signed, so this guards the two ways the figures can still
  // diverge — a leaked webhook secret letting a token payment claim to settle a yearly plan, and
  // a provider-side error reporting a partial collection as complete.
  it('refuses a settlement for less than the amount charged', async () => {
    const { app } = buildTestApp()
    const { paymentId, subscriptionId } = await aPendingPayment()

    const response = await signedPost(
      app,
      '/api/webhooks/mobile-money',
      completedCallback(paymentId, { amount: 50 }),
      TEST_KPAY_WEBHOOK_SECRET,
    )

    expect(response.statusCode).toBe(200)
    expect(response.json()).toMatchObject({ status: 'ignored', reason: 'amount-mismatch' })
    // Left PENDING on purpose, so the reconciliation job asks KPay directly rather than this
    // being silently dropped.
    expect((await paymentRow(paymentId)).status).toBe('PENDING')
    expect((await subscriptionRow(subscriptionId)).status).not.toBe('ACTIF')
  })

  it('refuses a settlement for more than the amount charged', async () => {
    const { app } = buildTestApp()
    const { paymentId } = await aPendingPayment()

    const response = await signedPost(
      app,
      '/api/webhooks/mobile-money',
      completedCallback(paymentId, { amount: 999999 }),
      TEST_KPAY_WEBHOOK_SECRET,
    )

    expect(response.json()).toMatchObject({ reason: 'amount-mismatch' })
    expect((await paymentRow(paymentId)).status).toBe('PENDING')
  })

  // A callback that omits the amount has nothing to disagree with, so it settles normally rather
  // than being blocked by a check that cannot run.
  it('still settles when the callback carries no amount', async () => {
    const { app } = buildTestApp()
    const { paymentId } = await aPendingPayment()

    const response = await signedPost(
      app,
      '/api/webhooks/mobile-money',
      completedCallback(paymentId, { amount: null }),
      TEST_KPAY_WEBHOOK_SECRET,
    )

    expect(response.json()).toMatchObject({ status: 'paid' })
    expect((await paymentRow(paymentId)).status).toBe('PAYE')
  })

  // KPay reports the gross figure it was asked to collect alongside the net it credits after its
  // ~2% commission. Comparing against the net would reject every genuine payment.
  it('compares against the gross amount, not the net of commission', async () => {
    const { app } = buildTestApp()
    const { paymentId } = await aPendingPayment()

    const response = await signedPost(
      app,
      '/api/webhooks/mobile-money',
      completedCallback(paymentId, { amount: 5000, netAmount: 4900, feeAmount: 100 }),
      TEST_KPAY_WEBHOOK_SECRET,
    )

    expect(response.json()).toMatchObject({ status: 'paid' })
  })
})

describe('a payment settled after being written off', () => {
  // The reconciliation job gives up on a collection nobody approved after ABANDON_AFTER_HOURS and
  // records it as ECHEC. If the subscriber then approves it, KPay reports it paid against a row
  // that is no longer PENDING — money taken, nothing granted, and until now nothing said so.
  it('is reported rather than silently swallowed', async () => {
    const { app } = buildTestApp()
    const { paymentId, subscriptionId } = await aPendingPayment()
    // As the reconciliation job would leave it.
    await testDb().query("UPDATE payments SET status = 'ECHEC', failure_code = 'TIMEOUT' WHERE id = $1", [paymentId])

    const response = await signedPost(app, '/api/webhooks/mobile-money', completedCallback(paymentId), TEST_KPAY_WEBHOOK_SECRET)

    expect(response.statusCode).toBe(200)
    expect(response.json()).toMatchObject({ status: 'already-settled', reason: 'settled-after-write-off' })
    // Deliberately not auto-applied: starting a paid period hours after the fact would date it
    // wrongly, and the attempt already counted against the two-strikes rule. A human decides.
    expect((await paymentRow(paymentId)).status).toBe('ECHEC')
    expect((await subscriptionRow(subscriptionId)).status).not.toBe('ACTIF')
  })

  // An ordinary redelivery of an applied callback stays an ordinary no-op — the new branch must
  // not turn every duplicate into an alarm.
  it('does not report a plain redelivery of a successful payment', async () => {
    const { app } = buildTestApp()
    const { paymentId } = await aPendingPayment()
    await signedPost(app, '/api/webhooks/mobile-money', completedCallback(paymentId), TEST_KPAY_WEBHOOK_SECRET)

    const second = await signedPost(app, '/api/webhooks/mobile-money', completedCallback(paymentId), TEST_KPAY_WEBHOOK_SECRET)

    expect(second.json()).toEqual({ status: 'already-settled' })
  })
})

// PAYMENTS_MODE (lib/paymentsMode.ts), as a production deployment applies it. The plugin is mounted
// alone with isProduction: true, which the shared test app cannot be.
describe('POST /api/webhooks/mobile-money — payments mode in production', () => {
  async function productionApp(paymentsMode: 'live' | 'test') {
    const Fastify = (await import('fastify')).default
    const { webhookRoutes } = await import('../../src/routes/webhooks.js')
    const app = Fastify()
    await app.register(webhookRoutes, {
      prefix: '/api/webhooks',
      db: testDb(),
      kpayWebhookSecret: TEST_KPAY_WEBHOOK_SECRET,
      whatsappWebhookSecret: TEST_ZINDUA_WEBHOOK_SECRET,
      isProduction: true,
      paymentsMode,
    })
    return app
  }
  const post = (app: Awaited<ReturnType<typeof productionApp>>, payload: unknown) => {
    const body = JSON.stringify(payload)
    return app.inject({
      method: 'POST',
      url: '/api/webhooks/mobile-money',
      payload: body,
      headers: { 'content-type': 'application/json', 'x-kpay-signature': sign(body, TEST_KPAY_WEBHOOK_SECRET) },
    })
  }

  // The client's test period: a sandbox payment settles, so subscriptions can be tried end to end.
  it('settles a sandbox payment in test mode', async () => {
    const app = await productionApp('test')
    const { paymentId, subscriptionId } = await aPendingPayment({ subscriptionStatus: 'ESSAI' })
    // As /subscription/activate records it in test mode.
    await testDb().query('UPDATE payments SET is_test = true WHERE id = $1', [paymentId])

    const response = await post(app, completedCallback(paymentId, { isTest: true }))

    expect(response.json()).toMatchObject({ status: 'paid' })
    expect((await paymentRow(paymentId)).status).toBe('PAYE')
    // Marked, so going live ends it (lib/jobs/endTestPeriod.ts).
    const marked = await testDb().query<{ granted_by_test: boolean }>('SELECT granted_by_test FROM subscriptions WHERE id = $1', [subscriptionId])
    expect(marked.rows[0]?.granted_by_test).toBe(true)
  })

  // A real payment must not settle a test-period subscription: the mode settles its own kind only.
  it.each([
    ['a live payment in test mode', 'test' as const, { isTest: false }, 'live-event'],
    ['an unmarked payment in test mode', 'test' as const, {}, 'live-event'],
    ['a sandbox payment in live mode', 'live' as const, { isTest: true }, 'test-event'],
  ])('refuses %s, and settles nothing', async (_label, mode, marker, reason) => {
    const app = await productionApp(mode)
    const { paymentId } = await aPendingPayment({ subscriptionStatus: 'ESSAI' })

    const response = await post(app, completedCallback(paymentId, marker))

    expect(response.json()).toEqual({ status: 'ignored', reason })
    expect((await paymentRow(paymentId)).status).toBe('PENDING')
  })
})

/**
 * Idempotency and atomicity of the two functions that settle a payment (§10.5).
 *
 * Both the signed webhook and the reconciliation job call these, so every case here is a race
 * that really happens in production rather than a hypothetical: a provider redelivers a callback
 * while the job is mid-pass, and both arrive at the same row.
 */
import { describe, expect, it } from 'vitest'
import { applyPaymentFailure, applyPaymentSuccess, loadSettleablePayment } from '../../src/lib/paymentsStore.js'
import { createTestBusiness, unique } from '../helpers/fixtures.js'
import { testDb } from '../helpers/testDb.js'

async function aPendingPayment(opts: { plan?: 'monthly' | 'yearly'; status?: string; failedAttempts?: number } = {}) {
  const db = testDb()
  const { businessId } = await createTestBusiness({ subscriptionStatus: (opts.status as 'ESSAI') ?? 'ESSAI' })
  const subscription = await db.query<{ id: string }>(
    `UPDATE subscriptions SET plan = $1, amount_xaf = 5000, failed_attempts = $2 WHERE business_id = $3 RETURNING id`,
    [opts.plan ?? 'monthly', opts.failedAttempts ?? 0, businessId],
  )
  const subscriptionId = subscription.rows[0]!.id

  const payment = await db.query<{ id: string }>(
    `INSERT INTO payments (subscription_id, business_id, provider, amount_xaf, period_label, status, idempotency_key)
     VALUES ($1, $2, 'kpay', 5000, 'test', 'PENDING', $3)
     RETURNING id`,
    [subscriptionId, businessId, unique()],
  )
  const paymentId = payment.rows[0]!.id
  const settleable = await loadSettleablePayment(db, paymentId, null)
  return { paymentId, subscriptionId, businessId, settleable: settleable! }
}

async function paymentStatus(id: string) {
  const r = await testDb().query<{ status: string }>('SELECT status FROM payments WHERE id = $1', [id])
  return r.rows[0]?.status
}

async function subscriptionRow(id: string) {
  const r = await testDb().query<{ status: string; failed_attempts: number; past_due_since: Date | null; current_period_end: Date | null }>(
    'SELECT status, failed_attempts, past_due_since, current_period_end FROM subscriptions WHERE id = $1',
    [id],
  )
  return r.rows[0]!
}

describe('applyPaymentSuccess', () => {
  it('settles the payment and activates the subscription', async () => {
    const { paymentId, subscriptionId, settleable } = await aPendingPayment()

    expect(await applyPaymentSuccess(testDb(), settleable)).toBe(true)

    expect(await paymentStatus(paymentId)).toBe('PAYE')
    const subscription = await subscriptionRow(subscriptionId)
    expect(subscription.status).toBe('ACTIF')
    expect(subscription.current_period_end).not.toBeNull()
  })

  /**
   * The defect this guards. The two writes used to be separate statements: a crash between them
   * left the payment PAYE and the subscription untouched, and nothing repaired it — the webhook
   * would answer "already-settled" and the reconciliation job only looks at PENDING rows. The
   * business would have paid and received nothing.
   *
   * One statement cannot half-apply, so asserting that a settled payment always has an activated
   * subscription is now a property of the schema rather than of the caller's luck.
   */
  it('never leaves a paid payment next to an inactive subscription', async () => {
    const { paymentId, subscriptionId, settleable } = await aPendingPayment()

    await applyPaymentSuccess(testDb(), settleable)

    const [status, subscription] = [await paymentStatus(paymentId), await subscriptionRow(subscriptionId)]
    expect([status, subscription.status]).toEqual(['PAYE', 'ACTIF'])
  })

  // Every provider redelivers; KPay documents three attempts. The second call must change nothing.
  it('is a no-op the second time', async () => {
    const { paymentId, settleable } = await aPendingPayment()
    await applyPaymentSuccess(testDb(), settleable)
    const firstPaidAt = (await testDb().query<{ paid_at: Date }>('SELECT paid_at FROM payments WHERE id = $1', [paymentId])).rows[0]!.paid_at

    expect(await applyPaymentSuccess(testDb(), settleable)).toBe(false)

    const after = (await testDb().query<{ paid_at: Date }>('SELECT paid_at FROM payments WHERE id = $1', [paymentId])).rows[0]!.paid_at
    // Not re-stamped: a second settlement would recompute the paid period from a later instant.
    expect(after).toEqual(firstPaidAt)
  })

  // The real race: the webhook and the reconciliation job reaching the same row together. Exactly
  // one must win, and the loser must not undo or duplicate anything.
  it('lets exactly one of two concurrent settlers win', async () => {
    const { subscriptionId, settleable } = await aPendingPayment()

    const results = await Promise.all([applyPaymentSuccess(testDb(), settleable), applyPaymentSuccess(testDb(), settleable)])

    expect(results.filter(Boolean)).toHaveLength(1)
    expect((await subscriptionRow(subscriptionId)).status).toBe('ACTIF')
  })

  // §10.5: a success from IMPAYE restores ACTIF and clears the arrears, so a business that pays
  // late is not left showing as overdue.
  it('clears the arrears when paying from IMPAYE', async () => {
    const { subscriptionId, settleable } = await aPendingPayment({ status: 'IMPAYE', failedAttempts: 2 })
    await testDb().query('UPDATE subscriptions SET past_due_since = current_date - 3 WHERE id = $1', [subscriptionId])

    await applyPaymentSuccess(testDb(), settleable)

    const subscription = await subscriptionRow(subscriptionId)
    expect(subscription.status).toBe('ACTIF')
    expect(subscription.failed_attempts).toBe(0)
    expect(subscription.past_due_since).toBeNull()
  })
})

describe('applyPaymentFailure', () => {
  it('records the failure and counts the attempt', async () => {
    const { paymentId, subscriptionId, settleable } = await aPendingPayment({ status: 'ACTIF' })

    expect(await applyPaymentFailure(testDb(), settleable, { code: 'INSUFFICIENT_FUNDS' })).toBe(true)

    expect(await paymentStatus(paymentId)).toBe('ECHEC')
    const subscription = await subscriptionRow(subscriptionId)
    expect(subscription.failed_attempts).toBe(1)
    // One failure is not yet unpaid: the business is still inside the period it paid for.
    expect(subscription.status).toBe('ACTIF')
  })

  it('moves to IMPAYE on the second attempt and stamps the arrears', async () => {
    const { subscriptionId, settleable } = await aPendingPayment({ status: 'ACTIF', failedAttempts: 1 })

    await applyPaymentFailure(testDb(), settleable, { code: 'TIMEOUT' })

    const subscription = await subscriptionRow(subscriptionId)
    expect(subscription.status).toBe('IMPAYE')
    expect(subscription.failed_attempts).toBe(2)
    expect(subscription.past_due_since).not.toBeNull()
  })

  it('is a no-op the second time', async () => {
    const { settleable } = await aPendingPayment({ status: 'ACTIF' })
    await applyPaymentFailure(testDb(), settleable, { code: 'TIMEOUT' })

    expect(await applyPaymentFailure(testDb(), settleable, { code: 'TIMEOUT' })).toBe(false)
  })

  /**
   * The counter was read and written back in two steps, so two failures arriving together both
   * read the same value and both wrote the same one — one strike silently lost, and IMPAYE
   * postponed. The write is now guarded on the value that was read, and a loser re-reads.
   *
   * Driven through two different payments because a single payment can only fail once; what is
   * being tested is the counter, not the payment row.
   */
  it('does not lose a strike when two failures land together', async () => {
    const first = await aPendingPayment({ status: 'ACTIF' })
    // A second pending payment on the same subscription.
    const second = await testDb().query<{ id: string }>(
      `INSERT INTO payments (subscription_id, business_id, provider, amount_xaf, period_label, status, idempotency_key)
       VALUES ($1, $2, 'kpay', 5000, 'test', 'PENDING', $3)
       RETURNING id`,
      [first.subscriptionId, first.businessId, unique()],
    )
    const secondSettleable = (await loadSettleablePayment(testDb(), second.rows[0]!.id, null))!

    await Promise.all([
      applyPaymentFailure(testDb(), first.settleable, { code: 'TIMEOUT' }),
      applyPaymentFailure(testDb(), secondSettleable, { code: 'TIMEOUT' }),
    ])

    const subscription = await subscriptionRow(first.subscriptionId)
    // Both attempts counted, so the two-strikes rule fires when it should.
    expect(subscription.failed_attempts).toBe(2)
    expect(subscription.status).toBe('IMPAYE')
  })

  // §17.15: a failed payment has no receipt, and the column is nulled rather than left alone so a
  // row can never keep one it is not entitled to.
  it('leaves no receipt on a failed payment', async () => {
    const { paymentId, settleable } = await aPendingPayment()

    await applyPaymentFailure(testDb(), settleable, { code: 'TIMEOUT' })

    const r = await testDb().query<{ receipt_url: string | null; paid_at: Date | null }>(
      'SELECT receipt_url, paid_at FROM payments WHERE id = $1',
      [paymentId],
    )
    expect(r.rows[0]?.receipt_url).toBeNull()
    expect(r.rows[0]?.paid_at).toBeNull()
  })

  /**
   * §10.5's counter is evidence that a subscriber cannot pay: two failed debits make the
   * subscription IMPAYE, and the message it produces says so in as many words. A push nobody ever
   * approved is not a debit — no account was asked for the money and none refused — so recording
   * it as one would both be untrue and bring the dunning forward on evidence that does not exist.
   *
   * The row still has to leave PENDING: it will never settle, and §10.5 allows only one
   * collection in flight, so leaving it would block the retry it is supposed to enable.
   */
  it('records an abandoned push without counting it as a failed debit', async () => {
    const { paymentId, subscriptionId, settleable } = await aPendingPayment({ status: 'ACTIF' })

    expect(await applyPaymentFailure(testDb(), settleable, { code: 'TIMEOUT', countsAsAttempt: false })).toBe(true)

    expect(await paymentStatus(paymentId)).toBe('ECHEC')
    const subscription = await subscriptionRow(subscriptionId)
    expect(subscription.failed_attempts).toBe(0)
    expect(subscription.status).toBe('ACTIF')
  })

  // A failure KPay itself reports is a debit that was attempted and declined, and still counts.
  it('still counts a failure the provider reported', async () => {
    const { subscriptionId, settleable } = await aPendingPayment({ status: 'ACTIF', failedAttempts: 1 })

    await applyPaymentFailure(testDb(), settleable, { code: 'INSUFFICIENT_FUNDS' })

    const subscription = await subscriptionRow(subscriptionId)
    expect(subscription.failed_attempts).toBe(2)
    expect(subscription.status).toBe('IMPAYE')
  })

  // A failure arriving after a success must not undo the payment.
  it('cannot overturn a settled success', async () => {
    const { paymentId, subscriptionId, settleable } = await aPendingPayment()
    await applyPaymentSuccess(testDb(), settleable)

    expect(await applyPaymentFailure(testDb(), settleable, { code: 'TIMEOUT' })).toBe(false)

    expect(await paymentStatus(paymentId)).toBe('PAYE')
    expect((await subscriptionRow(subscriptionId)).status).toBe('ACTIF')
  })
})

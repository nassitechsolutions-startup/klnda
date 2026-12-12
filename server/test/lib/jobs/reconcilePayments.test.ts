import { describe, expect, it } from 'vitest'
import {
  ABANDON_AFTER_HOURS,
  RECONCILE_AFTER_SECONDS,
  reconcilePendingPayments,
} from '../../../src/lib/jobs/reconcilePayments.js'
import { PaymentGatewayError, type PaymentGateway, type PaymentSnapshot } from '../../../src/lib/providers/paymentGateway.js'
import { createTestBusiness, unique } from '../../helpers/fixtures.js'
import { testDb } from '../../helpers/testDb.js'

/**
 * A gateway that answers from a map, so the job can be driven through every branch without a
 * network. It also records what it was asked, which is how the "asks by reference" test works.
 */
function fakeGateway(answers: Record<string, PaymentSnapshot | null>, opts: { throwFor?: string } = {}) {
  const asked: string[] = []
  const gateway: PaymentGateway = {
    name: 'saspay',
    async getPayment(idOrReference) {
      asked.push(idOrReference)
      if (opts.throwFor === idOrReference) throw new PaymentGatewayError('SasPay is unreachable')
      return answers[idOrReference] ?? null
    },
    async initiateCollection() {
      throw new Error('reconciliation must never initiate a collection')
    },
    async operatorOf() {
      return null
    },
  }
  return { gateway, asked }
}

function snapshot(overrides: Partial<PaymentSnapshot> = {}): PaymentSnapshot {
  return {
    providerRef: '7c1a0000-0000-4000-8000-000000000001',
    status: 'pending',
    netAmountXaf: null,
    feeAmountXaf: null,
    msisdn: null,
    failureCode: null,
    failureMessage: null,
    requestedAmountXaf: 5000,
    currency: 'XAF',
    ...overrides,
  }
}

/** A PENDING SasPay payment whose attempt is `ageSeconds` old. */
async function aPendingPayment(opts: { ageSeconds: number; providerRef?: string | null; failedAttempts?: number; provider?: string }) {
  const db = testDb()
  const { businessId } = await createTestBusiness({ subscriptionStatus: 'ESSAI' })
  const subscription = await db.query<{ id: string }>(
    `UPDATE subscriptions SET plan = 'monthly', amount_xaf = 5000, failed_attempts = $1 WHERE business_id = $2 RETURNING id`,
    [opts.failedAttempts ?? 0, businessId],
  )
  const subscriptionId = subscription.rows[0]?.id
  if (!subscriptionId) throw new Error('subscription update returned no row')

  const providerRef = opts.providerRef === undefined ? crypto.randomUUID() : opts.providerRef
  const payment = await db.query<{ id: string }>(
    `INSERT INTO payments (subscription_id, business_id, provider, provider_ref, amount_xaf, period_label,
                           status, idempotency_key, attempted_at)
     VALUES ($1, $2, $6, $3, 5000, 'test', 'PENDING', $4, now() - ($5 || ' seconds')::interval)
     RETURNING id`,
    [subscriptionId, businessId, providerRef, unique(), String(opts.ageSeconds), opts.provider ?? 'saspay'],
  )
  const paymentId = payment.rows[0]?.id
  if (!paymentId) throw new Error('payment insert returned no row')
  return { paymentId, subscriptionId, providerRef }
}

async function statusOf(paymentId: string) {
  const result = await testDb().query<{ status: string; failure_code: string | null; receipt_url: string | null }>(
    'SELECT status, failure_code, receipt_url FROM payments WHERE id = $1',
    [paymentId],
  )
  const row = result.rows[0]
  if (!row) throw new Error('payment not found')
  return row
}

async function subscriptionStatusOf(subscriptionId: string) {
  const result = await testDb().query<{ status: string; failed_attempts: number }>(
    'SELECT status, failed_attempts FROM subscriptions WHERE id = $1',
    [subscriptionId],
  )
  const row = result.rows[0]
  if (!row) throw new Error('subscription not found')
  return row
}

describe('reconcilePendingPayments (§10.5)', () => {
  // A payer approves within a minute or two and the webhook follows within seconds, so a young
  // payment is simply still in flight. Asking earlier means asking about payments that are
  // about to answer on their own.
  it('leaves a payment younger than the delay alone', async () => {
    const { paymentId, providerRef } = await aPendingPayment({ ageSeconds: 10 })
    const { gateway, asked } = fakeGateway({})

    const result = await reconcilePendingPayments({ db: testDb(), gateway })

    expect(asked).not.toContain(providerRef)
    expect((await statusOf(paymentId)).status).toBe('PENDING')
    expect(result.name).toBe('reconcilePendingPayments')
  })

  // provider_ref is SasPay's own id for the transaction, what its verify endpoint takes.
  it('asks by SasPay id when the row has one', async () => {
    const { providerRef } = await aPendingPayment({ ageSeconds: RECONCILE_AFTER_SECONDS + 60 })
    const { gateway, asked } = fakeGateway({ [providerRef!]: snapshot() })

    await reconcilePendingPayments({ db: testDb(), gateway })

    expect(asked).toContain(providerRef)
  })

  // The init call can fail after the row exists. SasPay does not know our id, so this asks, gets no
  // answer, and the row is abandoned once old enough (see below).
  it('falls back to our own id when no SasPay id was recorded', async () => {
    const { paymentId } = await aPendingPayment({ ageSeconds: RECONCILE_AFTER_SECONDS + 60, providerRef: null })
    const { gateway, asked } = fakeGateway({ [paymentId]: snapshot() })

    await reconcilePendingPayments({ db: testDb(), gateway })

    expect(asked).toContain(paymentId)
  })

  // The case the webhook cannot cover on its own: it settles the normal path, this settles the
  // one whose callback never arrived.
  it('settles a payment SasPay reports as completed', async () => {
    const { paymentId, subscriptionId, providerRef } = await aPendingPayment({ ageSeconds: RECONCILE_AFTER_SECONDS + 60 })
    const { gateway } = fakeGateway({ [providerRef!]: snapshot({ status: 'paid', msisdn: '237653456789' }) })

    const result = await reconcilePendingPayments({ db: testDb(), gateway })

    expect(result.paid).toBe(1)
    const payment = await statusOf(paymentId)
    expect(payment.status).toBe('PAYE')
    expect(payment.receipt_url).toBe(`/api/pro/payments/${paymentId}/receipt`)
    expect((await subscriptionStatusOf(subscriptionId)).status).toBe('ACTIF')
  })

  // SasPay: the same amount rule as its webhook. A paid status for the wrong figure grants nothing.
  it('settles a SasPay payment only when SasPay reports the full price in XAF', async () => {
    const right = await aPendingPayment({ ageSeconds: RECONCILE_AFTER_SECONDS + 60, provider: 'saspay', providerRef: crypto.randomUUID() })
    const wrong = await aPendingPayment({ ageSeconds: RECONCILE_AFTER_SECONDS + 60, provider: 'saspay', providerRef: crypto.randomUUID() })
    const oldProviderRow = await aPendingPayment({ ageSeconds: RECONCILE_AFTER_SECONDS + 60, provider: 'kpay' })
    const { gateway, asked } = fakeGateway({
      [right.providerRef!]: snapshot({ providerRef: right.providerRef, status: 'paid', requestedAmountXaf: 5000, currency: 'XAF' }),
      [wrong.providerRef!]: snapshot({ providerRef: wrong.providerRef, status: 'paid', requestedAmountXaf: 100, currency: 'XAF' }),
    })

    await reconcilePendingPayments({ db: testDb(), gateway, batchSize: 500 })

    expect((await statusOf(right.paymentId)).status).toBe('PAYE')
    expect((await statusOf(wrong.paymentId)).status).toBe('PENDING')
    // A row of the retired provider is never sent to SasPay.
    expect(asked).not.toContain(oldProviderRow.providerRef)
    expect((await statusOf(oldProviderRow.paymentId)).status).toBe('PENDING')
  })

  it('records a failure SasPay reports, and counts the attempt', async () => {
    const { paymentId, subscriptionId, providerRef } = await aPendingPayment({ ageSeconds: RECONCILE_AFTER_SECONDS + 60 })
    const { gateway } = fakeGateway({
      [providerRef!]: snapshot({ status: 'failed', failureCode: 'INSUFFICIENT_FUNDS', failureMessage: 'low balance' }),
    })

    const result = await reconcilePendingPayments({ db: testDb(), gateway })

    expect(result.failed).toBe(1)
    const payment = await statusOf(paymentId)
    expect(payment.status).toBe('ECHEC')
    expect(payment.failure_code).toBe('INSUFFICIENT_FUNDS')
    // §17.15: a failed payment has no receipt.
    expect(payment.receipt_url).toBeNull()
    expect((await subscriptionStatusOf(subscriptionId)).failed_attempts).toBe(1)
  })

  // Still pending at SasPay, and not yet old enough to give up on. Counted, not touched.
  it('leaves a still-pending payment pending', async () => {
    const { paymentId, providerRef } = await aPendingPayment({ ageSeconds: RECONCILE_AFTER_SECONDS + 60 })
    const { gateway } = fakeGateway({ [providerRef!]: snapshot({ status: 'pending' }) })

    const result = await reconcilePendingPayments({ db: testDb(), gateway })

    expect(result.stillPending).toBe(1)
    expect((await statusOf(paymentId)).status).toBe('PENDING')
  })

  // The reason this job is not optional: a collection nobody approves stays
  // pending and sends no webhook at all. Without this the row would sit PENDING forever, and
  // §10.5 allows only one collection in flight, so the business could never try again.
  it('gives up on a payment nobody ever approved', async () => {
    const { paymentId, subscriptionId, providerRef } = await aPendingPayment({
      ageSeconds: ABANDON_AFTER_HOURS * 3600 + 600,
    })
    const { gateway } = fakeGateway({ [providerRef!]: snapshot({ status: 'pending' }) })

    const result = await reconcilePendingPayments({ db: testDb(), gateway })

    expect(result.abandoned).toBe(1)
    const payment = await statusOf(paymentId)
    expect(payment.status).toBe('ECHEC')
    expect(payment.failure_code).toBe('TIMEOUT')
    /**
     * Not counted as one of §10.5's two failed debits. The counter is evidence that a subscriber
     * cannot pay — "Deux prélèvements Mobile Money ont échoué" is the message two strikes produce
     * — and a push nobody ever approved was never put to an account, so nothing refused it.
     * Counting it would bring forward the unpaid state on evidence that does not exist.
     *
     * The row still becomes ECHEC, which is what frees the business to try again.
     */
    expect((await subscriptionStatusOf(subscriptionId)).failed_attempts).toBe(0)
  })

  // SasPay has no such transaction: the init call probably failed before creating one. Only given up
  // on once the row is old, so a transient lookup failure is not mistaken for a missing payment.
  it('waits before writing off a payment SasPay has never heard of', async () => {
    const young = await aPendingPayment({ ageSeconds: RECONCILE_AFTER_SECONDS + 60 })
    const { gateway } = fakeGateway({})

    const result = await reconcilePendingPayments({ db: testDb(), gateway })

    expect(result.stillPending).toBe(1)
    expect((await statusOf(young.paymentId)).status).toBe('PENDING')
  })

  it('writes off an old payment SasPay has never heard of', async () => {
    const old = await aPendingPayment({ ageSeconds: ABANDON_AFTER_HOURS * 3600 + 600 })
    const { gateway } = fakeGateway({})

    const result = await reconcilePendingPayments({ db: testDb(), gateway })

    expect(result.abandoned).toBe(1)
    expect((await statusOf(old.paymentId)).status).toBe('ECHEC')
  })

  // Without SasPay's id the row cannot be asked about: SasPay may hold a payment we never learned
  // of. Writing it off is right, but silently is not: a human must look for it.
  it('raises an error-level alert when it writes off a payment whose SasPay id never arrived', async () => {
    const lost = await aPendingPayment({ ageSeconds: ABANDON_AFTER_HOURS * 3600 + 600, providerRef: null })
    const known = await aPendingPayment({ ageSeconds: ABANDON_AFTER_HOURS * 3600 + 600 })
    const { gateway } = fakeGateway({})
    const errors: Record<string, unknown>[] = []
    const logger = { info: () => {}, warn: () => {}, error: (details: Record<string, unknown>) => { errors.push(details) } }

    const result = await reconcilePendingPayments({ db: testDb(), gateway, logger })

    expect(result.abandoned).toBe(2)
    expect(errors.map((e) => e.paymentId)).toEqual([lost.paymentId])
    expect(errors.map((e) => e.paymentId)).not.toContain(known.paymentId)
  })

  // One unreachable provider must not stop the batch, and must not settle anything: the payment
  // stays PENDING and is looked at again next pass.
  it('keeps going when the gateway throws, without settling the payment', async () => {
    const broken = await aPendingPayment({ ageSeconds: RECONCILE_AFTER_SECONDS + 60 })
    const { gateway } = fakeGateway({}, { throwFor: broken.providerRef! })

    const result = await reconcilePendingPayments({ db: testDb(), gateway })

    expect(result.errors).toBe(1)
    expect(result.abandoned).toBe(0)
    expect((await statusOf(broken.paymentId)).status).toBe('PENDING')
  })

  // §17 #43: a new attempt comes from the business or an admin, never from a silent loop. The fake
  // throws if initiateCollection is ever called, so this passing is the assertion.
  it('never initiates a collection of its own', async () => {
    const { providerRef } = await aPendingPayment({ ageSeconds: RECONCILE_AFTER_SECONDS + 60 })
    const { gateway } = fakeGateway({ [providerRef!]: snapshot({ status: 'failed', failureCode: 'TIMEOUT' }) })

    await expect(reconcilePendingPayments({ db: testDb(), gateway })).resolves.toBeDefined()
  })

  // Bounded so one pass cannot make hundreds of provider calls.
  it('respects the batch size', async () => {
    const first = await aPendingPayment({ ageSeconds: RECONCILE_AFTER_SECONDS + 120 })
    await aPendingPayment({ ageSeconds: RECONCILE_AFTER_SECONDS + 60 })
    const { gateway, asked } = fakeGateway({ [first.providerRef!]: snapshot() })

    const result = await reconcilePendingPayments({ db: testDb(), gateway, batchSize: 1 })

    expect(result.checked).toBe(1)
    // Oldest first, so nothing is starved by a steady arrival of newer payments.
    expect(asked).toEqual([first.providerRef])
  })

  // A settled payment is never revisited: it is not PENDING any more.
  it('ignores payments that are already settled', async () => {
    const { paymentId, providerRef } = await aPendingPayment({ ageSeconds: RECONCILE_AFTER_SECONDS + 60 })
    await testDb().query("UPDATE payments SET status = 'PAYE', paid_at = now() WHERE id = $1", [paymentId])
    const { gateway, asked } = fakeGateway({ [providerRef!]: snapshot({ status: 'failed' }) })

    await reconcilePendingPayments({ db: testDb(), gateway })

    expect(asked).not.toContain(providerRef)
    expect((await statusOf(paymentId)).status).toBe('PAYE')
  })
})

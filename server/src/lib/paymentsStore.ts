/**
 * Writing the outcome of a Mobile Money collection (klnda-spec.md §10.5).
 *
 * Shared by the two things that can settle a payment: the signed webhook (routes/webhooks.ts) and
 * the reconciliation job that polls KPay until that webhook is live (lib/jobs/reconcilePayments.ts).
 * They are deliberately not allowed their own copies — two implementations of "a payment
 * succeeded" would eventually disagree about one of the fields, and the one they disagreed about
 * would be the one that decides whether a business can take bookings.
 *
 * Every write is conditional on the row still being PENDING, so whichever of the two gets there
 * first wins and the other is a no-op. That is the idempotency §119 requires, enforced in SQL
 * rather than by checking first and writing after — which would race.
 */
import type { Queryable } from '../db.js'
import { normalizeFailureCode, outcomeOfFailure, outcomeOfSuccess, receiptUrlFor, type PaymentStatus, type SubscriptionStatus } from './payments.js'
import { notifyPaymentFailed, notifyPaymentReceipt } from './notifications/businessNotices.js'

export interface SettleablePayment {
  id: string
  subscription_id: string
  business_id: string
  status: PaymentStatus
  amount_xaf: number
  /** The subscription's plan: a payment row does not carry one, and it sets the period length. */
  plan: 'trial' | 'monthly' | 'yearly'
  provider_ref: string | null
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** Guards the uuid cast below: an externalId that is not a uuid must not reach it. */
export function asUuid(value: string | null | undefined): string | null {
  return value && UUID_RE.test(value) ? value : null
}

/**
 * Finds a payment by our own id (what KPay echoes back as `externalId`) or by KPay's reference.
 *
 * Both, because a callback may carry only one of them and because the reconciliation job starts
 * from the row it already has.
 */
export async function loadSettleablePayment(
  db: Queryable,
  externalId: string | null,
  providerRef: string | null,
): Promise<SettleablePayment | null> {
  const result = await db.query<SettleablePayment>(
    `SELECT p.id, p.subscription_id, p.business_id, p.status, p.amount_xaf, p.provider_ref, s.plan
       FROM payments p
       JOIN subscriptions s ON s.id = p.subscription_id
      WHERE ($1::uuid IS NOT NULL AND p.id = $1::uuid)
         OR ($2::text IS NOT NULL AND p.provider_ref = $2)
      LIMIT 1`,
    [asUuid(externalId), providerRef],
  )
  return result.rows[0] ?? null
}

/** Optional, so a test can settle a payment without reaching the notification matrix. */
interface NoticeLogger {
  warn: (details: Record<string, unknown>, message: string) => void
}

export interface SuccessDetails {
  msisdn?: string | null
  providerRef?: string | null
  netAmountXaf?: number | null
  feeAmountXaf?: number | null
}

/**
 * §10.5: a successful collection makes the subscription ACTIF, resets failed_attempts and
 * recomputes next_due_on — from IMPAYE and COUPE as much as from a trial.
 *
 * Returns false when the row was no longer PENDING, which is how the caller learns it lost the
 * race to the other settler and should report "already settled" rather than success.
 */
export async function applyPaymentSuccess(
  db: Queryable,
  payment: SettleablePayment,
  details: SuccessDetails = {},
  logger?: NoticeLogger,
): Promise<boolean> {
  // A 'trial' plan has no monthly/yearly period to buy, which can only mean the plan was not set
  // before the collection. Defaulting to monthly is the conservative reading: it grants the
  // shorter period, so a mistake here under-credits rather than giving away a year.
  const plan = payment.plan === 'yearly' ? 'yearly' : 'monthly'
  const paidAt = new Date()
  const outcome = outcomeOfSuccess(plan, paidAt)

  // Both writes in ONE statement, which Postgres runs in a single implicit transaction.
  //
  // They used to be two. The conditional WHERE made each one idempotent on its own, but nothing
  // made the pair atomic: a crash between them left the payment PAYE and the subscription
  // untouched, and nothing would ever repair it — the webhook would answer "already-settled" and
  // the reconciliation job only looks at PENDING rows. The business would have paid and received
  // nothing.
  //
  // A BEGIN/COMMIT here would have been the obvious fix and is the wrong one: the test suite
  // isolates each case inside a savepoint, so a COMMIT would commit *its* transaction and destroy
  // that isolation. A CTE needs no transaction management and cannot be forgotten by a caller.
  //
  // The subscription update is driven by the rows the first one returned, so it runs only if the
  // payment really moved from PENDING — losing the race means `paid` is empty and nothing else
  // happens.
  const updated = await db.query<{ settled: string }>(
    `WITH paid AS (
       UPDATE payments
          SET status = 'PAYE', paid_at = $1, receipt_url = $2,
              msisdn = COALESCE($3, msisdn),
              provider_ref = COALESCE(provider_ref, $4),
              net_amount_xaf = $11, fee_amount_xaf = $12,
              failure_code = NULL, failure_message = NULL
        WHERE id = $5 AND status = 'PENDING'
        RETURNING subscription_id, is_test
     ), activated AS (
       UPDATE subscriptions
          SET status = 'ACTIF', plan = $6, amount_xaf = $7,
              -- A sandbox payment grants a test period only, ended when payments go live
              -- (lib/paymentsMode.ts endTestPeriodSubscriptions); a real one clears the mark.
              granted_by_test = (SELECT is_test FROM paid LIMIT 1),
              current_period_start = $8, current_period_end = $9, next_due_on = $10,
              failed_attempts = 0, past_due_since = NULL, cut_off_at = NULL,
              cancel_requested_at = NULL, access_ends_at = NULL, updated_at = now()
        WHERE id IN (SELECT subscription_id FROM paid)
        RETURNING id
     )
     SELECT count(*)::text AS settled FROM paid`,
    [
      paidAt,
      receiptUrlFor(payment.id, 'PAYE'),
      details.msisdn ?? null,
      details.providerRef ?? null,
      payment.id,
      plan,
      payment.amount_xaf,
      outcome.periodStart,
      outcome.periodEnd,
      outcome.nextDueOn.toISOString().slice(0, 10),
      details.netAmountXaf ?? null,
      details.feeAmountXaf ?? null,
    ],
  )

  // Lost the race: the other settler already moved this row, and its own statement applied the
  // subscription change. Doing it again would recompute the period from a later instant.
  if (Number(updated.rows[0]?.settled ?? '0') === 0) return false

  // §15: the receipt. Queued here rather than in the webhook so the reconciliation job sends it
  // too — otherwise a payment settled by the job would silently have no receipt e-mail. Keyed on
  // the payment, so whichever settler wins the race, exactly one goes out.
  const periodLabelRow = await db.query<{ period_label: string }>('SELECT period_label FROM payments WHERE id = $1', [payment.id])
  await notifyPaymentReceipt(
    db,
    payment.business_id,
    payment.id,
    { amountXaf: payment.amount_xaf, periodLabel: periodLabelRow.rows[0]?.period_label ?? '' },
    logger,
  )

  return true
}

/**
 * §10.5: a failed collection increments failed_attempts, and the second one makes the subscription
 * IMPAYE. No automatic retry is scheduled — §17 #43 is explicit that the next attempt comes from
 * the business or from an admin, never from a silent loop.
 *
 * Unlike the success path, the payment row and the counter are not written in one statement: the
 * two-strikes rule needs the current counter before it can decide, and expressing that rule a
 * second time in SQL would be worse than the window it closes. The residual risk is bounded and
 * small — a crash between the two writes records the failed payment without counting the attempt,
 * so the business gets one more try before IMPAYE. Under-counting a strike is a mistake in the
 * customer's favour; the success path's equivalent window was not, which is why that one is a CTE.
 */
export async function applyPaymentFailure(
  db: Queryable,
  payment: SettleablePayment,
  failure: { code?: string | null; message?: string | null; msisdn?: string | null; countsAsAttempt?: boolean },
  logger?: NoticeLogger,
): Promise<boolean> {
  const updated = await db.query(
    `UPDATE payments
        SET status = 'ECHEC', failure_code = $1, failure_message = $2,
            msisdn = COALESCE($3, msisdn), paid_at = NULL, receipt_url = NULL
      WHERE id = $4 AND status = 'PENDING'`,
    // §17.15: a failed payment has no receipt. receipt_url is explicitly nulled rather than left
    // alone, so a row can never keep a receipt it is not entitled to.
    [failure.code ?? normalizeFailureCode(failure.message), failure.message ?? null, failure.msisdn ?? null, payment.id],
  )
  if ((updated.rowCount ?? 0) === 0) return false

  /**
   * Not every failed row is a failed debit.
   *
   * §10.5's counter exists to detect a subscriber who cannot pay: "Deux prélèvements Mobile Money
   * ont échoué" is the message it produces, and two strikes make the subscription IMPAYE. A push
   * the subscriber never approved was never a debit — nothing was presented to an account and
   * nothing was refused — so counting it would both say something untrue and bring forward a
   * dunning state on evidence that does not exist. The row still becomes ECHEC, because it will
   * never settle and the business has to be free to try again.
   *
   * This is only safe because access no longer depends on the counter: a period that runs out
   * takes the subscription to IMPAYE on its own date (jobs/runJobs.ts), and lib/entitlement.ts
   * reads the dates rather than the status. Before that, declining to count an abandonment would
   * have widened the one road that ever led to a cut.
   */
  if (failure.countsAsAttempt === false) return true

  // Read, decide, write — with the write guarded on the value that was read.
  //
  // The decision lives in outcomeOfFailure (§10.5's two-strikes rule, unit-tested) rather than in
  // SQL, so it is expressed once. But reading a counter and writing it back is a race: two
  // failures arriving together would both read 1 and both write 2, losing an attempt and
  // postponing IMPAYE. The `failed_attempts = $5` guard makes the write a compare-and-set, and a
  // lost round simply reads the new value and decides again.
  //
  // Three attempts is not a timeout in disguise: a subscription has at most two settlers racing
  // (the webhook and the reconciliation job), so a third round means something else is wrong and
  // looping harder would not fix it.
  for (let attempt = 0; attempt < 3; attempt++) {
    const subscriptionResult = await db.query<{ id: string; status: SubscriptionStatus; failed_attempts: number }>(
      'SELECT id, status, failed_attempts FROM subscriptions WHERE id = $1',
      [payment.subscription_id],
    )
    const subscription = subscriptionResult.rows[0]
    if (!subscription) break

    const outcome = outcomeOfFailure({ status: subscription.status, failedAttempts: subscription.failed_attempts }, new Date())
    const applied = await db.query(
      `UPDATE subscriptions
          SET status = $1, failed_attempts = $2,
              past_due_since = COALESCE(past_due_since, $3::date), updated_at = now()
        WHERE id = $4 AND failed_attempts = $5`,
      [
        outcome.status,
        outcome.failedAttempts,
        outcome.pastDueSince ? outcome.pastDueSince.toISOString().slice(0, 10) : null,
        subscription.id,
        subscription.failed_attempts,
      ],
    )
    if ((applied.rowCount ?? 0) > 0) break
  }

  // §15: SMS *and* e-mail, because a missed payment costs the business its visibility. Sent on
  // every failed attempt, not only the second: §10.5's own message warns after two, but the
  // business has to know about the first one to act before then.
  await notifyPaymentFailed(
    db,
    payment.business_id,
    payment.id,
    { amountXaf: payment.amount_xaf, failureCode: failure.code ?? null },
    logger,
  )

  return true
}

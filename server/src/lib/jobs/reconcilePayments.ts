/**
 * Settles payments the webhook will never settle (klnda-spec.md §10.5).
 *
 * SasPay's signed webhook handles the normal cases. This job exists for the two it cannot:
 *
 *  1. **Abandoned transactions.** A collection the payer never approves (the push ignored, the
 *     Orange Money page never opened) sends no outcome at all. Without this job such a payment
 *     would sit PENDING forever, blocking every new attempt.
 *  2. **A webhook that never arrived or was refused** — a deploy during the delivery window, a
 *     DNS blip, or a delivery older than the webhook's five-minute signature window.
 *
 * It is a reconciliation pass, not a retry: it asks SasPay's verify endpoint what happened and
 * records that, under the same amount rule as the webhook. It never
 * initiates a collection, because §17 #43 is explicit that a new attempt comes from the business
 * or from an admin and never from a silent loop.
 *
 * Separate from runJobs.ts on purpose: those jobs are fast and database-only, while this one talks
 * to an external provider over the network. A slow SasPay must not delay a reminder from being
 * queued.
 */
import type { Queryable } from '../../db.js'
import { applyPaymentFailure, applyPaymentSuccess, type SettleablePayment } from '../paymentsStore.js'
import { FAILURE_CODES } from '../payments.js'
import { PaymentGatewayError, snapshotMatchesAmount, type PaymentGateway } from '../providers/paymentGateway.js'

/**
 * How long a payment is left alone before it is reconciled.
 *
 * A payer approves within a minute or two and the webhook arrives within seconds of that, so
 * anything younger than this is simply still in flight. Asking earlier would mean asking about
 * payments that are about to answer on their own.
 */
export const RECONCILE_AFTER_SECONDS = 120

/**
 * When a still-pending payment is given up on.
 *
 * A subscriber who never approved the push on their handset is not going to, hours later. The row
 * is marked ECHEC with TIMEOUT so the business sees an attempt that did not go through and can
 * press the button again — which is the §10.5 flow. Leaving it PENDING would instead show a
 * payment that looks like it might still succeed, and would block the retry, since §10.5 allows
 * only one collection in flight at a time.
 *
 * Six hours rather than something shorter, deliberately. The window is what stops a second
 * collection being started while the first push may still be sitting on the subscriber's handset
 * waiting to be approved; shortening it would trade a faster retry for the risk of debiting the
 * same business twice for one period. The retry being slow is an inconvenience, being charged
 * twice is not, so the window stays wide — and the abandonment it records does not count as one
 * of §10.5's two failed debits.
 */
export const ABANDON_AFTER_HOURS = 6

/** Bounded so one pass cannot make hundreds of provider calls. */
export const DEFAULT_BATCH_SIZE = 50

export interface ReconcileDeps {
  db: Queryable
  gateway: PaymentGateway
  now?: Date
  batchSize?: number
  logger?: {
    info: (details: Record<string, unknown>, message: string) => void
    warn: (details: Record<string, unknown>, message: string) => void
    error: (details: Record<string, unknown>, message: string) => void
  }
}

export interface ReconcileResult {
  name: string
  checked: number
  paid: number
  failed: number
  abandoned: number
  /** Still pending after asking: normal, and simply looked at again next pass. */
  stillPending: number
  errors: number
}

export async function reconcilePendingPayments(deps: ReconcileDeps): Promise<ReconcileResult> {
  const { db, gateway } = deps
  const now = deps.now ?? new Date()
  const batchSize = deps.batchSize ?? DEFAULT_BATCH_SIZE
  const result: ReconcileResult = {
    name: 'reconcilePendingPayments',
    checked: 0,
    paid: 0,
    failed: 0,
    abandoned: 0,
    stillPending: 0,
    errors: 0,
  }

  const cutoff = new Date(now.getTime() - RECONCILE_AFTER_SECONDS * 1000)
  const pending = await db.query<SettleablePayment & { attempted_at: Date }>(
    `SELECT p.id, p.subscription_id, p.business_id, p.status, p.amount_xaf, p.provider_ref,
            p.attempted_at, s.plan
       FROM payments p
       JOIN subscriptions s ON s.id = p.subscription_id
      WHERE p.status = 'PENDING'
        AND p.provider = $3
        AND p.attempted_at < $1
      ORDER BY p.attempted_at ASC
      LIMIT $2`,
    [cutoff.toISOString(), batchSize, gateway.name],
  )

  for (const payment of pending.rows) {
    result.checked += 1
    const abandonedBefore = new Date(now.getTime() - ABANDON_AFTER_HOURS * 3_600_000)

    try {
      // SasPay's id when we have it. Without it (the collection timed out before SasPay answered)
      // our own id is asked, which SasPay does not know: the row is then abandoned below once old
      // enough, and the webhook can still attach a late success to it by our id in the metadata.
      const snapshot = await gateway.getPayment(payment.provider_ref ?? payment.id)

      if (!snapshot) {
        // SasPay has no such transaction. If the init call failed before creating one, there is
        // nothing to wait for — but only give up once the row is old enough that a transient
        // lookup failure cannot be mistaken for a missing transaction.
        if (payment.attempted_at < abandonedBefore) {
          await applyPaymentFailure(db, payment, {
            code: FAILURE_CODES.UNKNOWN,
            message: 'SasPay has no record of this collection',
            // Our own init never produced a transaction. Nothing was ever put to the subscriber,
            // so this is not one of §10.5's two failed debits.
            countsAsAttempt: false,
          })
          result.abandoned += 1
          if (!payment.provider_ref) {
            // The init call timed out, so SasPay may have created the collection without us ever
            // learning its id, and SasPay cannot be asked by ours. If the payer approved it, money
            // was taken for a row now written off: a human checks the SasPay dashboard (metadata
            // payment_id = this id) and refunds or credits by hand.
            deps.logger?.error(
              { paymentId: payment.id, businessId: payment.business_id, amountXaf: payment.amount_xaf },
              'Wrote off a payment whose SasPay id was never received; check the SasPay dashboard for it',
            )
          }
        } else {
          result.stillPending += 1
        }
        continue
      }

      if (snapshot.status === 'paid') {
        // The same amount rule as the webhook: a paid status for the wrong figure grants nothing,
        // stays PENDING, and is logged for a human (lib/providers/paymentGateway.ts snapshotMatchesAmount).
        if (!snapshotMatchesAmount(snapshot, payment.amount_xaf)) {
          deps.logger?.warn(
            { paymentId: payment.id, expected: payment.amount_xaf, reported: snapshot.requestedAmountXaf ?? null, currency: snapshot.currency ?? null },
            'Refused to settle a payment whose amount or currency does not match',
          )
          result.stillPending += 1
          continue
        }
        if (await applyPaymentSuccess(db, payment, { msisdn: snapshot.msisdn, providerRef: snapshot.providerRef, netAmountXaf: snapshot.netAmountXaf, feeAmountXaf: snapshot.feeAmountXaf })) {
          result.paid += 1
        }
        continue
      }

      if (snapshot.status === 'failed') {
        if (
          await applyPaymentFailure(db, payment, {
            code: snapshot.failureCode,
            message: snapshot.failureMessage,
            msisdn: snapshot.msisdn,
          })
        ) {
          result.failed += 1
        }
        continue
      }

      // Still pending at SasPay. Past the abandonment window it is recorded as a timed-out attempt
      // so the business can try again; before that, it is simply left to answer.
      if (payment.attempted_at < abandonedBefore) {
        await applyPaymentFailure(db, payment, {
          code: FAILURE_CODES.TIMEOUT,
          message: 'The Mobile Money request was not approved in time',
          msisdn: snapshot.msisdn,
          // Abandoned, not refused: the subscriber never acted on the push, so no account was ever
          // asked for the money. A failure SasPay itself reports (the branch above) does count —
          // that one is a debit that was actually attempted and declined.
          countsAsAttempt: false,
        })
        result.abandoned += 1
      } else {
        result.stillPending += 1
      }
    } catch (err) {
      // One unreachable provider must not stop the batch, and must not settle anything: the
      // payment stays PENDING and is looked at again next pass. The log carries the payment id
      // and the message, never the subscriber's number (ASVS L3 V14).
      result.errors += 1
      deps.logger?.warn(
        { paymentId: payment.id, error: err instanceof PaymentGatewayError ? err.message : String(err) },
        'Could not reconcile a pending payment',
      )
    }
  }

  deps.logger?.info({ ...result }, 'Reconciled pending payments')
  return result
}

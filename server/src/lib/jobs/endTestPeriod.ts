import type { Queryable } from '../../db.js'

/**
 * Ends every subscription a SasPay sandbox payment paid for (PAYMENTS_MODE=test), once payments are
 * live (lib/paymentsMode.ts).
 *
 * The test period exists so the client can try subscriptions without real money. What it granted
 * was never paid for, so it must not outlive it: "never fall back to granting what was supposed to
 * be paid for" (CONTRIBUTING.md). Run in live mode at start-up and with every jobs run, so going live
 * ends them without anyone having to remember a step.
 *
 * A business still inside its free trial gets the trial back; any other goes to EXPIRE, the state
 * a trial that ran out without a payment is in, and pays for real from there. One conditional
 * UPDATE: safe to run any number of times, and concurrently.
 */
export async function endTestPeriodSubscriptions(db: Queryable): Promise<number> {
  const result = await db.query(
    `UPDATE subscriptions
        SET status = CASE WHEN trial_ends_at > now() THEN 'ESSAI'::subscription_status ELSE 'EXPIRE'::subscription_status END,
            plan = 'trial',
            amount_xaf = 0,
            current_period_start = NULL,
            current_period_end = NULL,
            next_due_on = NULL,
            failed_attempts = 0,
            past_due_since = NULL,
            cut_off_at = NULL,
            cancel_requested_at = NULL,
            access_ends_at = NULL,
            granted_by_test = false,
            updated_at = now()
      WHERE granted_by_test`,
  )
  return result.rowCount ?? 0
}

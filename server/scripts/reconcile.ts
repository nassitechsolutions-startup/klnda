/**
 * One-off runner that reconciles pending Mobile Money payments against KPay.
 *
 *   npm run reconcile
 *
 * Why this exists alongside the webhook: KPay's own documentation states that a transaction the
 * subscriber never acts on stays pending and sends no webhook at all. Without this pass, such a
 * payment would sit PENDING forever — never counting as a failed attempt, never letting the
 * business try again. It also catches a webhook that genuinely never arrived.
 *
 * Safe to run on any cadence. Every write is conditional on the row still being PENDING, so if a
 * webhook settles a payment between the lookup and the write, this pass is a no-op on it.
 *
 * It refuses to run without credentials rather than reporting a clean pass over work it could not
 * actually check — a reconciliation job that silently does nothing is worse than one that fails,
 * because its own success is what you would be trusting.
 *
 * The work itself lives in src/lib/scheduled/tasks.ts, shared with POST /internal/tasks/payments.
 */
import { runTaskAsProcess } from '../src/lib/scheduled/process.js'

await runTaskAsProcess('payments')

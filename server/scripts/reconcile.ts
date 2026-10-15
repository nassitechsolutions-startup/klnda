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
 */
import { getPool } from '../src/db.js'
import { env } from '../src/env.js'
import { reconcilePendingPayments } from '../src/lib/jobs/reconcilePayments.js'
import { KpayClient } from '../src/lib/providers/kpay.js'

const { kpay } = env

if (!kpay.apiKey || !kpay.secretKey) {
  console.error(
    JSON.stringify({
      error:
        'KPAY_API_KEY and KPAY_SECRET_KEY are both required. KPay authenticates every call with X-API-Key and X-Secret-Key; without both, every lookup answers 401 and no payment can be reconciled.',
    }),
  )
  process.exit(1)
}

const pool = getPool()

try {
  const result = await reconcilePendingPayments({
    db: pool,
    gateway: new KpayClient({ apiKey: kpay.apiKey, secretKey: kpay.secretKey, baseUrl: kpay.baseUrl }),
    // stdout as an event stream, not a log file (Twelve-Factor, factor 11).
    logger: {
      info: (details, message) => console.log(JSON.stringify({ level: 'info', message, ...details })),
      warn: (details, message) => console.log(JSON.stringify({ level: 'warn', message, ...details })),
    },
  })
  console.log(JSON.stringify({ job: 'reconcilePendingPayments', ...result }))
} catch (err) {
  // Non-zero so the scheduler notices. A reconciliation that dies quietly leaves payments
  // unsettled and nothing says so.
  console.error(JSON.stringify({ error: err instanceof Error ? err.message : String(err) }))
  process.exitCode = 1
} finally {
  await pool.end()
}

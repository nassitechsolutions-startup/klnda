/**
 * One-off runner that drains the notification queue.
 *
 * A separate process from scripts/jobs.ts on purpose. The jobs decide what to send and are fast
 * and database-only; this one talks to two external providers and paces itself deliberately, so a
 * slow or unavailable provider must not delay a reminder from being queued. Different failure
 * modes, different cadence, different process.
 *
 *   npm run worker
 *
 * Safe to run on any cadence and safe to overlap: claimDue takes rows with FOR UPDATE SKIP
 * LOCKED, so a second instance picks up different work rather than the same work twice.
 *
 * It refuses to run with the console providers, because draining the queue against them would
 * mark every notification sent while delivering nothing — the queue would empty and no client
 * would hear anything. Failing loudly is the only safe behaviour.
 */
import { getPool } from '../src/db.js'
import { env } from '../src/env.js'
import { MboaSmsClient } from '../src/lib/providers/mboaSms.js'
import { ZinduaClient } from '../src/lib/providers/zindua.js'
import { ZinduaEmailProvider } from '../src/lib/providers/zinduaEmail.js'
import { drainQueue } from '../src/lib/notifications/worker.js'

const { messaging } = env

if (messaging.delivery === 'console') {
  console.error(
    JSON.stringify({
      error:
        'MESSAGING_DELIVERY is "console", so draining the queue would mark every notification sent while delivering nothing. Set MESSAGING_DELIVERY=live to run the worker.',
    }),
  )
  process.exit(1)
}

if (!messaging.zinduaApiKey || !messaging.mboaSmsApiKey) {
  console.error(
    JSON.stringify({ error: 'ZINDUA_API_KEY and MBOASMS_API_KEY are both required: the SMS fallback of §15 has no transport without them.' }),
  )
  process.exit(1)
}

const pool = getPool()
const zindua = new ZinduaClient({
  apiKey: messaging.zinduaApiKey,
  baseUrl: messaging.zinduaBaseUrl,
  timeoutMs: messaging.timeoutMs,
})
const sms = new MboaSmsClient({
  apiKey: messaging.mboaSmsApiKey,
  baseUrl: messaging.mboaSmsBaseUrl,
  senderId: messaging.mboaSmsSenderId,
  timeoutMs: messaging.timeoutMs,
})

try {
  const result = await drainQueue({
    db: pool,
    zindua,
    sms,
    email: new ZinduaEmailProvider({ zindua, passwordResetTemplate: messaging.zinduaPasswordResetTemplate }),
    // stdout as an event stream, not a log file (Twelve-Factor, factor 11).
    logger: {
      info: (details, message) => console.log(JSON.stringify({ level: 'info', message, ...details })),
      warn: (details, message) => console.log(JSON.stringify({ level: 'warn', message, ...details })),
      error: (details, message) => console.error(JSON.stringify({ level: 'error', message, ...details })),
    },
  })
  console.log(JSON.stringify({ worker: 'drainQueue', ...result }))
} catch (err) {
  // Non-zero so the scheduler notices. A worker that dies quietly stops every notification and
  // nothing says so.
  console.error(JSON.stringify({ error: err instanceof Error ? err.message : String(err) }))
  process.exitCode = 1
} finally {
  await pool.end()
}

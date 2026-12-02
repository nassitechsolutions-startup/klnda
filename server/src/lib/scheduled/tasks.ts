import type { Queryable } from '../../db.js'
import { env } from '../../env.js'
import { defaultCalendarFeature } from '../google/calendarFeature.js'
import { runScheduledJobs } from '../jobs/runJobs.js'
import { reconcilePendingPayments } from '../jobs/reconcilePayments.js'
import { kycDocumentStoreFor } from '../kycDocuments.js'
import { drainQueue } from '../notifications/worker.js'
import { KpayClient } from '../providers/kpay.js'
import { MboaSmsClient } from '../providers/mboaSms.js'
import { ZinduaClient } from '../providers/zindua.js'
import { ZinduaEmailProvider } from '../providers/zinduaEmail.js'

/**
 * The scheduled work, one function per task, shared by the two ways it can be started:
 *
 *   - as one-off processes from the image (scripts/jobs.ts, worker.ts, reconcile.ts, calendar.ts),
 *     which a platform scheduler runs on its own (Cloud Run jobs + Cloud Scheduler);
 *   - through POST /internal/tasks/:name on the API (routes/scheduledTasks.ts), for a host with no
 *     scheduler of its own, called by an external cron.
 *
 * One definition, so the two can never drift (CONTRIBUTING, "a rule expressed twice drifts").
 * Every task is idempotent and safe to overlap, which is what makes both ways safe: see each
 * script's header for why.
 */

export const TASK_NAMES = ['jobs', 'notifications', 'payments', 'calendar'] as const
export type TaskName = (typeof TASK_NAMES)[number]

export function isTaskName(value: string): value is TaskName {
  return (TASK_NAMES as readonly string[]).includes(value)
}

/** What a task reports: counts and durations, never a payload. */
export type TaskReport = Record<string, unknown>
export type TaskRunner = () => Promise<TaskReport>
export type TaskRunners = Record<TaskName, TaskRunner>

/**
 * The task cannot run with this configuration. Refused rather than reported as a clean pass: a
 * reconciliation that checked nothing, or a queue drained into the console, is worse than a failure
 * because its own success is what you would be trusting.
 */
export class TaskUnavailableError extends Error {}

export interface TaskLogger {
  info(details: Record<string, unknown>, message: string): void
  warn(details: Record<string, unknown>, message: string): void
  error(details: Record<string, unknown>, message: string): void
}

/** The tasks as configured by the environment. Each reads only the settings it needs, when it runs. */
export function defaultTaskRunners(db: Queryable, logger: TaskLogger): TaskRunners {
  return {
    // The KYC retention jobs delete documents from the private bucket, so this task needs the
    // storage settings, and refuses to run in production without them (kycDocumentStoreFor) rather
    // than skip the retention rule silently.
    async jobs() {
      const started = Date.now()
      const results = await runScheduledJobs(db, kycDocumentStoreFor(env.storage))
      return { jobs: Object.fromEntries(results.map((r) => [r.name, r.processed])), durationMs: Date.now() - started }
    },

    async notifications() {
      const { messaging } = env
      if (messaging.delivery === 'console') {
        throw new TaskUnavailableError(
          'MESSAGING_DELIVERY is "console", so draining the queue would mark every notification sent while delivering nothing.',
        )
      }
      if (!messaging.zinduaApiKey || !messaging.mboaSmsApiKey) {
        throw new TaskUnavailableError('ZINDUA_API_KEY and MBOASMS_API_KEY are both required: the SMS fallback of §15 has no transport without them.')
      }
      const zindua = new ZinduaClient({ apiKey: messaging.zinduaApiKey, baseUrl: messaging.zinduaBaseUrl, timeoutMs: messaging.timeoutMs })
      const sms = new MboaSmsClient({
        apiKey: messaging.mboaSmsApiKey,
        baseUrl: messaging.mboaSmsBaseUrl,
        senderId: messaging.mboaSmsSenderId,
        timeoutMs: messaging.timeoutMs,
      })
      const email = new ZinduaEmailProvider({ zindua, passwordResetTemplate: messaging.zinduaPasswordResetTemplate })
      return { ...(await drainQueue({ db, zindua, sms, email, logger })) }
    },

    async payments() {
      const { kpay } = env
      if (!kpay.apiKey || !kpay.secretKey) {
        throw new TaskUnavailableError('KPAY_API_KEY and KPAY_SECRET_KEY are both required: without them every lookup answers 401.')
      }
      const gateway = new KpayClient({ apiKey: kpay.apiKey, secretKey: kpay.secretKey, baseUrl: kpay.baseUrl })
      return { ...(await reconcilePendingPayments({ db, gateway, logger })) }
    },

    // Without the calendar configuration there is nothing to sync: a deployment that does not offer
    // the sync can still schedule it harmlessly.
    async calendar() {
      const feature = defaultCalendarFeature(db, logger)
      if (!feature) return { skipped: 'Google Calendar sync is not configured' }
      const started = Date.now()
      const outbox = await feature.sync.drainOutbox()
      const imported = await feature.sync.syncAll()
      return { outbox: { ...outbox }, imported: { ...imported }, durationMs: Date.now() - started }
    },
  }
}

/** One JSON line per event on stdout or stderr: the one-off processes' event stream (factor 11). */
export const stdoutLogger: TaskLogger = {
  info: (details, message) => console.log(JSON.stringify({ level: 'info', message, ...details })),
  warn: (details, message) => console.log(JSON.stringify({ level: 'warn', message, ...details })),
  error: (details, message) => console.error(JSON.stringify({ level: 'error', message, ...details })),
}

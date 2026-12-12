import type { Queryable } from '../../db.js'
import { endTestPeriodSubscriptions } from '../jobs/endTestPeriod.js'
import { env } from '../../env.js'
import { defaultCalendarFeature, type CalendarFeature } from '../google/calendarFeature.js'
import { runScheduledJobs } from '../jobs/runJobs.js'
import { reconcilePendingPayments } from '../jobs/reconcilePayments.js'
import { kycDocumentStoreFor } from '../kycDocuments.js'
import { drainQueue } from '../notifications/worker.js'
import { configuredGateways } from '../providers/gateways.js'
import { MboaSmsClient } from '../providers/mboaSms.js'
import { ZinduaClient } from '../providers/zindua.js'
import { ZinduaEmailProvider } from '../providers/zinduaEmail.js'
import type { StorageConfig } from '../storageConfig.js'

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
/** Runs a task. The signal is aborted when the process shuts down; a task stops at a safe point. */
export type TaskRunner = (signal: AbortSignal) => Promise<TaskReport>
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

/** The settings the tasks read. The environment's by default; injectable so the refusals are tested. */
export interface TaskConfig {
  /** Throws in production when object storage is not configured (lib/storageConfig.ts). */
  storage: () => StorageConfig | undefined
  messaging: Pick<
    typeof env.messaging,
    | 'delivery'
    | 'zinduaApiKey'
    | 'zinduaBaseUrl'
    | 'smsEnabled'
    | 'mboaSmsApiKey'
    | 'mboaSmsBaseUrl'
    | 'mboaSmsSenderId'
    | 'timeoutMs'
    | 'zinduaPasswordResetTemplate'
  >
  kpay: Pick<typeof env.kpay, 'apiKey' | 'secretKey' | 'baseUrl' | 'mode'>
  /** SasPay, which replaces KPay for new payments; optional so a config without it means KPay only. */
  saspay?: Pick<typeof env.saspay, 'apiKey' | 'baseUrl'>
  /**
   * Whether this is production: the KPay key must then match PAYMENTS_MODE (lib/paymentsMode.ts).
   * Required, not defaulted: a forgotten value must not silently skip that check.
   */
  isProduction: boolean
  calendar: (db: Queryable, logger: TaskLogger) => CalendarFeature | undefined
  /**
   * HEARTBEAT_JOBS_URL: pinged after every successful jobs run, so the uptime monitor raises the
   * alarm when the jobs stop (the scheduler, the API or the database down). A secret: anyone holding
   * it could fake a healthy run. Unset: no ping.
   */
  heartbeatJobsUrl?: string
  /** How the ping is sent. Injectable for tests. */
  pingHeartbeat?: (url: string) => Promise<void>
}

/** A GET with a short timeout; a slow monitor must not hold the jobs run. */
async function pingOverHttp(url: string): Promise<void> {
  const response = await fetch(url, { signal: AbortSignal.timeout(5000) })
  if (!response.ok) throw new Error(`heartbeat answered ${response.status}`)
}

export function environmentTaskConfig(): TaskConfig {
  return {
    storage: () => env.storage,
    messaging: env.messaging,
    kpay: env.kpay,
    saspay: env.saspay,
    calendar: defaultCalendarFeature,
    isProduction: env.isProduction,
    heartbeatJobsUrl: env.heartbeatJobsUrl,
  }
}

/**
 * Why a task cannot run with this configuration, or undefined when it can. Checked before a task is
 * started over HTTP, so the caller is told (503) instead of a 202 for work that will only fail.
 */
export function unavailableReason(name: TaskName, config: TaskConfig): string | undefined {
  switch (name) {
    case 'jobs':
      // The KYC retention jobs delete documents from the private bucket: no storage, no retention.
      try {
        config.storage()
        return undefined
      } catch (err) {
        return err instanceof Error ? err.message : String(err)
      }
    case 'notifications':
      if (config.messaging.delivery === 'console') {
        return 'MESSAGING_DELIVERY is "console", so draining the queue would mark every notification sent while delivering nothing.'
      }
      if (!config.messaging.zinduaApiKey) return 'ZINDUA_API_KEY is required: WhatsApp and e-mail have no transport without it.'
      if (config.messaging.smsEnabled && !config.messaging.mboaSmsApiKey) {
        return 'MBOASMS_API_KEY is required while SMS_ENABLED is on: the SMS fallback has no transport without it.'
      }
      return undefined
    case 'payments': {
      // The reconciliation settles whatever the gateway reports and never sees isTest: a key of the
      // wrong kind for PAYMENTS_MODE is excluded (lib/providers/gateways.ts), and with no usable
      // gateway at all there is nothing to reconcile with.
      const { reconcilers, problems } = configuredGateways(gatewayConfig(config))
      if (reconcilers.length > 0) return undefined
      if (problems.length > 0) return problems.join(' ')
      return 'SASPAY_API_KEY, or KPAY_API_KEY and KPAY_SECRET_KEY together, are required: without them every lookup answers 401.'
    }
    // Without the calendar configuration there is nothing to sync, which is not a failure: a
    // deployment that does not offer the sync can still schedule it harmlessly.
    case 'calendar':
      return undefined
  }
}

/**
 * The providers the notification queue sends through. One place, used by the queue's runs and by
 * the immediate sending of what a request queued (app.ts), so both send the same way.
 */
export function messagingClients(messaging: TaskConfig['messaging'], options: { timeoutMs?: number } = {}) {
  const timeoutMs = options.timeoutMs ?? messaging.timeoutMs
  const zindua = new ZinduaClient({ apiKey: messaging.zinduaApiKey!, baseUrl: messaging.zinduaBaseUrl, timeoutMs })
  // No SMS client at all when SMS is off: the worker then sends none and falls back to none.
  const sms = messaging.smsEnabled
    ? new MboaSmsClient({
        apiKey: messaging.mboaSmsApiKey!,
        baseUrl: messaging.mboaSmsBaseUrl,
        senderId: messaging.mboaSmsSenderId,
        timeoutMs,
      })
    : undefined
  const email = new ZinduaEmailProvider({ zindua, passwordResetTemplate: messaging.zinduaPasswordResetTemplate })
  return { zindua, sms, email }
}

/** The tasks as configured. Each refuses with TaskUnavailableError when its configuration is missing. */
export function defaultTaskRunners(db: Queryable, logger: TaskLogger, config: TaskConfig = environmentTaskConfig()): TaskRunners {
  const ensureAvailable = (name: TaskName) => {
    const reason = unavailableReason(name, config)
    if (reason) throw new TaskUnavailableError(reason)
  }

  return {
    async jobs() {
      ensureAvailable('jobs')
      const started = Date.now()
      // Payments live: whatever a sandbox payment granted ends now (lib/jobs/endTestPeriod.ts).
      const testPeriodEnded = config.kpay.mode === 'live' ? await endTestPeriodSubscriptions(db) : 0
      const results = await runScheduledJobs(db, kycDocumentStoreFor(config.storage()))
      // After the work succeeded, never before: the heartbeat means "the jobs ran". A failed ping is
      // logged and does not fail the run; the monitor then alerts on the missing beat, as it should.
      if (config.heartbeatJobsUrl) {
        await (config.pingHeartbeat ?? pingOverHttp)(config.heartbeatJobsUrl).catch((err: unknown) =>
          logger.warn({ error: err instanceof Error ? err.message : String(err) }, 'jobs heartbeat not sent'),
        )
      }
      return {
        jobs: { ...Object.fromEntries(results.map((r) => [r.name, r.processed])), endTestPeriodSubscriptions: testPeriodEnded },
        durationMs: Date.now() - started,
      }
    },

    async notifications(signal) {
      ensureAvailable('notifications')
      return { ...(await drainQueue({ ...messagingClients(config.messaging), db, logger, signal })) }
    },

    async payments() {
      ensureAvailable('payments')
      // Every gateway that can still hold pending rows: SasPay's, and KPay's from before the switch.
      const { reconcilers, problems } = configuredGateways(gatewayConfig(config))
      for (const problem of problems) logger.warn({ problem }, 'payment gateway left out of the reconciliation')
      const results = []
      for (const gateway of reconcilers) results.push(await reconcilePendingPayments({ db, gateway, logger }))
      return { gateways: results }
    },

    async calendar() {
      const feature = config.calendar(db, logger)
      if (!feature) return { skipped: 'Google Calendar sync is not configured' }
      const started = Date.now()
      const outbox = await feature.sync.drainOutbox()
      // Logged before the import, so the events already pushed to Google are on record even if the
      // import that follows fails.
      logger.info({ task: 'calendar', ...outbox }, 'calendar outbox drained')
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

function gatewayConfig(config: TaskConfig) {
  return { mode: config.kpay.mode, isProduction: config.isProduction, kpay: config.kpay, saspay: config.saspay }
}

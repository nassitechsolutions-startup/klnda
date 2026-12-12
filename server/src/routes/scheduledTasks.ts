import { timingSafeEqual } from 'node:crypto'
import { isConnectionFailure } from '../lib/pgErrors.js'
import type { FastifyBaseLogger, FastifyInstance, FastifyPluginOptions, FastifyReply, FastifyRequest } from 'fastify'
import { Errors } from '../lib/errors.js'
import { Sentry } from '../lib/sentry.js'
import { isTaskName, TaskUnavailableError, type TaskName, type TaskRunners } from '../lib/scheduled/tasks.js'

/**
 * POST /internal/tasks/:name — starts one scheduled task inside the API process.
 *
 * For a host with no scheduler of its own (Render's free plan): an external cron (a Cloudflare
 * Worker, deploy/scheduler/) calls this instead of the platform running scripts/*.js. Where the
 * platform can run the one-off processes (Cloud Run jobs), leave SCHEDULER_SECRET unset and this
 * route does not exist.
 *
 * Authenticated like a webhook, and failing closed:
 *   - registered only when the secret is configured, so an unconfigured deployment exposes nothing;
 *   - `Authorization: Bearer <secret>`, compared in constant time, before anything else is looked
 *     at; anything else is 401;
 *   - behind the origin lock and the rate limit, like every other route.
 *
 * Answers 202 and runs the task after the response: the outer proxy closes a request after 100
 * seconds, and draining the queue with paced sends can take longer. The outcome goes to the log.
 *
 * With `runBeforeReply` (TASKS_RUN_BEFORE_REPLY=true), it runs the task first and answers 200, or
 * 500 when the task failed. For Cloud Run billed per request, which takes the CPU away from an
 * instance once its response is sent: work started after a 202 would stall there until the next
 * request. The scheduler then calls the run.app address directly, which has no 100-second limit.
 * A task its configuration does not allow to run (no SasPay key, console delivery) is refused with
 * 503 up front, so the caller's log shows it rather than a 202 for work that can only fail.
 *
 * A second call for a task still running in this process is refused with 409. Two instances running
 * the same task at once is safe: each task reserves the rows it works on (notifications.claimed_until,
 * the calendar outbox lease) or writes conditionally (payments, jobs); the guard only avoids
 * pointless duplicate work.
 *
 * On shutdown (app.close), every running task is told to stop at its next safe point and awaited,
 * before the database pool is closed: a deploy never cuts a send between the provider call and the
 * row that records it.
 */

function bearerMatches(header: string | undefined, secret: string): boolean {
  const expected = Buffer.from(`Bearer ${secret}`)
  const received = Buffer.from(typeof header === 'string' ? header : '')
  if (received.length !== expected.length) {
    // Still compare, against itself, so a wrong length costs the same as a wrong value.
    timingSafeEqual(expected, expected)
    return false
  }
  return timingSafeEqual(received, expected)
}

export interface ScheduledTasksOptions extends FastifyPluginOptions {
  secret: string
  runners: TaskRunners
  /** Why a task cannot run with this configuration (lib/scheduled/tasks.ts unavailableReason). */
  unavailableReason?: (name: TaskName) => string | undefined
  /** Called with each started run; lets a test wait for the work started after the 202. */
  onRun?: (run: Promise<boolean>) => void
  /** Run the task before answering (200, or 500 when it failed) instead of after a 202. */
  runBeforeReply?: boolean
  /** Wait before the one retry of a task that could not reach the database. Tests pass 0. */
  connectionRetryDelayMs?: number
}

/** How long a task waits before its one retry after failing to reach the database. */
const CONNECTION_RETRY_DELAY_MS = 5_000

function abortableWait(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms)
    signal.addEventListener('abort', () => {
      clearTimeout(timer)
      resolve()
    }, { once: true })
  })
}

export async function scheduledTaskRoutes(
  fastify: FastifyInstance,
  { secret, runners, unavailableReason, onRun, runBeforeReply = false, connectionRetryDelayMs = CONNECTION_RETRY_DELAY_MS }: ScheduledTasksOptions,
) {
  const running = new Map<TaskName, { stop: AbortController; done: Promise<boolean> }>()

  fastify.addHook('onClose', async () => {
    for (const run of running.values()) run.stop.abort()
    await Promise.allSettled([...running.values()].map((run) => run.done))
  })

  /** Runs one task to its end and logs the outcome. Resolves to whether it succeeded; never rejects. */
  async function run(name: TaskName, signal: AbortSignal, log: FastifyBaseLogger): Promise<boolean> {
    const started = Date.now()
    try {
      const report = await runOnceMore(name, signal, log)
      log.info({ task: name, durationMs: Date.now() - started, ...report }, 'scheduled task finished')
      return true
    } catch (err) {
      // The message only: never a payload or a response body.
      const message = err instanceof Error ? err.message : String(err)
      if (err instanceof TaskUnavailableError) log.error({ task: name, error: message }, 'scheduled task cannot run with this configuration')
      else {
        log.error({ task: name, error: message, durationMs: Date.now() - started }, 'scheduled task failed')
        // A failed task answers 500 to a cron nobody watches: reported, so it is seen. No-op without a DSN.
        Sentry.captureException(err, { tags: { task: name } })
      }
      return false
    } finally {
      running.delete(name)
    }
  }

  /**
   * Runs the task, and once more if the first attempt never reached the database. A free Neon
   * compute that has scaled to zero sometimes takes longer to wake than the pool waits (seen in
   * production: every task failing on the hour, 15 s after the call); the next attempt finds it
   * awake. Rerunning is safe because every task already tolerates being run twice (see above).
   * Any other failure is reported at once: retrying a bug only doubles it.
   */
  async function runOnceMore(name: TaskName, signal: AbortSignal, log: FastifyBaseLogger) {
    try {
      return await runners[name](signal)
    } catch (err) {
      if (!isConnectionFailure(err) || signal.aborted) throw err
      log.warn({ task: name, error: err instanceof Error ? err.message : String(err) }, 'scheduled task could not reach the database, retrying once')
      await abortableWait(connectionRetryDelayMs, signal)
      if (signal.aborted) throw err
      return await runners[name](signal)
    }
  }

  fastify.post<{ Params: { name: string } }>('/:name', async (request: FastifyRequest<{ Params: { name: string } }>, reply: FastifyReply) => {
    // Authenticated before anything about the request is looked at, the task name included.
    if (!bearerMatches(request.headers.authorization, secret)) {
      request.log.warn('refused a scheduled task call without the scheduler secret')
      throw Errors.unauthenticated()
    }
    const { name } = request.params
    if (!isTaskName(name)) throw Errors.notFound()
    const reason = unavailableReason?.(name)
    if (reason) {
      request.log.error({ task: name, error: reason }, 'scheduled task cannot run with this configuration')
      return reply.code(503).send({ error: { code: 'TASK_UNAVAILABLE' } })
    }
    if (running.has(name)) return reply.code(409).send({ error: { code: 'TASK_ALREADY_RUNNING' } })

    // Marked running before the task starts: a task that fails at once must still find its own
    // entry to remove, or it would stay "running" forever.
    const entry = { stop: new AbortController(), done: Promise.resolve(true) }
    running.set(name, entry)
    entry.done = run(name, entry.stop.signal, request.log)
    onRun?.(entry.done)
    if (runBeforeReply) {
      // The outcome only: the report itself is in the log, never in a response.
      return (await entry.done)
        ? reply.code(200).send({ task: name, finished: true })
        : reply.code(500).send({ error: { code: 'TASK_FAILED' } })
    }
    return reply.code(202).send({ task: name, started: true })
  })
}

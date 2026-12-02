import { timingSafeEqual } from 'node:crypto'
import type { FastifyBaseLogger, FastifyInstance, FastifyPluginOptions, FastifyReply, FastifyRequest } from 'fastify'
import { Errors } from '../lib/errors.js'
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
 *   - `Authorization: Bearer <secret>`, compared in constant time; anything else is 401;
 *   - rate-limited like every other route.
 *
 * Answers 202 and runs the task after the response: the outer proxy closes a request after 100
 * seconds, and draining the queue with paced sends can take longer. The outcome goes to the log.
 * A second call for a task still running in this process is refused with 409. Two instances
 * running the same task at once is safe, because every task is idempotent and claims its rows
 * (SKIP LOCKED, conditional updates); the guard only avoids pointless duplicate work.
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
  /** Called with each started run; lets a test wait for the work started after the 202. */
  onRun?: (run: Promise<void>) => void
}

export async function scheduledTaskRoutes(fastify: FastifyInstance, { secret, runners, onRun }: ScheduledTasksOptions) {
  const running = new Set<TaskName>()

  async function run(name: TaskName, log: FastifyBaseLogger) {
    const started = Date.now()
    try {
      const report = await runners[name]()
      log.info({ task: name, durationMs: Date.now() - started, ...report }, 'scheduled task finished')
    } catch (err) {
      // The message only: never a payload or a response body.
      const message = err instanceof Error ? err.message : String(err)
      if (err instanceof TaskUnavailableError) log.error({ task: name, error: message }, 'scheduled task cannot run with this configuration')
      else log.error({ task: name, error: message, durationMs: Date.now() - started }, 'scheduled task failed')
    } finally {
      running.delete(name)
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
    if (running.has(name)) return reply.code(409).send({ error: { code: 'TASK_ALREADY_RUNNING' } })

    running.add(name)
    const work = run(name, request.log)
    onRun?.(work)
    return reply.code(202).send({ task: name, started: true })
  })
}

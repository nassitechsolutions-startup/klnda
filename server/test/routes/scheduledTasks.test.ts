import { describe, expect, it, vi } from 'vitest'
import { parseBooleanFlag, parseSchedulerSecret } from '../../src/lib/scheduled/secret.js'
import { TASK_NAMES, TaskUnavailableError, type TaskName, type TaskRunners } from '../../src/lib/scheduled/tasks.js'
import { ORIGIN_AUTH_HEADER } from '../../src/lib/proxyTrust.js'
import { buildTestApp } from '../helpers/testApp.js'

// POST /internal/tasks/:name starts scheduled work inside the API, for a host with no scheduler of
// its own (routes/scheduledTasks.ts). It is a door into the API that needs no user session, so it is
// tested the way a webhook is: by trying to get through it without the secret.

const SECRET = 'scheduler-secret-for-tests-only-0123456789abcdefgh'

function fakeRunners(overrides: Partial<TaskRunners> = {}) {
  const runners = Object.fromEntries(TASK_NAMES.map((name) => [name, vi.fn(async () => ({ ran: name }))])) as unknown as Record<
    keyof TaskRunners,
    ReturnType<typeof vi.fn>
  >
  return Object.assign(runners, overrides) as TaskRunners & typeof runners
}

function appWith(
  runners: TaskRunners,
  extra: { originAuthSecret?: string; unavailableReason?: (name: TaskName) => string | undefined; runBeforeReply?: boolean; connectionRetryDelayMs?: number } = {},
) {
  const runs: Promise<boolean>[] = []
  const { unavailableReason, runBeforeReply, connectionRetryDelayMs = 0, ...appOptions } = extra
  const { app } = buildTestApp({
    ...appOptions,
    scheduledTasks: { secret: SECRET, runners, unavailableReason, runBeforeReply, connectionRetryDelayMs, onRun: (run) => runs.push(run) },
  })
  return { app, settled: () => Promise.all(runs) }
}

const call = (app: ReturnType<typeof buildTestApp>['app'], name: string, authorization?: string, headers: Record<string, string> = {}) =>
  app.inject({ method: 'POST', url: `/internal/tasks/${name}`, headers: { ...(authorization ? { authorization } : {}), ...headers } })

describe('SCHEDULER_SECRET', () => {
  it('is optional, and refused when too short to resist guessing', () => {
    expect(parseSchedulerSecret(undefined)).toBeUndefined()
    expect(parseSchedulerSecret('  ')).toBeUndefined()
    expect(() => parseSchedulerSecret('short')).toThrow(/at least 43/)
    expect(parseSchedulerSecret(SECRET)).toBe(SECRET)
  })
})

describe('TASKS_RUN_BEFORE_REPLY', () => {
  it('is off unless exactly true, and refuses anything else', () => {
    expect(parseBooleanFlag('X', undefined)).toBe(false)
    expect(parseBooleanFlag('X', '')).toBe(false)
    expect(parseBooleanFlag('X', 'false')).toBe(false)
    expect(parseBooleanFlag('X', 'true')).toBe(true)
    expect(parseBooleanFlag('X', ' true ')).toBe(true)
    expect(() => parseBooleanFlag('X', 'yes')).toThrow(/"true" or "false"/)
    expect(() => parseBooleanFlag('X', 'True')).toThrow()
  })
})

// Cloud Run billed per request takes the CPU away once a response is sent: work started after a
// 202 would stall. In this mode the task is done before the answer.
describe('POST /internal/tasks/:name with runBeforeReply', () => {
  it('runs the task to its end before answering 200', async () => {
    let finished = false
    const runners = fakeRunners({
      jobs: vi.fn(async () => {
        await new Promise((resolve) => setTimeout(resolve, 20))
        finished = true
        return {}
      }),
    })
    const { app } = appWith(runners, { runBeforeReply: true })

    const response = await call(app, 'jobs', `Bearer ${SECRET}`)

    expect(finished).toBe(true)
    expect(response.statusCode).toBe(200)
    expect(response.json()).toEqual({ task: 'jobs', finished: true })
  })

  // The caller's log must show a failure, not a success.
  it('answers 500 when the task failed, without its error in the body', async () => {
    const runners = fakeRunners({ jobs: vi.fn(async () => Promise.reject(new Error('db unreachable at 10.0.0.1'))) })
    const { app } = appWith(runners, { runBeforeReply: true })

    const response = await call(app, 'jobs', `Bearer ${SECRET}`)

    expect(response.statusCode).toBe(500)
    expect(response.json()).toEqual({ error: { code: 'TASK_FAILED' } })
    expect(response.payload).not.toContain('10.0.0.1')
  })

  // Seen in production: on the hour, the free database took longer to wake than the pool waits.
  it('retries once a task that could not reach the database, and answers 200 when that works', async () => {
    const jobs = vi
      .fn()
      .mockRejectedValueOnce(new Error('Connection terminated due to connection timeout'))
      .mockResolvedValueOnce({})
    const { app } = appWith(fakeRunners({ jobs }), { runBeforeReply: true })

    const response = await call(app, 'jobs', `Bearer ${SECRET}`)

    expect(response.statusCode).toBe(200)
    expect(jobs).toHaveBeenCalledTimes(2)
  })

  it('retries only once: a database still unreachable answers 500', async () => {
    const jobs = vi.fn().mockRejectedValue(Object.assign(new Error('connect failed'), { code: 'ECONNREFUSED' }))
    const { app } = appWith(fakeRunners({ jobs }), { runBeforeReply: true })

    const response = await call(app, 'jobs', `Bearer ${SECRET}`)

    expect(response.statusCode).toBe(500)
    expect(jobs).toHaveBeenCalledTimes(2)
  })

  // Retrying a bug only doubles it.
  it('does not retry a task that failed for any other reason', async () => {
    const jobs = vi.fn().mockRejectedValue(new Error('duplicate key value violates unique constraint'))
    const { app } = appWith(fakeRunners({ jobs }), { runBeforeReply: true })

    const response = await call(app, 'jobs', `Bearer ${SECRET}`)

    expect(response.statusCode).toBe(500)
    expect(jobs).toHaveBeenCalledTimes(1)
  })

  it('still refuses a call without the secret, and runs nothing', async () => {
    const runners = fakeRunners()
    const { app } = appWith(runners, { runBeforeReply: true })

    expect((await call(app, 'jobs', 'Bearer wrong')).statusCode).toBe(401)
    expect(runners.jobs).not.toHaveBeenCalled()
  })

  it('refuses a second call while the first is running', async () => {
    let release: () => void = () => {}
    const runners = fakeRunners({ jobs: vi.fn(() => new Promise<Record<string, unknown>>((resolve) => (release = () => resolve({})))) })
    const { app } = appWith(runners, { runBeforeReply: true })

    const first = call(app, 'jobs', `Bearer ${SECRET}`)
    await new Promise((resolve) => setTimeout(resolve, 10))
    const second = await call(app, 'jobs', `Bearer ${SECRET}`)
    release()

    expect(second.statusCode).toBe(409)
    expect((await first).statusCode).toBe(200)
  })
})

describe('POST /internal/tasks/:name', () => {
  it('does not exist when no secret is configured', async () => {
    const { app } = buildTestApp()
    expect((await call(app, 'jobs', `Bearer ${SECRET}`)).statusCode).toBe(404)
  })

  it('starts the task with the secret, answers 202 at once, and runs it', async () => {
    const runners = fakeRunners()
    const { app, settled } = appWith(runners)

    const response = await call(app, 'notifications', `Bearer ${SECRET}`)
    await settled()

    expect(response.statusCode).toBe(202)
    expect(response.json()).toEqual({ task: 'notifications', started: true })
    expect(runners.notifications).toHaveBeenCalledTimes(1)
    expect(runners.jobs).not.toHaveBeenCalled()
  })

  // The control being defeated: every way of calling it without the exact secret.
  it.each([
    ['no Authorization header', undefined],
    ['a wrong secret of the same length', `Bearer ${SECRET.replace(/.$/, 'X')}`],
    ['the secret without the scheme', SECRET],
    ['the secret with trailing space', `Bearer ${SECRET} `],
    ['another scheme', `Basic ${SECRET}`],
    ['a prefix of the secret', `Bearer ${SECRET.slice(0, 20)}`],
  ])('refuses %s with 401 and runs nothing', async (_label, authorization) => {
    const runners = fakeRunners()
    const { app } = appWith(runners)

    const response = await call(app, 'jobs', authorization)

    expect(response.statusCode).toBe(401)
    expect(response.json()).toEqual({ error: { code: 'UNAUTHENTICATED' } })
    for (const name of TASK_NAMES) expect(runners[name]).not.toHaveBeenCalled()
  })

  // Without the secret, nothing about the route is revealed, not even which task names exist.
  it('answers an unknown task 401 without the secret and 404 with it', async () => {
    const { app } = appWith(fakeRunners())
    expect((await call(app, 'drop-everything')).statusCode).toBe(401)
    expect((await call(app, 'drop-everything', `Bearer ${SECRET}`)).statusCode).toBe(404)
  })

  it('refuses to start a task that is still running, and starts it again once finished', async () => {
    let finish!: () => void
    const runners = fakeRunners({ jobs: vi.fn(() => new Promise<Record<string, unknown>>((resolve) => (finish = () => resolve({})))) })
    const { app, settled } = appWith(runners)

    expect((await call(app, 'jobs', `Bearer ${SECRET}`)).statusCode).toBe(202)
    const second = await call(app, 'jobs', `Bearer ${SECRET}`)
    expect(second.statusCode).toBe(409)
    expect(second.json()).toEqual({ error: { code: 'TASK_ALREADY_RUNNING' } })
    // Another task is not held up by it.
    expect((await call(app, 'calendar', `Bearer ${SECRET}`)).statusCode).toBe(202)

    finish()
    await settled()
    expect((await call(app, 'jobs', `Bearer ${SECRET}`)).statusCode).toBe(202)
    expect(runners.jobs).toHaveBeenCalledTimes(2)
  })

  it('keeps the API up and the task runnable again when the task fails or cannot run', async () => {
    const runners = fakeRunners({
      payments: vi.fn(async () => {
        throw new TaskUnavailableError('KPAY_API_KEY and KPAY_SECRET_KEY are both required')
      }),
      jobs: vi.fn(async () => {
        throw new Error('database unreachable')
      }),
    })
    const { app, settled } = appWith(runners)

    expect((await call(app, 'payments', `Bearer ${SECRET}`)).statusCode).toBe(202)
    expect((await call(app, 'jobs', `Bearer ${SECRET}`)).statusCode).toBe(202)
    await settled()

    expect((await call(app, 'payments', `Bearer ${SECRET}`)).statusCode).toBe(202)
    expect((await call(app, 'jobs', `Bearer ${SECRET}`)).statusCode).toBe(202)
    expect((await app.inject({ method: 'GET', url: '/health' })).statusCode).toBe(200)
  })

  // Behind Cloudflare, the platform's own URL must not be a way around it, for this route too.
  it('is behind the origin lock like every other route', async () => {
    const originSecret = 'origin-secret-for-tests-only-0123456789abcdefghij'
    const runners = fakeRunners()
    const { app } = appWith(runners, { originAuthSecret: originSecret })

    expect((await call(app, 'jobs', `Bearer ${SECRET}`)).statusCode).toBe(403)
    expect(runners.jobs).not.toHaveBeenCalled()
    expect((await call(app, 'jobs', `Bearer ${SECRET}`, { [ORIGIN_AUTH_HEADER]: originSecret })).statusCode).toBe(202)
  })

  // A 202 for a task that can only fail would read as success in the caller's log.
  it('refuses with 503 a task its configuration does not allow to run, and runs nothing', async () => {
    const runners = fakeRunners()
    const { app } = appWith(runners, { unavailableReason: (name) => (name === 'payments' ? 'KPAY_SECRET_KEY is missing' : undefined) })

    const refused = await call(app, 'payments', `Bearer ${SECRET}`)

    expect(refused.statusCode).toBe(503)
    expect(refused.json()).toEqual({ error: { code: 'TASK_UNAVAILABLE' } })
    expect(refused.payload).not.toContain('KPAY')
    expect(runners.payments).not.toHaveBeenCalled()
    expect((await call(app, 'jobs', `Bearer ${SECRET}`)).statusCode).toBe(202)
  })

  // The review's finding: a deploy closed the pool under a task still sending, which then could not
  // record what it had sent, and the next run sent it again.
  it('on shutdown, tells a running task to stop and waits for it before the app is closed', async () => {
    let seen: AbortSignal | undefined
    let finished = false
    const runners = fakeRunners({
      notifications: vi.fn(async (signal: AbortSignal) => {
        seen = signal
        await new Promise<void>((resolve) => signal.addEventListener('abort', () => setTimeout(resolve, 20)))
        finished = true
        return { released: 3 }
      }),
    })
    const { app } = appWith(runners)
    expect((await call(app, 'notifications', `Bearer ${SECRET}`)).statusCode).toBe(202)

    await app.close()

    expect(seen?.aborted).toBe(true)
    expect(finished).toBe(true)
  })
})

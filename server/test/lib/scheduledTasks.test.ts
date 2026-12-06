import { describe, expect, it, vi } from 'vitest'
import type { Queryable } from '../../src/db.js'
import type { CalendarFeature } from '../../src/lib/google/calendarFeature.js'
import { defaultTaskRunners, TaskUnavailableError, unavailableReason, type TaskConfig, type TaskLogger } from '../../src/lib/scheduled/tasks.js'

// The tasks refuse to run on a configuration that would make them lie: a queue "drained" into the
// console, a reconciliation that can check nothing, a retention job with nowhere to delete from.
// Each refusal is driven here with the setting missing, and must happen before any work is done.

function config(overrides: Partial<TaskConfig> = {}): TaskConfig {
  return {
    storage: () => undefined,
    messaging: {
      delivery: 'live',
      smsEnabled: true,
      zinduaApiKey: 'zk',
      zinduaBaseUrl: undefined,
      mboaSmsApiKey: 'mk',
      mboaSmsBaseUrl: undefined,
      mboaSmsSenderId: undefined,
      timeoutMs: 1000,
      zinduaPasswordResetTemplate: 'password-reset',
    },
    kpay: { apiKey: 'ka', secretKey: 'ks', baseUrl: undefined, mode: 'live' as const },
    isProduction: false,
    calendar: () => undefined,
    ...overrides,
  }
}

const noLog: TaskLogger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() }

/** A database that records every statement and must not be reached by a refused task. */
function recordingDb() {
  const statements: string[] = []
  const db = {
    async query(text: string) {
      statements.push(text)
      return { rows: [], rowCount: 0 }
    },
  } as unknown as Queryable
  return { db, statements }
}

const signal = new AbortController().signal

describe('unavailableReason', () => {
  it('is undefined for every task when everything is configured', () => {
    for (const name of ['jobs', 'notifications', 'payments', 'calendar'] as const) expect(unavailableReason(name, config())).toBeUndefined()
  })

  it.each([
    ['notifications', { messaging: { ...config().messaging, delivery: 'console' as const } }, /console/],
    ['notifications', { messaging: { ...config().messaging, zinduaApiKey: undefined } }, /ZINDUA_API_KEY/],
    ['notifications', { messaging: { ...config().messaging, mboaSmsApiKey: undefined } }, /MBOASMS_API_KEY/],
    ['payments', { kpay: { apiKey: 'ka', secretKey: undefined, baseUrl: undefined, mode: 'live' as const } }, /KPAY_SECRET_KEY/],
    ['payments', { kpay: { apiKey: undefined, secretKey: 'ks', baseUrl: undefined, mode: 'live' as const } }, /KPAY_API_KEY/],
    [
      'jobs',
      {
        storage: () => {
          throw new Error('Object storage (R2_*) is required in production')
        },
      },
      /R2_/,
    ],
  ] as const)('refuses %s when a setting is missing', (name, overrides, reason) => {
    expect(unavailableReason(name, config(overrides as Partial<TaskConfig>))).toMatch(reason)
  })

  // PAYMENTS_MODE: a key of the wrong kind would settle sandbox payments as real, or the reverse.
  it.each([
    ['a test key in live mode', { apiKey: 'kpay_test_x', secretKey: 'ks', baseUrl: undefined, mode: 'live' as const }, /sandbox/],
    ['a live key in test mode', { apiKey: 'kpay_live_x', secretKey: 'ks', baseUrl: undefined, mode: 'test' as const }, /real money/],
  ])('refuses payments in production with %s', (_label, kpay, reason) => {
    expect(unavailableReason('payments', config({ kpay, isProduction: true }))).toMatch(reason)
  })

  // SMS off (decision of 2026-12-04): the queue runs on WhatsApp and e-mail, and needs no SMS key.
  it('lets notifications run without an SMS key when SMS is turned off', () => {
    const messaging = { ...config().messaging, smsEnabled: false, mboaSmsApiKey: undefined }
    expect(unavailableReason('notifications', config({ messaging }))).toBeUndefined()
  })
})

describe('defaultTaskRunners', () => {
  // The heartbeat means "the jobs ran": sent after success, never instead of it.
  it('pings the jobs heartbeat after a successful run', async () => {
    const { db } = recordingDb()
    const pingHeartbeat = vi.fn(async () => {})
    await defaultTaskRunners(db, noLog, config({ heartbeatJobsUrl: 'https://beat.test/abc', pingHeartbeat })).jobs(signal)
    expect(pingHeartbeat).toHaveBeenCalledWith('https://beat.test/abc')
  })

  it('does not fail the run when the heartbeat cannot be sent', async () => {
    const { db } = recordingDb()
    const log = { info: vi.fn(), warn: vi.fn(), error: vi.fn() }
    const pingHeartbeat = vi.fn(async () => Promise.reject(new Error('monitor down')))
    await expect(defaultTaskRunners(db, log, config({ heartbeatJobsUrl: 'https://beat.test/abc', pingHeartbeat })).jobs(signal)).resolves.toBeTruthy()
    expect(log.warn).toHaveBeenCalled()
    // The secret URL is never logged.
    expect(JSON.stringify(log.warn.mock.calls)).not.toContain('beat.test')
  })

  it('refuses to drain the queue into the console, before touching the database', async () => {
    const { db, statements } = recordingDb()
    const runners = defaultTaskRunners(db, noLog, config({ messaging: { ...config().messaging, delivery: 'console' } }))

    await expect(runners.notifications(signal)).rejects.toBeInstanceOf(TaskUnavailableError)
    expect(statements).toEqual([])
  })

  it('refuses to reconcile payments without the KPay keys, before touching the database', async () => {
    const { db, statements } = recordingDb()
    const runners = defaultTaskRunners(db, noLog, config({ kpay: { apiKey: undefined, secretKey: undefined, baseUrl: undefined, mode: 'live' } }))

    await expect(runners.payments(signal)).rejects.toBeInstanceOf(TaskUnavailableError)
    expect(statements).toEqual([])
  })

  it('reports the calendar sync as skipped, not failed, when it is not configured', async () => {
    const { db } = recordingDb()
    expect(await defaultTaskRunners(db, noLog, config()).calendar(signal)).toEqual({ skipped: 'Google Calendar sync is not configured' })
  })

  it('records what the calendar outbox pushed even when the import after it fails', async () => {
    const { db } = recordingDb()
    const log = { info: vi.fn(), warn: vi.fn(), error: vi.fn() }
    const feature = {
      sync: {
        drainOutbox: vi.fn(async () => ({ processed: 12 })),
        syncAll: vi.fn(async () => {
          throw new Error('refresh refused')
        }),
      },
    } as unknown as CalendarFeature
    const runners = defaultTaskRunners(db, log, config({ calendar: () => feature }))

    await expect(runners.calendar(signal)).rejects.toThrow('refresh refused')
    expect(log.info).toHaveBeenCalledWith(expect.objectContaining({ task: 'calendar', processed: 12 }), 'calendar outbox drained')
  })
})

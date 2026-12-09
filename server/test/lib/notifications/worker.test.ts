import { describe, expect, it, vi } from 'vitest'
import { deliverNow, drainQueue, expiredBeforeSending, smsBody, type WorkerDeps } from '../../../src/lib/notifications/worker.js'
import type { DueNotification } from '../../../src/lib/notifications/queue.js'
import { MessagingError } from '../../../src/lib/providers/types.js'

/**
 * A notification row as claimDue would hand it over. Built here rather than read from the
 * database so the delivery decisions can be exercised without a round trip, and so a failure
 * mode that is hard to provoke for real — a stale template key, a 422 from WhatsApp — is a
 * one-line setup.
 */
function aNotification(overrides: Partial<DueNotification> = {}): DueNotification {
  return {
    id: 'n1',
    channel: 'whatsapp',
    template_key: 'appt_reminder_h2',
    to_address: '+237655001001',
    locale: 'fr',
    payload: { code: '123456', smsText: 'klnda : rappel.' },
    idempotency_key: 'appt:a1:reminder_h2:whatsapp',
    recipient_user_id: 'u1',
    appointment_id: 'a1',
    business_id: 'b1',
    ...overrides
  }
}

interface Recorded {
  zinduaSends: unknown[]
  smsSends: unknown[]
  queries: { text: string; params?: unknown[] }[]
}

/**
 * Builds the worker's dependencies with fakes.
 *
 * The database fake answers the handful of statements the worker issues: claimDue returns the
 * rows under test, loadPreferences returns everything-on, and the writes are recorded so a test
 * can assert what was marked sent or failed.
 */
function buildDeps(
  due: DueNotification[],
  options: {
    zinduaError?: unknown
    smsError?: unknown
    preferences?: { sms_enabled: boolean; email_enabled: boolean }
    fallbackInsertReturns?: string | null
    /** The status of the notification's appointment; by default one the message is still true for. */
    appointmentStatus?: string | null
  } = {},
): { deps: WorkerDeps; recorded: Recorded } {
  const recorded: Recorded = { zinduaSends: [], smsSends: [], queries: [] }

  const db = {
    async query(text: string, params?: unknown[]) {
      recorded.queries.push({ text, params })
      if (text.includes('FROM notifications') && text.includes('FOR UPDATE SKIP LOCKED')) {
        return { rows: due, rowCount: due.length }
      }
      if (text.includes('FROM appointments')) {
        const status = options.appointmentStatus === undefined ? 'CONFIRME' : options.appointmentStatus
        return { rows: status ? [{ status }] : [], rowCount: status ? 1 : 0 }
      }
      if (text.includes('FROM notification_preferences')) {
        return { rows: options.preferences ? [options.preferences] : [], rowCount: options.preferences ? 1 : 0 }
      }
      if (text.includes('INSERT INTO notifications')) {
        const id = options.fallbackInsertReturns === undefined ? 'fallback-1' : options.fallbackInsertReturns
        return { rows: id ? [{ id }] : [], rowCount: id ? 1 : 0 }
      }
      return { rows: [], rowCount: 0 }
    },
  } as unknown as WorkerDeps['db']

  const zindua = {
    async send(request: unknown) {
      recorded.zinduaSends.push(request)
      if (options.zinduaError) throw options.zinduaError
      return { logId: 'zindua-log-1' }
    },
  } as unknown as WorkerDeps['zindua']

  const sms = {
    async send(request: unknown) {
      recorded.smsSends.push(request)
      if (options.smsError) throw options.smsError
      return { requestId: 'mboa-req-1' }
    },
  } as unknown as WorkerDeps['sms']

  const email = { async sendPasswordResetEmail() {} } as unknown as WorkerDeps['email']

  // Pacing off: it is asserted separately with fake timers rather than paid for in every test.
  return { deps: { db, zindua, sms, email, pacingMs: 0 }, recorded }
}

function writesTo(recorded: Recorded, fragment: string) {
  return recorded.queries.filter((q) => q.text.includes(fragment))
}

// A reset link valid thirty minutes, its immediate send failed, retried by the queue up to thirty
// minutes later: it must not be mailed once dead.
describe('a message carrying an expiry (sendBefore)', () => {
  const resetEmail = (sendBefore: string) =>
    aNotification({
      channel: 'email',
      template_key: 'password_reset',
      to_address: 'a@x.cm',
      payload: { resetUrl: 'https://klnda.cm/mot-de-passe-oublie?token=t', ttlMinutes: 30, sendBefore },
    })

  it('is not sent once expired, and fails instead', async () => {
    const { deps, recorded } = buildDeps([resetEmail(new Date(Date.now() - 1000).toISOString())])

    const result = await drainQueue(deps)

    expect(recorded.zinduaSends).toHaveLength(0)
    expect(result).toMatchObject({ sent: 0, failed: 1 })
    expect(writesTo(recorded, "status = 'failed'")[0]?.params).toContain('expired before it could be sent')
  })

  it('is sent while still valid, without the expiry among the template variables', async () => {
    const { deps, recorded } = buildDeps([resetEmail(new Date(Date.now() + 60_000).toISOString())])

    await drainQueue(deps)

    expect(recorded.zinduaSends).toHaveLength(1)
    expect((recorded.zinduaSends[0] as { variables: Record<string, string> }).variables).not.toHaveProperty('sendBefore')
  })

  it('reads only a well-formed instant as an expiry', () => {
    expect(expiredBeforeSending({})).toBe(false)
    expect(expiredBeforeSending({ sendBefore: 'not a date' })).toBe(false)
    expect(expiredBeforeSending({ sendBefore: 12 })).toBe(false)
    expect(expiredBeforeSending({ sendBefore: '2026-12-08T10:00:00Z' }, Date.parse('2026-12-08T10:00:01Z'))).toBe(true)
  })
})

describe('drainQueue — delivery', () => {
  it('sends a WhatsApp notification through its template and records the provider reference', async () => {
    const { deps, recorded } = buildDeps([aNotification()])

    const result = await drainQueue(deps)

    expect(result).toMatchObject({ claimed: 1, sent: 1, failed: 0 })
    expect(recorded.zinduaSends[0]).toMatchObject({
      to: '+237655001001',
      channel: 'whatsapp',
      template: 'appt_reminder_h2',
      locale: 'fr',
    })
    expect(writesTo(recorded, "status = 'sent'")[0]?.params).toContain('zindua-log-1')
  })

  it('sends an e-mail notification on the e-mail channel', async () => {
    const { deps, recorded } = buildDeps([aNotification({ channel: 'email', template_key: 'kyc_approved', to_address: 'pro@x.cm' })])

    await drainQueue(deps)

    expect(recorded.zinduaSends[0]).toMatchObject({ to: 'pro@x.cm', channel: 'email', template: 'kyc_approved' })
    expect(recorded.smsSends).toHaveLength(0)
  })

  // The row's own idempotency key goes upstream, so a retry of this exact row cannot double-send
  // at the provider either.
  it('sends an SMS with the row idempotency key', async () => {
    const { deps, recorded } = buildDeps([
      aNotification({ channel: 'sms', idempotency_key: 'appt:a1:reminder_h2:sms' }),
    ])

    await drainQueue(deps)

    expect(recorded.smsSends[0]).toMatchObject({
      phoneNumbers: ['+237655001001'],
      idempotencyKey: 'appt:a1:reminder_h2:sms',
    })
  })

  // The provider substitutes textually, and a number left as a number has been observed to render
  // as an empty placeholder.
  it('stringifies every template variable', async () => {
    const { deps, recorded } = buildDeps([aNotification({ payload: { daysBefore: 3, active: true } })])

    await drainQueue(deps)

    expect((recorded.zinduaSends[0] as { variables: Record<string, unknown> }).variables).toEqual({
      daysBefore: '3',
      active: 'true',
    })
  })

  it('reports an empty queue without touching a provider', async () => {
    const { deps, recorded } = buildDeps([])

    const result = await drainQueue(deps)

    expect(result).toEqual({ claimed: 0, sent: 0, failed: 0, fellBackToSms: 0 })
    expect(recorded.zinduaSends).toHaveLength(0)
  })
})

describe('drainQueue — the SMS fallback of §15', () => {
  const fallbackEligible = new MessagingError('WhatsApp not connected', {
    channel: 'whatsapp',
    status: 422,
    providerCode: 'WHATSAPP_NOT_CONNECTED',
    fallbackEligible: true,
  })

  // SMS off (SMS_ENABLED=false, decision of 2026-12-04): no SMS client, so no fallback is queued.
  it('queues no SMS fallback when SMS is turned off', async () => {
    const { deps, recorded } = buildDeps([aNotification()], { zinduaError: fallbackEligible })

    const result = await drainQueue({ ...deps, sms: undefined })

    expect(result).toMatchObject({ sent: 0, failed: 1, fellBackToSms: 0 })
    expect(writesTo(recorded, 'INSERT INTO notifications')).toHaveLength(0)
  })

  // A row queued while SMS was on, drained after: recorded as failed, nothing sent.
  it('fails an SMS row without sending it when SMS is turned off', async () => {
    const { deps, recorded } = buildDeps([aNotification({ channel: 'sms', idempotency_key: 'appt:a1:reminder_h2:sms' })])

    const result = await drainQueue({ ...deps, sms: undefined })

    expect(result).toMatchObject({ sent: 0, failed: 1 })
    expect(recorded.smsSends).toHaveLength(0)
  })

  it('marks the WhatsApp row failed and queues the SMS counterpart', async () => {
    const { deps, recorded } = buildDeps([aNotification()], { zinduaError: fallbackEligible })

    const result = await drainQueue(deps)

    expect(result).toMatchObject({ sent: 0, failed: 1, fellBackToSms: 1 })
    expect(writesTo(recorded, "status = 'failed'")).toHaveLength(1)
    expect(writesTo(recorded, 'INSERT INTO notifications')).toHaveLength(1)
  })

  // Queued rather than sent inline: sending here would mean two provider calls in one iteration,
  // ignoring the pacing that keeps the WhatsApp line alive, and a crash between the two would
  // lose the fallback entirely.
  it('does not send the fallback inline', async () => {
    const { deps, recorded } = buildDeps([aNotification()], { zinduaError: fallbackEligible })

    await drainQueue(deps)

    expect(recorded.smsSends).toHaveLength(0)
  })

  // A misconfiguration must surface rather than hide behind a working SMS.
  it('does not fall back when the failure is not eligible', async () => {
    const notEligible = new MessagingError('unknown template', {
      channel: 'whatsapp',
      status: 404,
      providerCode: 'TEMPLATE_NOT_FOUND',
      fallbackEligible: false,
    })
    const { deps, recorded } = buildDeps([aNotification()], { zinduaError: notEligible })

    const result = await drainQueue(deps)

    expect(result.fellBackToSms).toBe(0)
    expect(writesTo(recorded, 'INSERT INTO notifications')).toHaveLength(0)
  })

  it('does not fall back from a channel that has no fallback', async () => {
    const { deps, recorded } = buildDeps([aNotification({ channel: 'email', template_key: 'kyc_approved' })], {
      zinduaError: new MessagingError('boom', { channel: 'email', fallbackEligible: false }),
    })

    const result = await drainQueue(deps)

    expect(result.fellBackToSms).toBe(0)
    expect(writesTo(recorded, 'INSERT INTO notifications')).toHaveLength(0)
  })

  // §15 point 4: turning SMS off silences the pair, so it must also disable the fallback.
  it('does not fall back when the recipient turned SMS off', async () => {
    const { deps, recorded } = buildDeps([aNotification()], {
      zinduaError: fallbackEligible,
      preferences: { sms_enabled: false, email_enabled: true },
    })

    const result = await drainQueue(deps)

    expect(result.fellBackToSms).toBe(0)
    expect(writesTo(recorded, 'INSERT INTO notifications')).toHaveLength(0)
  })

  // A row queued under a template that has since been removed from the matrix. Without the guard
  // the route lookup would read undefined and the worker would crash on one stale row, taking the
  // rest of the batch with it.
  it('survives a row whose template left the matrix', async () => {
    const { deps } = buildDeps([aNotification({ template_key: 'appt_reminder_1h' })], { zinduaError: fallbackEligible })

    const result = await drainQueue(deps)

    expect(result).toMatchObject({ failed: 1, fellBackToSms: 0 })
  })

  it('counts no fallback when the row already existed', async () => {
    const { deps } = buildDeps([aNotification()], { zinduaError: fallbackEligible, fallbackInsertReturns: null })

    const result = await drainQueue(deps)

    expect(result.fellBackToSms).toBe(0)
  })
})

describe('drainQueue — resilience', () => {
  // The others are unrelated people waiting for unrelated messages.
  it('keeps going after one notification fails', async () => {
    const { deps, recorded } = buildDeps([
      aNotification({ id: 'n1', channel: 'sms' }),
      aNotification({ id: 'n2', channel: 'sms' }),
      aNotification({ id: 'n3', channel: 'sms' }),
    ])
    let call = 0
    deps.sms = {
      async send(request: unknown) {
        recorded.smsSends.push(request)
        call += 1
        if (call === 2) throw new Error('transient')
        return { requestId: 'r' }
      },
    } as unknown as WorkerDeps['sms']

    const result = await drainQueue(deps)

    expect(result).toMatchObject({ claimed: 3, sent: 2, failed: 1 })
    expect(recorded.smsSends).toHaveLength(3)
  })

  it('records a non-MessagingError failure without crashing', async () => {
    const { deps, recorded } = buildDeps([aNotification()], { zinduaError: new TypeError('undefined is not a function') })

    const result = await drainQueue(deps)

    expect(result.failed).toBe(1)
    expect(writesTo(recorded, "status = 'failed'")[0]?.params?.[1]).toContain('undefined is not a function')
  })

  // The payload can carry a verification code, so it must never reach the log stream.
  it('never logs the payload on a failure', async () => {
    const warn = vi.fn()
    const { deps } = buildDeps([aNotification()], {
      zinduaError: new MessagingError('nope', { channel: 'whatsapp', status: 422, fallbackEligible: true }),
    })
    deps.logger = { info: vi.fn(), warn, error: vi.fn() }

    await drainQueue(deps)

    expect(JSON.stringify(warn.mock.calls)).not.toContain('123456')
  })
})

describe('drainQueue — pacing', () => {
  // Zindua's dashboard marks an anti-ban Guardian as required and says bursts are blocked. A
  // queue draining as fast as it could looks exactly like a burst, and the penalty is the
  // WhatsApp line being suspended — which costs far more than a slow drain.
  it('waits between sends but not before the first', async () => {
    vi.useFakeTimers()
    try {
      const { deps, recorded } = buildDeps([
        aNotification({ id: 'n1' }),
        aNotification({ id: 'n2' }),
        aNotification({ id: 'n3' }),
      ])
      deps.pacingMs = 1000

      const run = drainQueue(deps)
      await vi.advanceTimersByTimeAsync(0)
      expect(recorded.zinduaSends).toHaveLength(1)

      await vi.advanceTimersByTimeAsync(1000)
      expect(recorded.zinduaSends).toHaveLength(2)

      await vi.advanceTimersByTimeAsync(1000)
      await run
      expect(recorded.zinduaSends).toHaveLength(3)
    } finally {
      vi.useRealTimers()
    }
  })

  it('honours the batch ceiling it is given', async () => {
    const { deps, recorded } = buildDeps([aNotification()])
    deps.batchSize = 7

    await drainQueue(deps)

    const claim = writesTo(recorded, 'FOR UPDATE SKIP LOCKED')[0]
    expect(claim?.params).toEqual([7])
  })
})

describe('smsBody', () => {
  it('uses the text composed where the notification was queued', () => {
    expect(smsBody(aNotification(), { smsText: 'klnda : votre code est 123456.' })).toBe('klnda : votre code est 123456.')
  })

  // Ugly on purpose: an SMS that arrives saying `appt_reminder_h2` is a visible bug, where a
  // silently empty message is not.
  it.each([{}, { smsText: '' }, { smsText: '   ' }])('falls back to the template key for %o', (variables) => {
    expect(smsBody(aNotification(), variables as Record<string, string>)).toBe('appt_reminder_h2')
  })
})

describe('drainQueue — stopping on shutdown', () => {
  // A deploy stops the process while the queue drains. The message in flight is always recorded;
  // the ones not reached are handed back for the next run instead of being cut off half-sent.
  it('finishes the send in flight, stops before the next, and hands the rest back', async () => {
    const stop = new AbortController()
    const { deps, recorded } = buildDeps([aNotification({ id: 'n1' }), aNotification({ id: 'n2' }), aNotification({ id: 'n3' })])
    const send = deps.zindua.send.bind(deps.zindua)
    deps.zindua.send = (async (request: Parameters<typeof send>[0]) => {
      const sent = await send(request)
      stop.abort()
      return sent
    }) as typeof deps.zindua.send

    const result = await drainQueue({ ...deps, signal: stop.signal })

    expect(recorded.zinduaSends).toHaveLength(1)
    expect(writesTo(recorded, "status = 'sent'")).toHaveLength(1)
    expect(writesTo(recorded, 'claimed_until = NULL')[0]?.params).toEqual([['n2', 'n3']])
    expect(result).toMatchObject({ claimed: 3, sent: 1, released: 2 })
  })

  it('runs to the end when nothing asks it to stop', async () => {
    const { deps, recorded } = buildDeps([aNotification({ id: 'n1' }), aNotification({ id: 'n2' })])

    const result = await drainQueue({ ...deps, signal: new AbortController().signal })

    expect(result).toMatchObject({ sent: 2 })
    expect(result.released).toBeUndefined()
    expect(writesTo(recorded, 'claimed_until = NULL')).toHaveLength(0)
  })
})

// Reported: messages took up to fifteen minutes. What a request queued is sent at once, in front
// of the queue, never instead of it.
describe('deliverNow', () => {
  it('claims exactly the notifications it is given, and sends them', async () => {
    const { deps, recorded } = buildDeps([aNotification({ id: 'n7' })])

    const result = await deliverNow(deps, ['n7'])

    expect(result).toMatchObject({ claimed: 1, sent: 1, released: 0 })
    expect(recorded.zinduaSends).toHaveLength(1)
    const claim = recorded.queries.find((q) => q.text.includes('FOR UPDATE SKIP LOCKED'))
    expect(claim?.text).toContain('id = ANY(')
    expect(claim?.params).toEqual([['n7']])
    expect(writesTo(recorded, "status = 'sent'")).toHaveLength(1)
  })

  it('sends nothing when the queue already took them (nothing left to claim)', async () => {
    const { deps, recorded } = buildDeps([])
    expect(await deliverNow(deps, ['n7'])).toMatchObject({ claimed: 0, sent: 0 })
    expect(recorded.zinduaSends).toHaveLength(0)
  })

  it('does not even ask the database when a request queued nothing', async () => {
    const { deps, recorded } = buildDeps([aNotification()])
    await deliverNow(deps, [])
    expect(recorded.queries).toHaveLength(0)
  })

  // Review finding: a failure here was recorded as failed for good; the queue never retried it.
  it('hands a failed send back to the queue instead of recording it as failed', async () => {
    const { deps, recorded } = buildDeps([aNotification({ id: 'n7' })], { zinduaError: new MessagingError('timeout', { channel: 'whatsapp', fallbackEligible: true }) })

    const result = await deliverNow(deps, ['n7'])

    expect(result).toMatchObject({ sent: 0, released: 1 })
    expect(writesTo(recorded, "status = 'failed'")).toHaveLength(0)
    expect(writesTo(recorded, 'claimed_until = NULL').length).toBe(1)
  })

  // Review finding: unpaced WhatsApp bursts risk the line; only the first goes at once.
  it('sends one WhatsApp message at once and leaves the others to the paced queue', async () => {
    const due = [aNotification({ id: 'w1' }), aNotification({ id: 'w2' }), aNotification({ id: 'e1', channel: 'email', to_address: 'a@b.cm' })]
    const { deps, recorded } = buildDeps(due)

    const result = await deliverNow(deps, ['w1', 'w2', 'e1'])

    expect(result).toMatchObject({ claimed: 3, sent: 2, released: 1 })
    const handedBack = writesTo(recorded, 'claimed_until = NULL')[0]
    expect(handedBack?.params).toEqual([['w2']])
  })

  // Review finding: no overall deadline meant a slow provider held the request for minutes.
  it('starts nothing past its deadline, and hands the rest back', async () => {
    const due = [aNotification({ id: 'e1', channel: 'email', to_address: 'a@b.cm' }), aNotification({ id: 'e2', channel: 'email', to_address: 'c@d.cm' })]
    const { deps, recorded } = buildDeps(due)

    const result = await deliverNow(deps, ['e1', 'e2'], { deadlineMs: 0, maxWhatsApp: 1 })

    expect(result).toMatchObject({ sent: 0, released: 2 })
    expect(recorded.zinduaSends).toHaveLength(0)
  })
})

// A message about an appointment is written for the status it had when queued; by the time a
// retried send goes out, the appointment may have moved on (relevance.ts).
describe('drainQueue — a message its appointment has outgrown', () => {
  it('is cancelled unsent, with no SMS fallback', async () => {
    const { deps, recorded } = buildDeps([aNotification({ template_key: 'appt_requested_client' })], { appointmentStatus: 'ANNULE' })

    const result = await drainQueue(deps)

    expect(recorded.zinduaSends).toHaveLength(0)
    expect(result).toMatchObject({ sent: 0, failed: 0, outdated: 1, fellBackToSms: 0 })
    expect(writesTo(recorded, "status = 'cancelled'")[0]?.params).toEqual(['n1', 'outdated: appointment is ANNULE'])
    expect(writesTo(recorded, 'INSERT INTO notifications')).toHaveLength(0)
  })

  it('is cancelled when the appointment no longer exists', async () => {
    const { deps, recorded } = buildDeps([aNotification()], { appointmentStatus: null })

    await drainQueue(deps)

    expect(recorded.zinduaSends).toHaveLength(0)
    expect(writesTo(recorded, "status = 'cancelled'")[0]?.params).toEqual(['n1', 'outdated: appointment is gone'])
  })

  it('goes on to the next message after cancelling one', async () => {
    const { deps, recorded } = buildDeps(
      [aNotification({ id: 'n1', template_key: 'appt_requested_client' }), aNotification({ id: 'n2', template_key: 'appt_reminder_h2' })],
      { appointmentStatus: 'CONFIRME' },
    )

    const result = await drainQueue(deps)

    expect(result).toMatchObject({ sent: 1, outdated: 1 })
    expect(recorded.zinduaSends).toHaveLength(1)
  })

  it('does not look up an appointment for a message that is not about one', async () => {
    const { deps, recorded } = buildDeps([aNotification({ channel: 'email', template_key: 'kyc_approved', appointment_id: null })])

    await drainQueue(deps)

    expect(writesTo(recorded, 'FROM appointments')).toHaveLength(0)
    expect(recorded.zinduaSends).toHaveLength(1)
  })

  it('is cancelled on the immediate path too', async () => {
    const { deps, recorded } = buildDeps([aNotification({ template_key: 'appt_confirmed_client' })], { appointmentStatus: 'ANNULE' })

    const result = await deliverNow(deps, ['n1'])

    expect(recorded.zinduaSends).toHaveLength(0)
    expect(result).toMatchObject({ sent: 0, outdated: 1, released: 0 })
  })
})

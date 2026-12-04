import { describe, expect, it } from 'vitest'
import {
  cancelForAppointment,
  claimDue,
  enqueue,
  enqueueFallback,
  loadPreferences,
  markFailed,
  markSent,
  releaseClaims,
} from '../../../src/lib/notifications/queue.js'
import { createTestBusiness, createVerifiedClientSession, unique } from '../../helpers/fixtures.js'
import { buildTestApp } from '../../helpers/testApp.js'
import { testDb } from '../../helpers/testDb.js'

const ADDRESSES = { whatsapp: '+237655001001', sms: '+237655001001', email: 'client@exemple.cm' }

async function aClient() {
  const { app } = buildTestApp()
  const client = await createVerifiedClientSession(app)
  return client
}

async function rowsFor(logicalKeyPrefix: string) {
  return (
    await testDb().query<{
      channel: string
      status: string
      idempotency_key: string
      to_address: string
      fallback_of: string | null
      scheduled_for: Date
    }>(
      `SELECT channel, status, idempotency_key, to_address, fallback_of, scheduled_for
         FROM notifications
        WHERE idempotency_key LIKE $1 || '%'
        ORDER BY idempotency_key`,
      [logicalKeyPrefix],
    )
  ).rows
}

describe('loadPreferences', () => {
  // §19.1 removed the editing UI from V1, so no row differs from the defaults yet. Reading it
  // anyway keeps §15 point 4 honoured the day that UI exists.
  it('falls back to everything-on when no row exists', async () => {
    const client = await aClient()

    expect(await loadPreferences(testDb(), client.id)).toEqual({ smsEnabled: true, emailEnabled: true })
  })

  it('reads a stored row', async () => {
    const client = await aClient()
    await testDb().query('INSERT INTO notification_preferences (user_id, sms_enabled, email_enabled) VALUES ($1, false, true)', [
      client.id,
    ])

    expect(await loadPreferences(testDb(), client.id)).toEqual({ smsEnabled: false, emailEnabled: true })
  })

  it('returns the defaults for an anonymous recipient', async () => {
    expect(await loadPreferences(testDb(), null)).toEqual({ smsEnabled: true, emailEnabled: true })
  })
})

describe('enqueue', () => {
  it('queues one row per channel the template calls for', async () => {
    const client = await aClient()
    const logicalKey = `sub:${client.id}:trial_ending`

    const queued = await enqueue(testDb(), {
      templateKey: 'sub_trial_ending',
      logicalKey,
      recipientUserId: client.id,
      addresses: ADDRESSES,
      locale: 'fr',
    })

    expect(queued.map((n) => n.channel).sort()).toEqual(['email', 'whatsapp'])
    expect((await rowsFor(logicalKey)).map((r) => r.idempotency_key).sort()).toEqual([`${logicalKey}:email`, `${logicalKey}:whatsapp`])
  })

  // The SMS counterpart is the worker's job on failure, never queued up front, which is what
  // keeps a client from getting the same message twice (§15 point 3).
  it('queues WhatsApp alone for a client appointment message', async () => {
    const client = await aClient()
    const logicalKey = `appt:${client.id}:confirmed`

    await enqueue(testDb(), {
      templateKey: 'appt_confirmed_client',
      logicalKey,
      recipientUserId: client.id,
      addresses: ADDRESSES,
      locale: 'fr',
    })

    expect((await rowsFor(logicalKey)).map((r) => r.channel)).toEqual(['whatsapp'])
  })

  // §15: "jamais deux envois pour le même idempotency_key". A retried request or a double-fired
  // trigger must not produce a second message.
  it('is a no-op on a second enqueue for the same event', async () => {
    const client = await aClient()
    const logicalKey = `appt:${client.id}:reminder_h2`
    const request = {
      templateKey: 'appt_reminder_h2' as const,
      logicalKey,
      recipientUserId: client.id,
      addresses: ADDRESSES,
      locale: 'fr' as const,
    }

    const first = await enqueue(testDb(), request)
    const second = await enqueue(testDb(), request)

    expect(first).toHaveLength(1)
    expect(second).toHaveLength(0)
    expect(await rowsFor(logicalKey)).toHaveLength(1)
  })

  // A client with no e-mail on file is not an error, just unreachable that way.
  it('skips a channel with no address rather than queuing it to fail', async () => {
    const client = await aClient()
    const logicalKey = `sub:${client.id}:no-email`

    const queued = await enqueue(testDb(), {
      templateKey: 'sub_trial_ending',
      logicalKey,
      recipientUserId: client.id,
      addresses: { whatsapp: '+237655001001' },
      locale: 'fr',
    })

    // No e-mail on file: only the WhatsApp row. An SMS address alone queues nothing, since SMS is
    // never a first channel any more (decision of 2026-12-04).
    expect(queued.map((n) => n.channel)).toEqual(['whatsapp'])
  })

  // §15 point 4: sms_enabled governs the WhatsApp and SMS pair together.
  it('queues nothing for a WhatsApp template when the recipient turned SMS off', async () => {
    const client = await aClient()
    await testDb().query('INSERT INTO notification_preferences (user_id, sms_enabled, email_enabled) VALUES ($1, false, true)', [
      client.id,
    ])
    const logicalKey = `appt:${client.id}:silenced`

    const queued = await enqueue(testDb(), {
      templateKey: 'appt_confirmed_client',
      logicalKey,
      recipientUserId: client.id,
      addresses: ADDRESSES,
      locale: 'fr',
    })

    expect(queued).toHaveLength(0)
    expect(await rowsFor(logicalKey)).toHaveLength(0)
  })

  it('honours a future scheduled time, as the J-1 and H-2 reminders need', async () => {
    const client = await aClient()
    const logicalKey = `appt:${client.id}:scheduled`
    const when = new Date(Date.now() + 3_600_000)

    await enqueue(testDb(), {
      templateKey: 'appt_reminder_24h',
      logicalKey,
      recipientUserId: client.id,
      addresses: ADDRESSES,
      locale: 'fr',
      scheduledFor: when,
    })

    const rows = await rowsFor(logicalKey)
    expect(rows[0]?.scheduled_for.getTime()).toBeCloseTo(when.getTime(), -3)
  })
})

describe('claimDue', () => {
  it('returns a notification that is due and ignores one scheduled ahead', async () => {
    const client = await aClient()
    const dueKey = `appt:${client.id}:due`
    const laterKey = `appt:${client.id}:later`

    await enqueue(testDb(), {
      templateKey: 'appt_reminder_h2',
      logicalKey: dueKey,
      recipientUserId: client.id,
      addresses: ADDRESSES,
      locale: 'fr',
    })
    await enqueue(testDb(), {
      templateKey: 'appt_reminder_24h',
      logicalKey: laterKey,
      recipientUserId: client.id,
      addresses: ADDRESSES,
      locale: 'fr',
      scheduledFor: new Date(Date.now() + 86_400_000),
    })

    const claimed = await claimDue(testDb(), 50)
    const keys = claimed.map((n) => n.idempotency_key)

    expect(keys).toContain(`${dueKey}:whatsapp`)
    expect(keys).not.toContain(`${laterKey}:whatsapp`)
  })

  it('does not return something already sent or failed', async () => {
    const client = await aClient()
    const logicalKey = `appt:${client.id}:settled`
    const [queued] = await enqueue(testDb(), {
      templateKey: 'appt_reminder_h2',
      logicalKey,
      recipientUserId: client.id,
      addresses: ADDRESSES,
      locale: 'fr',
    })

    await markSent(testDb(), queued!.id, 'MM-123456')

    const claimed = await claimDue(testDb(), 50)
    expect(claimed.map((n) => n.id)).not.toContain(queued!.id)
  })

  it('respects the limit', async () => {
    const client = await aClient()
    for (let i = 0; i < 3; i++) {
      await enqueue(testDb(), {
        templateKey: 'appt_reminder_h2',
        logicalKey: `appt:${client.id}:batch-${i}`,
        recipientUserId: client.id,
        addresses: ADDRESSES,
        locale: 'fr',
      })
    }

    expect(await claimDue(testDb(), 2)).toHaveLength(2)
  })

  // The defect: the claim's row locks ended with its SELECT, so a second run starting while the
  // first was still sending claimed the same rows, and the same people got the same message twice.
  it('never hands a notification another run has claimed to a second run', async () => {
    const client = await aClient()
    const [queued] = await enqueue(testDb(), {
      templateKey: 'appt_reminder_h2',
      logicalKey: `appt:${client.id}:overlap`,
      recipientUserId: client.id,
      addresses: ADDRESSES,
      locale: 'fr',
    })

    const first = await claimDue(testDb(), 500)
    const second = await claimDue(testDb(), 500)

    expect(first.map((n) => n.id)).toContain(queued!.id)
    expect(second.map((n) => n.id)).not.toContain(queued!.id)
  })

  it('claims a notification again once a run that died has let its reservation lapse', async () => {
    const client = await aClient()
    const [queued] = await enqueue(testDb(), {
      templateKey: 'appt_reminder_h2',
      logicalKey: `appt:${client.id}:lapsed`,
      recipientUserId: client.id,
      addresses: ADDRESSES,
      locale: 'fr',
    })
    await claimDue(testDb(), 500)
    await testDb().query(`UPDATE notifications SET claimed_until = now() - interval '1 second' WHERE id = $1`, [queued!.id])

    expect((await claimDue(testDb(), 500)).map((n) => n.id)).toContain(queued!.id)
  })

  it('takes back what a run released, and never a notification already sent', async () => {
    const client = await aClient()
    const [kept, sent] = await Promise.all(
      ['released', 'sent'].map(async (suffix) => {
        const [row] = await enqueue(testDb(), {
          templateKey: 'appt_reminder_h2',
          logicalKey: `appt:${client.id}:${suffix}`,
          recipientUserId: client.id,
          addresses: ADDRESSES,
          locale: 'fr',
        })
        return row!
      }),
    )
    await claimDue(testDb(), 500)
    await markSent(testDb(), sent!.id, 'MM-1')

    await releaseClaims(testDb(), [kept!.id, sent!.id])

    const again = (await claimDue(testDb(), 500)).map((n) => n.id)
    expect(again).toContain(kept!.id)
    expect(again).not.toContain(sent!.id)
  })
})

describe('markSent and markFailed', () => {
  it('records the provider reference on success', async () => {
    const client = await aClient()
    const [queued] = await enqueue(testDb(), {
      templateKey: 'appt_reminder_h2',
      logicalKey: `appt:${client.id}:sent`,
      recipientUserId: client.id,
      addresses: ADDRESSES,
      locale: 'fr',
    })

    await markSent(testDb(), queued!.id, 'req-1')

    const row = await testDb().query<{ status: string; sent_at: Date | null; provider_ref: string | null }>(
      'SELECT status, sent_at, provider_ref FROM notifications WHERE id = $1',
      [queued!.id],
    )
    expect(row.rows[0]).toMatchObject({ status: 'sent', provider_ref: 'req-1' })
    expect(row.rows[0]?.sent_at).not.toBeNull()
  })

  // `error` is read by a human asking why something did not arrive, so a long provider body is
  // truncated rather than stored whole.
  it('truncates a long error', async () => {
    const client = await aClient()
    const [queued] = await enqueue(testDb(), {
      templateKey: 'appt_reminder_h2',
      logicalKey: `appt:${client.id}:failed`,
      recipientUserId: client.id,
      addresses: ADDRESSES,
      locale: 'fr',
    })

    await markFailed(testDb(), queued!.id, 'x'.repeat(5000))

    const row = await testDb().query<{ status: string; error: string }>('SELECT status, error FROM notifications WHERE id = $1', [
      queued!.id,
    ])
    expect(row.rows[0]?.status).toBe('failed')
    expect(row.rows[0]?.error.length).toBe(1000)
  })
})

describe('enqueueFallback', () => {
  // §15 point 2, and the reason the client gets one message and never zero.
  it('queues the SMS counterpart linked to the failed WhatsApp row', async () => {
    const client = await aClient()
    const logicalKey = `appt:${client.id}:fallback`
    const [queued] = await enqueue(testDb(), {
      templateKey: 'appt_confirmed_client',
      logicalKey,
      recipientUserId: client.id,
      addresses: ADDRESSES,
      locale: 'fr',
    })

    const fallbackId = await enqueueFallback(
      testDb(),
      { id: queued!.id, idempotency_key: queued!.idempotencyKey, template_key: 'appt_confirmed_client', locale: 'fr', payload: {} },
      { toAddress: '+237655001001', recipientUserId: client.id, appointmentId: null, businessId: null },
    )

    expect(fallbackId).toBeTruthy()
    const rows = await rowsFor(logicalKey)
    expect(rows.map((r) => r.channel)).toEqual(['sms', 'whatsapp'])
    const fallback = rows.find((r) => r.channel === 'sms')
    expect(fallback?.idempotency_key).toBe(`${logicalKey}:sms`)
    // The link is what makes the trail explain why an SMS exists.
    expect(fallback?.fallback_of).toBe(queued!.id)
  })

  it('is a no-op if the fallback was already queued', async () => {
    const client = await aClient()
    const logicalKey = `appt:${client.id}:fallback-twice`
    const [queued] = await enqueue(testDb(), {
      templateKey: 'appt_confirmed_client',
      logicalKey,
      recipientUserId: client.id,
      addresses: ADDRESSES,
      locale: 'fr',
    })
    const original = {
      id: queued!.id,
      idempotency_key: queued!.idempotencyKey,
      template_key: 'appt_confirmed_client',
      locale: 'fr',
      payload: {},
    }
    const params = { toAddress: '+237655001001', recipientUserId: client.id, appointmentId: null, businessId: null }

    await enqueueFallback(testDb(), original, params)
    const second = await enqueueFallback(testDb(), original, params)

    expect(second).toBeNull()
    expect(await rowsFor(logicalKey)).toHaveLength(2)
  })
})

describe('cancelForAppointment', () => {
  /** A real appointment, so the cancel is exercised through the column it filters on. */
  async function anAppointment(): Promise<{ appointmentId: string; clientId: string }> {
    const business = await createTestBusiness({ kycStatus: 'VALIDE' })
    const client = await aClient()
    const startsAt = new Date(Date.now() + 48 * 3_600_000)
    const result = await testDb().query<{ id: string }>(
      `INSERT INTO appointments (
         public_ref, business_id, client_user_id, service_id, service_name_snapshot,
         duration_minutes, price_xaf, buffer_minutes, client_name_snapshot, client_phone_snapshot,
         status, starts_at, ends_at
       )
       VALUES ($1, $2, $3, $4, 'Coupe', 30, 5000, 10, 'Client Test', '+237699000000', 'CONFIRME', $5, $6)
       RETURNING id`,
      [`KLN-${unique()}`, business.businessId, client.id, business.serviceId, startsAt, new Date(startsAt.getTime() + 1_800_000)],
    )
    return { appointmentId: result.rows[0]!.id, clientId: client.id }
  }

  // §15: scheduled reminders are cancelled when the appointment changes status, and are not sent
  // for one that is cancelled, declined, finished or a no-show.
  it('cancels the queued reminders of an appointment', async () => {
    const { appointmentId, clientId } = await anAppointment()
    const logicalKey = `appt:${appointmentId}:reminder_h2`
    await enqueue(testDb(), {
      templateKey: 'appt_reminder_h2',
      logicalKey,
      recipientUserId: clientId,
      addresses: ADDRESSES,
      locale: 'fr',
      appointmentId,
      scheduledFor: new Date(Date.now() + 3_600_000),
    })

    const cancelled = await cancelForAppointment(testDb(), appointmentId)

    expect(cancelled).toBe(1)
    expect((await rowsFor(logicalKey))[0]?.status).toBe('cancelled')
  })

  // Something already sent must stay sent: the history of what went out has to stay true.
  it('leaves a sent notification alone', async () => {
    const { appointmentId, clientId } = await anAppointment()
    const logicalKey = `appt:${appointmentId}:already-sent`
    const [queued] = await enqueue(testDb(), {
      templateKey: 'appt_reminder_h2',
      logicalKey,
      recipientUserId: clientId,
      addresses: ADDRESSES,
      locale: 'fr',
      appointmentId,
    })
    await markSent(testDb(), queued!.id, null)

    const cancelled = await cancelForAppointment(testDb(), appointmentId)

    expect(cancelled).toBe(0)
    expect((await rowsFor(logicalKey))[0]?.status).toBe('sent')
  })

  // The filter takes a list so a status change can cancel the reminders without touching, say, a
  // queued confirmation that is still legitimate.
  it('can cancel only the named templates', async () => {
    const { appointmentId, clientId } = await anAppointment()
    const reminderKey = `appt:${appointmentId}:reminder_24h`
    const confirmKey = `appt:${appointmentId}:confirmed`
    for (const [templateKey, logicalKey] of [
      ['appt_reminder_24h', reminderKey],
      ['appt_confirmed_client', confirmKey],
    ] as const) {
      await enqueue(testDb(), {
        templateKey,
        logicalKey,
        recipientUserId: clientId,
        addresses: ADDRESSES,
        locale: 'fr',
        appointmentId,
      })
    }

    const cancelled = await cancelForAppointment(testDb(), appointmentId, ['appt_reminder_24h'])

    expect(cancelled).toBe(1)
    expect((await rowsFor(reminderKey))[0]?.status).toBe('cancelled')
    expect((await rowsFor(confirmKey))[0]?.status).toBe('queued')
  })
})

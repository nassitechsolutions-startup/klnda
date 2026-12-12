import { createHmac } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { createVerifiedClientSession, unique } from '../helpers/fixtures.js'
import { buildTestApp, TEST_ZINDUA_WEBHOOK_SECRET } from '../helpers/testApp.js'
import { testDb } from '../helpers/testDb.js'

function sign(body: string, secret: string): string {
  return createHmac('sha256', secret).update(body, 'utf8').digest('hex')
}

// The SasPay payment webhook is covered in webhooksSaspay.test.ts.

describe('POST /api/webhooks/whatsapp (§15)', () => {
  interface QueuedWhatsApp {
    notificationId: string
    providerRef: string
    idempotencyKey: string
  }

  async function aSentWhatsAppMessage(templateKey = 'appt_confirmed_client'): Promise<QueuedWhatsApp> {
    const db = testDb()
    const { app } = buildTestApp()
    const client = await createVerifiedClientSession(app)
    const providerRef = `wamid.${unique()}`
    const idempotencyKey = `appt:${unique()}:${templateKey}:whatsapp`

    const inserted = await db.query<{ id: string }>(
      `INSERT INTO notifications (channel, template_key, recipient_user_id, to_address, locale, payload,
                                  idempotency_key, status, provider_ref, sent_at)
       VALUES ('whatsapp', $1, $2, '+237653456789', 'fr', '{}'::jsonb, $3, 'sent', $4, now())
       RETURNING id`,
      [templateKey, client.id, idempotencyKey, providerRef],
    )
    const notificationId = inserted.rows[0]?.id
    if (!notificationId) throw new Error('notification insert returned no row')
    return { notificationId, providerRef, idempotencyKey }
  }

  function signedZindua(app: ReturnType<typeof buildTestApp>['app'], payload: unknown, secret = TEST_ZINDUA_WEBHOOK_SECRET) {
    const body = JSON.stringify(payload)
    return app.inject({
      method: 'POST',
      url: '/api/webhooks/whatsapp',
      payload: body,
      // Zindua formats the value as `sha256=…`, which the verifier accepts.
      headers: { 'content-type': 'application/json', 'x-zindua-signature': `sha256=${sign(body, secret)}` },
    })
  }

  async function notificationRow(id: string) {
    const result = await testDb().query<{ status: string; delivered_at: Date | null; error: string | null }>(
      'SELECT status, delivered_at, error FROM notifications WHERE id = $1',
      [id],
    )
    const row = result.rows[0]
    if (!row) throw new Error('notification not found')
    return row
  }

  // A forged delivery status would not move money, but it would let a stranger make the platform
  // send SMS fallbacks at our expense.
  it('refuses an unsigned callback', async () => {
    const { app } = buildTestApp()
    const { providerRef } = await aSentWhatsAppMessage()

    const response = await app.inject({
      method: 'POST',
      url: '/api/webhooks/whatsapp',
      headers: { 'content-type': 'application/json' },
      payload: JSON.stringify({ event: 'email.failed', data: { channel: 'whatsapp', messageId: providerRef } }),
    })

    expect(response.statusCode).toBe(401)
  })

  // §5.8: delivered_at is what the 120-second rule reads. Recording it is what stops the fallback
  // firing for a message that did arrive.
  it('records a delivery acknowledgement', async () => {
    const { app } = buildTestApp()
    const { notificationId, providerRef } = await aSentWhatsAppMessage()

    const response = await signedZindua(app, { event: 'email.delivered', data: { channel: 'whatsapp', messageId: providerRef } })

    expect(response.statusCode).toBe(200)
    const row = await notificationRow(notificationId)
    expect(row.delivered_at).not.toBeNull()
    expect(row.status).toBe('sent')
  })

  // SMS off (decision of 2026-12-04): the callback records the failure and arms nothing.
  it('arms no SMS fallback when SMS is turned off', async () => {
    const { app } = buildTestApp({ smsEnabled: false })
    const { notificationId, providerRef } = await aSentWhatsAppMessage()

    const response = await signedZindua(app, {
      event: 'email.failed',
      data: { channel: 'whatsapp', messageId: providerRef, reason: 'no whatsapp account' },
    })

    expect(response.statusCode).toBe(200)
    expect(response.json()).toMatchObject({ status: 'failed', fallbackQueued: false })
    expect((await notificationRow(notificationId)).status).toBe('failed')
    const fallback = await testDb().query('SELECT 1 FROM notifications WHERE fallback_of = $1', [notificationId])
    expect(fallback.rows).toHaveLength(0)
  })

  // §15: a failed status is one of the four triggers that arm the SMS fallback.
  it('arms the SMS fallback on a failed delivery', async () => {
    const { app } = buildTestApp()
    const { notificationId, providerRef } = await aSentWhatsAppMessage()

    const response = await signedZindua(app, {
      event: 'email.failed',
      data: { channel: 'whatsapp', messageId: providerRef, reason: 'no whatsapp account' },
    })

    expect(response.statusCode).toBe(200)
    expect(response.json()).toMatchObject({ status: 'failed', fallbackQueued: true })
    expect((await notificationRow(notificationId)).status).toBe('failed')

    // §15: the fallback is a separate SMS row, linked by fallback_of, keyed ':sms'.
    const fallback = await testDb().query<{ channel: string; idempotency_key: string }>(
      'SELECT channel, idempotency_key FROM notifications WHERE fallback_of = $1',
      [notificationId],
    )
    expect(fallback.rows[0]?.channel).toBe('sms')
    expect(fallback.rows[0]?.idempotency_key).toMatch(/:sms$/)
  })

  // The ':sms' key is UNIQUE, so a redelivered failure cannot queue a second SMS.
  it('does not queue a second SMS when the failure is redelivered', async () => {
    const { app } = buildTestApp()
    const { notificationId, providerRef } = await aSentWhatsAppMessage()
    const payload = { event: 'email.failed', data: { channel: 'whatsapp', messageId: providerRef } }

    await signedZindua(app, payload)
    const second = await signedZindua(app, payload)

    expect(second.statusCode).toBe(200)
    const fallbacks = await testDb().query('SELECT 1 FROM notifications WHERE fallback_of = $1', [notificationId])
    expect(fallbacks.rows).toHaveLength(1)
  })

  // Zindua sends e-mail failures through the same `email.failed` event, telling the two apart by
  // data.channel. An e-mail that bounced must not arm a WhatsApp message's SMS fallback.
  it('ignores an email failure', async () => {
    const { app } = buildTestApp()
    const { notificationId, providerRef } = await aSentWhatsAppMessage()

    const response = await signedZindua(app, { event: 'email.failed', data: { channel: 'email', messageId: providerRef } })

    expect(response.statusCode).toBe(200)
    expect(response.json()).toMatchObject({ status: 'ignored', reason: 'not-whatsapp' })
    expect((await notificationRow(notificationId)).status).toBe('sent')
  })

  // Guessing 'failed' would send an SMS for a message that may well have arrived.
  it('changes nothing on an unrecognised event', async () => {
    const { app } = buildTestApp()
    const { notificationId, providerRef } = await aSentWhatsAppMessage()

    const response = await signedZindua(app, { event: 'email.queued', data: { channel: 'whatsapp', messageId: providerRef } })

    expect(response.statusCode).toBe(200)
    expect((await notificationRow(notificationId)).status).toBe('sent')
  })

  it('accepts a callback for a message it does not have', async () => {
    const { app } = buildTestApp()

    const response = await signedZindua(app, { event: 'email.failed', data: { channel: 'whatsapp', messageId: 'wamid.unknown' } })

    expect(response.statusCode).toBe(200)
    expect(response.json()).toMatchObject({ status: 'ignored' })
  })
})

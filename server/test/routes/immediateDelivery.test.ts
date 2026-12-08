import { describe, expect, it, vi } from 'vitest'
import { enqueue } from '../../src/lib/notifications/queue.js'
import { createVerifiedClientSession } from '../helpers/fixtures.js'
import { testDb } from '../helpers/testDb.js'
import { buildTestApp } from '../helpers/testApp.js'

// Reported: WhatsApp messages took up to fifteen minutes (the queue's cadence). What a request
// queues is now sent before it answers. These read the effect through the real app and its hooks.
describe('messages a request queues', () => {
  async function appQueuing(templateKey: 'appt_confirmed_client' | 'password_reset', delivered: string[][]) {
    const order: string[] = []
    const { app } = buildTestApp({
      immediateDelivery: async (ids) => {
        await new Promise((resolve) => setTimeout(resolve, 30))
        delivered.push(ids)
        order.push('sent')
      },
    })
    // The route first: an app that has answered a request (the session below) takes no new route.
    let client = { id: '', email: '' }
    app.post('/__test/queue', async (request) => {
      await enqueue(testDb(), {
        templateKey,
        logicalKey: `test:${templateKey}:${Date.now()}:${Math.random()}`,
        recipientUserId: client.id,
        addresses: { whatsapp: '+237699000001', email: client.email },
        locale: 'fr',
      })
      // As the routes that queue messages do: send them, then answer.
      await request.sendQueuedMessages()
      order.push('answered')
      return { ok: true }
    })
    client = await createVerifiedClientSession(app)
    return { app, order }
  }

  it('are sent before the request answers', async () => {
    const delivered: string[][] = []
    const { app, order } = await appQueuing('appt_confirmed_client', delivered)

    const response = await app.inject({ method: 'POST', url: '/__test/queue' })
    order.push('response received')

    expect(response.statusCode).toBe(200)
    expect(delivered).toHaveLength(1)
    expect(delivered[0]?.length).toBeGreaterThan(0)
    // Sent before the answer: after it, Cloud Run takes the processor away.
    expect(order).toEqual(['sent', 'answered', 'response received'])
  })

  // Including the password-reset e-mail: its link lives thirty minutes, as long as the scheduler's
  // cadence, so left to the queue it could arrive expired. Its route keeps the timing equal instead
  // (auth.ts RESET_ANSWER_MS; the timing tests in test/routes/auth.test.ts).
  it('including the password-reset e-mail', async () => {
    const delivered: string[][] = []
    const { app } = await appQueuing('password_reset', delivered)

    await app.inject({ method: 'POST', url: '/__test/queue' })

    expect(delivered).toHaveLength(1)
  })

  it('does not fail the request when the immediate sending fails: the message stays queued', async () => {
    const { app } = buildTestApp({ immediateDelivery: vi.fn(async () => Promise.reject(new Error('provider down'))) })
    let client = { id: '', email: '' }
    app.post('/__test/queue', async (request) => {
      await enqueue(testDb(), { templateKey: 'appt_confirmed_client', logicalKey: `test:fail:${Date.now()}`, recipientUserId: client.id, addresses: { whatsapp: '+237699000001', email: client.email }, locale: 'fr' })
      await request.sendQueuedMessages()
      return { ok: true }
    })
    client = await createVerifiedClientSession(app)

    const response = await app.inject({ method: 'POST', url: '/__test/queue' })

    expect(response.statusCode).toBe(200)
    const row = (await testDb().query("SELECT status FROM notifications WHERE recipient_user_id = $1 AND template_key = 'appt_confirmed_client'", [client.id])).rows[0]
    expect(row?.status).toBe('queued')
  })
})

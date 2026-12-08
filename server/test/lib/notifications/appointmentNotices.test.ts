/**
 * The §15 appointment notices, tested through the routes that must trigger them.
 *
 * Asserting on the queue rather than on a mocked helper is the point: these notices existed as
 * keys in the matrix for a long time while no route ever queued one, so a test that stubbed the
 * helper would have passed throughout. What matters is that a row lands in `notifications`.
 */
import { describe, expect, it } from 'vitest'
import {
  createAdminSession,
  createBusinessOwnerSession,
  createOwnerSession,
  createTestBusiness,
  createVerifiedClientSession,
} from '../../helpers/fixtures.js'
import { buildTestApp } from '../../helpers/testApp.js'
import { testDb } from '../../helpers/testDb.js'

/** A Monday far enough out that the 24-hour cancellation window of §7.6 is never the reason
 *  a test fails, and that no closure fixture overlaps it. */
const A_FUTURE_MONDAY = '2027-03-01'

interface QueuedNotice {
  template_key: string
  channel: string
  to_address: string
  payload: Record<string, unknown>
  recipient_user_id: string | null
}

async function noticesFor(appointmentId: string, templateKey?: string): Promise<QueuedNotice[]> {
  const result = await testDb().query<QueuedNotice>(
    `SELECT template_key, channel, to_address, payload, recipient_user_id
       FROM notifications
      WHERE appointment_id = $1 AND ($2::text IS NULL OR template_key = $2)
      ORDER BY template_key, channel`,
    [appointmentId, templateKey ?? null],
  )
  return result.rows
}

/** A business with a bookable slot, plus a signed-in client who has just requested one. */
async function aRequestedAppointment() {
  const { app } = buildTestApp()
  const business = await createTestBusiness({ kycStatus: 'VALIDE' })
  const client = await createVerifiedClientSession(app)

  // A future Monday at mid-morning, comfortably inside the Mon–Sat 08:00–19:00 fixture hours.
  // The endpoint takes a local date and time rather than an instant, because §12 reasons about
  // the business's own day.
  const created = await app.inject({
    method: 'POST',
    url: '/api/appointments',
    headers: { cookie: client.cookie },
    payload: { businessSlug: business.slug, serviceId: business.serviceId, date: A_FUTURE_MONDAY, time: '10:00' },
  })
  if (created.statusCode !== 201) throw new Error(`booking failed: ${created.statusCode} ${created.body}`)

  const owner = await createOwnerSession(app, business.ownerEmail)
  return { app, business, client, owner, appointmentId: created.json().id as string }
}

describe('appointment request notices (§15)', () => {
  // Both sides, for different reasons: the business has a decision to make, the client is waiting.
  it('notifies the business and acknowledges to the client', async () => {
    const { appointmentId } = await aRequestedAppointment()

    const business = await noticesFor(appointmentId, 'appt_requested_business')
    const client = await noticesFor(appointmentId, 'appt_requested_client')

    // Business gets WhatsApp + e-mail (§15 said SMS; no SMS sender, decision of 2026-12-04); client
    // gets WhatsApp (SMS is its fallback where SMS is on, queued later).
    expect(business.map((n) => n.channel).sort()).toEqual(['email', 'whatsapp'])
    expect(client.map((n) => n.channel)).toEqual(['whatsapp'])
  })

  // The business cannot act on "someone booked something": §15 asks for client, service and slot.
  it('gives the business what it needs to decide', async () => {
    const { appointmentId } = await aRequestedAppointment()

    const payload = (await noticesFor(appointmentId, 'appt_requested_business'))[0]?.payload ?? {}

    expect(payload.clientName).toBeTruthy()
    expect(payload.serviceName).toBe('Coupe')
    expect(payload.slot).toBeTruthy()
    expect(payload.publicRef).toMatch(/^KLN-/)
  })
})

describe('appointment decision notices (§15)', () => {
  it('tells the client when the business confirms, with the address', async () => {
    const { app, owner, appointmentId } = await aRequestedAppointment()

    const response = await app.inject({
      method: 'POST',
      url: `/api/pro/appointments/${appointmentId}/confirm`,
      headers: { cookie: owner.cookie },
    })
    expect(response.statusCode).toBe(200)

    const notices = await noticesFor(appointmentId, 'appt_confirmed_client')
    expect(notices).toHaveLength(1)
    // §15 is explicit about the address: the client is about to travel to it.
    expect(notices[0]?.payload.businessAddress).toBeTruthy()
    expect(notices[0]?.payload.slot).toBeTruthy()
  })

  // §7.4 makes the reason mandatory so the client is never refused without one. The notice has to
  // carry it, or the requirement stops at the database.
  it('carries the reason when the business declines', async () => {
    const { app, owner, appointmentId } = await aRequestedAppointment()

    await app.inject({
      method: 'POST',
      url: `/api/pro/appointments/${appointmentId}/decline`,
      headers: { cookie: owner.cookie },
      payload: { reason: 'Nous sommes complets ce jour-là.' },
    })

    const notices = await noticesFor(appointmentId, 'appt_declined_client')
    expect(notices).toHaveLength(1)
    expect(notices[0]?.payload.declineReason).toBe('Nous sommes complets ce jour-là.')
  })

  // The client has to accept the proposal, so the message must say which slot it is.
  it('quotes the proposed slot when the business proposes another time', async () => {
    const { app, owner, appointmentId } = await aRequestedAppointment()

    const response = await app.inject({
      method: 'POST',
      url: `/api/pro/appointments/${appointmentId}/propose`,
      headers: { cookie: owner.cookie },
      payload: { date: A_FUTURE_MONDAY, time: '14:00' },
    })
    expect(response.statusCode).toBe(200)

    const notices = await noticesFor(appointmentId, 'appt_proposed_client')
    expect(notices).toHaveLength(1)
    expect(notices[0]?.payload.proposedSlot).toBeTruthy()
  })
})

describe('client-initiated notices (§15)', () => {
  it('tells the business its slot is free again when the client cancels', async () => {
    const { app, client, appointmentId } = await aRequestedAppointment()

    const response = await app.inject({
      method: 'POST',
      url: `/api/appointments/${appointmentId}/cancel`,
      headers: { cookie: client.cookie },
    })
    expect(response.statusCode).toBe(200)

    const notices = await noticesFor(appointmentId, 'appt_cancelled_business')
    // WhatsApp + e-mail (+ in-app, which is never queued): §15 said SMS, see the matrix.
    expect(notices.map((n) => n.channel).sort()).toEqual(['email', 'whatsapp'])
    expect(notices[0]?.payload.slot).toBeTruthy()
  })

  // This endpoint changes no status, so the notice is the entire point of it: without one the
  // request is recorded and nobody ever hears about it.
  it('notifies the business of a reschedule request', async () => {
    const { app, client, appointmentId } = await aRequestedAppointment()

    const response = await app.inject({
      method: 'POST',
      url: `/api/appointments/${appointmentId}/reschedule`,
      headers: { cookie: client.cookie },
    })
    expect(response.statusCode).toBe(200)

    const notices = await noticesFor(appointmentId, 'appt_reschedule_requested')
    // WhatsApp + e-mail to the business (§15 said SMS only; decision of 2026-12-04).
    expect(notices.map((n) => n.channel).sort()).toEqual(['email', 'whatsapp'])
    for (const notice of notices) expect(notice.payload.currentSlot).toBeTruthy()
  })
})

describe('notice idempotency (§5.8)', () => {
  // A double-clicked button or a retried request must not send twice. The UNIQUE idempotency key
  // is what enforces it, and this proves the key is actually distinct per event.
  it('does not queue a second confirmation for the same appointment', async () => {
    const { app, owner, appointmentId } = await aRequestedAppointment()
    const url = `/api/pro/appointments/${appointmentId}/confirm`

    await app.inject({ method: 'POST', url, headers: { cookie: owner.cookie } })
    // The second call is refused by the state machine, but even if it were not, the key would hold.
    await app.inject({ method: 'POST', url, headers: { cookie: owner.cookie } })

    expect(await noticesFor(appointmentId, 'appt_confirmed_client')).toHaveLength(1)
  })

  // Each event gets its own key, so a request and its confirmation coexist rather than one
  // silently suppressing the other.
  it('keeps the request and the confirmation as separate notices', async () => {
    const { app, owner, appointmentId } = await aRequestedAppointment()
    await app.inject({ method: 'POST', url: `/api/pro/appointments/${appointmentId}/confirm`, headers: { cookie: owner.cookie } })

    const keys = new Set((await noticesFor(appointmentId)).map((n) => n.template_key))

    expect(keys.has('appt_requested_business')).toBe(true)
    expect(keys.has('appt_requested_client')).toBe(true)
    expect(keys.has('appt_confirmed_client')).toBe(true)
  })
})

describe('a notice failure never fails the request', () => {
  // Confirming is the business's decision and it is already written. Losing the notice is bad;
  // turning a successful confirmation into a 500 is worse, and would also leave the appointment
  // confirmed while telling the business it failed.
  it('still confirms when the notification table rejects the insert', async () => {
    const { app, owner, appointmentId } = await aRequestedAppointment()
    // A template_key the matrix does not know would throw inside enqueue; simulate the same class
    // of failure by removing the column the insert needs.
    await testDb().query('ALTER TABLE notifications RENAME COLUMN payload TO payload_tmp')
    try {
      const response = await app.inject({
        method: 'POST',
        url: `/api/pro/appointments/${appointmentId}/confirm`,
        headers: { cookie: owner.cookie },
      })

      expect(response.statusCode).toBe(200)
      const status = await testDb().query<{ status: string }>('SELECT status FROM appointments WHERE id = $1', [appointmentId])
      expect(status.rows[0]?.status).toBe('CONFIRME')
    } finally {
      await testDb().query('ALTER TABLE notifications RENAME COLUMN payload_tmp TO payload')
    }
  })
})

describe('business notices (§15)', () => {
  async function kycNoticesFor(businessId: string, templateKey: string) {
    const result = await testDb().query<QueuedNotice>(
      `SELECT template_key, channel, to_address, payload, recipient_user_id
         FROM notifications WHERE business_id = $1 AND template_key = $2`,
      [businessId, templateKey],
    )
    return result.rows
  }

  // §9.0's confirmation screen promises "réponse sous 48 heures ouvrées"; this is the message that
  // puts that promise somewhere the owner can find after closing the tab.
  it('acknowledges a submitted dossier by e-mail (§9.0)', async () => {
    const { app } = buildTestApp()
    const owner = await createBusinessOwnerSession(app)
    const categorySlug = `cat-${Date.now()}`
    await testDb().query(
      `INSERT INTO business_categories (slug, name_fr, name_en, icon, position, is_active) VALUES ($1, 'Test ' || $1::text, 'Test', 'scissors', 0, true)`,
      [categorySlug],
    )
    const pdf = 'data:application/pdf;base64,JVBERi0xLjQKJcO0wrfDkgo='

    const submitted = await app.inject({
      method: 'POST',
      url: '/api/pro/onboarding/submit',
      headers: { cookie: owner.cookie },
      payload: {
        name: 'Salon Éclat',
        categorySlug,
        phone: '+237 6 99 12 34 56',
        address: 'Rue Njo-Njo',
        area: 'Bonapriso',
        city: 'Douala',
        email: `contact-${Date.now()}@klnda.test`,
        logo: null,
        rccm: { dataUrl: pdf, mimeType: 'application/pdf' },
        niu: { dataUrl: pdf, mimeType: 'application/pdf' },
        rccmNumber: 'RC/DLA/2024/B/1187',
        niuNumber: 'P042800001K',
      },
    })
    expect(submitted.statusCode).toBe(201)

    const notices = await kycNoticesFor(submitted.json().id, 'kyc_submitted')
    // §15 routes this one by e-mail only: it is an acknowledgement, not something to interrupt a
    // phone for.
    expect(notices.map((n) => n.channel)).toEqual(['email'])
    expect(notices[0]?.payload.publicRef).toMatch(/^KL-/)
  })

  it('tells the owner when the dossier is validated', async () => {
    const { app } = buildTestApp()
    const business = await createTestBusiness({ kycStatus: 'ATTENTE' })
    const { cookie } = await createAdminSession(app)

    const response = await app.inject({
      method: 'POST',
      url: `/api/admin/businesses/${business.businessId}/validate`,
      headers: { cookie },
    })
    expect(response.statusCode).toBe(200)

    const notices = await kycNoticesFor(business.businessId, 'kyc_approved')
    expect(notices.map((n) => n.channel)).toEqual(['email'])
    expect(notices[0]?.payload.bookingSlug).toBe(business.slug)
  })

  // §9.4 makes the reason mandatory so the owner knows what to fix. The notice must carry it.
  it('carries the reason when the dossier is rejected', async () => {
    const { app } = buildTestApp()
    const business = await createTestBusiness({ kycStatus: 'ATTENTE' })
    const { cookie } = await createAdminSession(app)

    await app.inject({
      method: 'POST',
      url: `/api/admin/businesses/${business.businessId}/reject`,
      headers: { cookie },
      payload: { reason: 'Document illisible' },
    })

    const notices = await kycNoticesFor(business.businessId, 'kyc_rejected')
    expect(notices).toHaveLength(1)
    expect(notices[0]?.payload.reason).toBe('Document illisible')
  })

  it('carries the reason and the duration on a suspension', async () => {
    const { app } = buildTestApp()
    const business = await createTestBusiness({ kycStatus: 'VALIDE' })
    const { cookie } = await createAdminSession(app)

    await app.inject({
      method: 'POST',
      url: `/api/admin/businesses/${business.businessId}/suspend`,
      headers: { cookie },
      payload: { reason: 'Activité hors périmètre', duration: '7' },
    })

    const notices = await kycNoticesFor(business.businessId, 'biz_suspended')
    expect(notices).toHaveLength(1)
    expect(notices[0]?.payload.reason).toBe('Activité hors périmètre')
    // A dated suspension renders differently from "jusqu'à révision", so the date must be there.
    expect(notices[0]?.payload.until).toBeTruthy()
  })

  // §9.6 #1: banning cancels every upcoming appointment, and those clients were expecting to
  // turn up. Before this, the route cancelled them and told nobody.
  it('tells the owner and every affected client when a business is banned', async () => {
    const { app, business, appointmentId } = await aRequestedAppointment()
    const { cookie } = await createAdminSession(app)

    const response = await app.inject({
      method: 'POST',
      url: `/api/admin/businesses/${business.businessId}/ban`,
      headers: { cookie },
    })
    expect(response.statusCode).toBe(200)

    expect(await kycNoticesFor(business.businessId, 'biz_banned')).toHaveLength(1)
    const clientNotices = await noticesFor(appointmentId, 'appt_cancelled_client')
    expect(clientNotices.map((n) => n.channel)).toEqual(['whatsapp'])
    expect(clientNotices[0]?.payload.reason).toBeTruthy()
  })
})

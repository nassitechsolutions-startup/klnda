import { describe, expect, it } from 'vitest'
import { purgeOldInAppNotifications } from '../../src/lib/jobs/runJobs.js'
import { notifyAdminsOfSubmission, notifyKycSubmitted } from '../../src/lib/notifications/businessNotices.js'
import { enqueue } from '../../src/lib/notifications/queue.js'
import { createAdminSession, createOwnerSession, createTestBusiness, createVerifiedClientSession } from '../helpers/fixtures.js'
import { testDb } from '../helpers/testDb.js'
import { buildTestApp } from '../helpers/testApp.js'

type Bell = { items: { id: string; kind: string; payload: Record<string, unknown>; readAt: string | null }[]; unread: number }

async function bell(app: ReturnType<typeof buildTestApp>['app'], cookie: string): Promise<Bell> {
  const response = await app.inject({ method: 'GET', url: '/api/me/notifications', headers: { cookie } })
  expect(response.statusCode).toBe(200)
  return response.json() as Bell
}

async function confirmFor(client: { id: string; email: string }, key = `appt:test-${Date.now()}-${Math.random()}:confirmed_client`) {
  await enqueue(testDb(), {
    templateKey: 'appt_confirmed_client',
    logicalKey: key,
    recipientUserId: client.id,
    addresses: { whatsapp: '+237699000001', email: client.email },
    locale: 'fr',
    payload: { businessName: 'Salon Éclat', serviceName: 'Coupe', slot: 'lundi 8 déc. à 10:00', publicRef: 'RDV-1', businessPhone: '+237699112233', businessAddress: 'Rue Njo-Njo' },
  })
}

// Reported: confirmations, cancellations and changes arrived by WhatsApp and e-mail but nowhere in
// the site. Each now also shows under the bell of the person concerned.
describe('the bell (GET /api/me/notifications)', () => {
  it('shows a confirmation to the client it is for, unread, with the fields the text needs', async () => {
    const { app } = buildTestApp()
    const client = await createVerifiedClientSession(app)
    await confirmFor(client)

    const { items, unread } = await bell(app, client.cookie)

    expect(unread).toBe(1)
    expect(items[0]).toMatchObject({ kind: 'appt_confirmed_client', readAt: null, payload: { businessName: 'Salon Éclat', serviceName: 'Coupe', publicRef: 'RDV-1' } })
    // Kept short on personal data: no phone, no address.
    expect(items[0]?.payload).not.toHaveProperty('businessPhone')
    expect(items[0]?.payload).not.toHaveProperty('businessAddress')
  })

  it('shows one notification per event, however many channels and retries', async () => {
    const { app } = buildTestApp()
    const client = await createVerifiedClientSession(app)
    await confirmFor(client, 'appt:same:confirmed_client')
    await confirmFor(client, 'appt:same:confirmed_client')

    expect((await bell(app, client.cookie)).items).toHaveLength(1)
  })

  // Secrets and things that are not news yet never show there.
  it('never shows a login code, a reset link or a reminder queued ahead', async () => {
    const { app } = buildTestApp()
    const client = await createVerifiedClientSession(app)
    const base = { recipientUserId: client.id, locale: 'fr' as const }
    await enqueue(testDb(), { ...base, templateKey: 'phone_otp', logicalKey: `otp:${client.id}`, addresses: { whatsapp: '+237699000001' }, payload: { code: '123456' } })
    await enqueue(testDb(), { ...base, templateKey: 'password_reset', logicalKey: `reset:${client.id}`, addresses: { email: client.email }, payload: { resetUrl: 'https://klnda.cm/x?token=secret' } })
    await enqueue(testDb(), { ...base, templateKey: 'appt_reminder_h2', logicalKey: `rem:${client.id}`, addresses: { whatsapp: '+237699000001' }, scheduledFor: new Date(Date.now() + 86_400_000) })

    expect(await bell(app, client.cookie)).toEqual({ items: [], unread: 0 })
  })

  it('answers 401 without a session', async () => {
    const { app } = buildTestApp()
    expect((await app.inject({ method: 'GET', url: '/api/me/notifications' })).statusCode).toBe(401)
  })
})

describe('marking read (POST /api/me/notifications/read)', () => {
  it('marks the given notifications, or all of them', async () => {
    const { app } = buildTestApp()
    const client = await createVerifiedClientSession(app)
    await confirmFor(client)
    await confirmFor(client)
    const [first] = (await bell(app, client.cookie)).items

    await app.inject({ method: 'POST', url: '/api/me/notifications/read', headers: { cookie: client.cookie }, payload: { ids: [first!.id] } })
    expect((await bell(app, client.cookie)).unread).toBe(1)

    await app.inject({ method: 'POST', url: '/api/me/notifications/read', headers: { cookie: client.cookie }, payload: {} })
    expect((await bell(app, client.cookie)).unread).toBe(0)
  })

  // The control defeated: someone else's notification id, from a stolen link or a guess.
  it('never reads or marks someone else’s notifications', async () => {
    const { app } = buildTestApp()
    const owner = await createVerifiedClientSession(app)
    const other = await createVerifiedClientSession(app)
    await confirmFor(owner)
    const [mine] = (await bell(app, owner.cookie)).items

    const response = await app.inject({ method: 'POST', url: '/api/me/notifications/read', headers: { cookie: other.cookie }, payload: { ids: [mine!.id] } })

    expect(response.json()).toEqual({ marked: 0 })
    expect((await bell(app, owner.cookie)).unread).toBe(1)
    expect((await bell(app, other.cookie)).items).toHaveLength(0)
  })

  it('refuses ids that are not ids, and unknown fields', async () => {
    const { app } = buildTestApp()
    const client = await createVerifiedClientSession(app)
    const notUuid = await app.inject({ method: 'POST', url: '/api/me/notifications/read', headers: { cookie: client.cookie }, payload: { ids: ["' OR 1=1 --"] } })
    const extra = await app.inject({ method: 'POST', url: '/api/me/notifications/read', headers: { cookie: client.cookie }, payload: { userId: 'x' } })
    expect(notUuid.statusCode).toBe(400)
    expect(extra.statusCode).toBe(400)
  })
})

describe('the back-office bell', () => {
  it('tells every admin that a business file waits for review', async () => {
    const { app } = buildTestApp()
    const admin = await createAdminSession(app)
    const { businessId } = await createTestBusiness()

    await notifyAdminsOfSubmission(testDb(), businessId, 1)

    const { items } = await bell(app, admin.cookie)
    expect(items.some((item) => item.kind === 'admin_kyc_submitted')).toBe(true)
  })

  // Review finding: the verification page re-sends the owner's acknowledgement each time it is
  // opened, and the admins were told of a "new file" each time, even for a validated business.
  it('is not told again when the owner merely opens the verification page', async () => {
    const { app } = buildTestApp()
    const admin = await createAdminSession(app)
    const { businessId, ownerEmail } = await createTestBusiness()
    const owner = await createOwnerSession(app, ownerEmail)

    await notifyKycSubmitted(testDb(), businessId, 1)
    await app.inject({ method: 'GET', url: '/api/pro/verification', headers: { cookie: owner.cookie } })

    expect((await bell(app, admin.cookie)).items.some((item) => item.kind === 'admin_kyc_submitted')).toBe(false)
  })

  it('does not show it to the business owner', async () => {
    const { app } = buildTestApp()
    const { businessId, ownerEmail } = await createTestBusiness()
    const owner = await createOwnerSession(app, ownerEmail)

    await notifyAdminsOfSubmission(testDb(), businessId, 1)

    expect((await bell(app, owner.cookie)).items.some((item) => item.kind === 'admin_kyc_submitted')).toBe(false)
  })
})

describe('retention', () => {
  it('removes notifications older than three months, and keeps the recent ones', async () => {
    const { app } = buildTestApp()
    const client = await createVerifiedClientSession(app)
    await confirmFor(client)
    await confirmFor(client)
    const [old] = (await bell(app, client.cookie)).items
    await testDb().query("UPDATE in_app_notifications SET created_at = now() - interval '91 days' WHERE id = $1", [old!.id])

    await purgeOldInAppNotifications(testDb())

    expect((await bell(app, client.cookie)).items).toHaveLength(1)
  })
})

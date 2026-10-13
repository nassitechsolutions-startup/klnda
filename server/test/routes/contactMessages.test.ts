import { describe, expect, it } from 'vitest'
import { PUBLIC_SUBMISSIONS_PER_WINDOW } from '../../src/lib/contactMessages.js'
import { createAdminSession, createVerifiedClientSession } from '../helpers/fixtures.js'
import { buildTestApp } from '../helpers/testApp.js'
import { testDb } from '../helpers/testDb.js'

const VALID = { name: 'Aline Mbarga', email: 'aline@exemple.cm', body: 'Bonjour, une question sur ma réservation.' }

/** Each case needs its own source address, since the ceiling is counted per IP. */
function fromIp(ip: string) {
  return { 'x-forwarded-for': ip }
}

async function post(app: ReturnType<typeof buildTestApp>['app'], payload: Record<string, unknown>, ip: string) {
  return await app.inject({ method: 'POST', url: '/api/contact-messages', payload, headers: fromIp(ip) })
}

describe('POST /api/contact-messages', () => {
  // §16 places this under "Public": the contact form is on a page nobody has to sign in to reach.
  it('accepts a message with no session', async () => {
    const { app } = buildTestApp()

    const response = await post(app, VALID, '203.0.113.1')

    expect(response.statusCode).toBe(201)
    expect(response.json().id).toBeTruthy()
  })

  it('stores the message as new, with the source address for abuse handling', async () => {
    const { app } = buildTestApp()

    const response = await post(app, VALID, '203.0.113.2')
    const { id } = response.json()

    // host() rather than a text cast: an inet renders its netmask, so the cast gives
    // "203.0.113.2/32" and comparing against the bare address would fail for the wrong reason.
    const stored = await testDb().query<{ status: string; source_ip: string; user_agent: string | null; name: string }>(
      'SELECT status, host(source_ip) AS source_ip, user_agent, name FROM contact_messages WHERE id = $1',
      [id],
    )
    expect(stored.rows[0]?.status).toBe('new')
    expect(stored.rows[0]?.source_ip).toBe('203.0.113.2')
    expect(stored.rows[0]?.name).toBe('Aline Mbarga')
  })

  // The sender has no business reading back a stored message, and echoing the body would make an
  // unauthenticated endpoint a trivial reflection surface.
  it('answers with the id alone', async () => {
    const { app } = buildTestApp()

    const response = await post(app, VALID, '203.0.113.3')

    expect(Object.keys(response.json())).toEqual(['id'])
  })

  it.each([
    ['a missing name', { ...VALID, name: '' }],
    ['a blank body', { ...VALID, body: '   ' }],
    ['a malformed address', { ...VALID, email: 'pas-une-adresse' }],
    ['an over-long body', { ...VALID, body: 'x'.repeat(4001) }],
  ])('rejects %s', async (_label, payload) => {
    const { app } = buildTestApp()

    const response = await post(app, payload, '203.0.113.4')

    expect(response.statusCode).toBe(400)
  })

  // This is the one write anyone on the internet can perform. Unbounded, a script buries real
  // messages under noise, which is a denial of service against the support process.
  it('refuses once the per-IP ceiling is reached, and only for that address', async () => {
    const { app } = buildTestApp()
    const ip = '203.0.113.50'

    for (let i = 0; i < PUBLIC_SUBMISSIONS_PER_WINDOW; i++) {
      const allowed = await post(app, VALID, ip)
      expect(allowed.statusCode).toBe(201)
    }

    const refused = await post(app, VALID, ip)
    expect(refused.statusCode).toBe(429)
    expect(refused.json()).toMatchObject({ error: { code: 'CONTACT_RATE_LIMITED' } })

    // A different sender is unaffected: the limit is per address, not global.
    const other = await post(app, VALID, '203.0.113.51')
    expect(other.statusCode).toBe(201)
  })
})

describe('GET /api/admin/contact-messages', () => {
  it('requires an admin session', async () => {
    const { app } = buildTestApp()

    const anonymous = await app.inject({ method: 'GET', url: '/api/admin/contact-messages' })
    expect(anonymous.statusCode).toBe(401)

    const client = await createVerifiedClientSession(app)
    const asClient = await app.inject({ method: 'GET', url: '/api/admin/contact-messages', headers: { cookie: client.cookie } })
    expect(asClient.statusCode).toBe(403)
  })

  it('lists messages newest first with the unread count', async () => {
    const { app } = buildTestApp()
    const admin = await createAdminSession(app)
    const older = await post(app, { ...VALID, name: 'Premier' }, '203.0.113.10')
    const newer = await post(app, { ...VALID, name: 'Second' }, '203.0.113.11')

    // received_at defaults to now(), which inside one transaction is the transaction's start
    // time and therefore identical for both rows. The timestamps are set explicitly so this
    // tests the ORDER BY rather than the tiebreaker.
    await testDb().query("UPDATE contact_messages SET received_at = now() - interval '1 hour' WHERE id = $1", [older.json().id])
    await testDb().query("UPDATE contact_messages SET received_at = now() WHERE id = $1", [newer.json().id])

    const response = await app.inject({ method: 'GET', url: '/api/admin/contact-messages', headers: { cookie: admin.cookie } })

    expect(response.statusCode).toBe(200)
    const names = response.json().messages.map((m: { name: string }) => m.name)
    expect(names.indexOf('Second')).toBeLessThan(names.indexOf('Premier'))
    expect(response.json().unreadCount).toBeGreaterThanOrEqual(2)
  })

  // Without the id tiebreaker these two could swap between requests, which would make a paginated
  // inbox show a duplicate and skip a message.
  it('orders deterministically when two messages share an instant', async () => {
    const { app } = buildTestApp()
    const admin = await createAdminSession(app)
    await post(app, { ...VALID, name: 'Simultane A' }, '203.0.113.14')
    await post(app, { ...VALID, name: 'Simultane B' }, '203.0.113.15')

    const first = await app.inject({ method: 'GET', url: '/api/admin/contact-messages', headers: { cookie: admin.cookie } })
    const second = await app.inject({ method: 'GET', url: '/api/admin/contact-messages', headers: { cookie: admin.cookie } })

    expect(first.json().messages.map((m: { id: string }) => m.id)).toEqual(second.json().messages.map((m: { id: string }) => m.id))
  })

  it('filters by status', async () => {
    const { app } = buildTestApp()
    const admin = await createAdminSession(app)
    const created = await post(app, { ...VALID, name: 'À traiter' }, '203.0.113.12')
    const { id } = created.json()

    await app.inject({
      method: 'PATCH',
      url: `/api/admin/contact-messages/${id}`,
      headers: { cookie: admin.cookie },
      payload: { status: 'done' },
    })

    const done = await app.inject({ method: 'GET', url: '/api/admin/contact-messages?status=done', headers: { cookie: admin.cookie } })
    const unread = await app.inject({ method: 'GET', url: '/api/admin/contact-messages?status=new', headers: { cookie: admin.cookie } })

    expect(done.json().messages.map((m: { id: string }) => m.id)).toContain(id)
    expect(unread.json().messages.map((m: { id: string }) => m.id)).not.toContain(id)
  })

  // The badge has to keep showing how many are unread while the admin is looking at the Traités
  // filter, so the count is over the whole table rather than the filtered view.
  it('counts unread over the whole table, not the filtered view', async () => {
    const { app } = buildTestApp()
    const admin = await createAdminSession(app)
    await post(app, VALID, '203.0.113.13')

    const filtered = await app.inject({ method: 'GET', url: '/api/admin/contact-messages?status=done', headers: { cookie: admin.cookie } })

    expect(filtered.json().unreadCount).toBeGreaterThanOrEqual(1)
  })
})

describe('PATCH /api/admin/contact-messages/:id', () => {
  async function createMessage(app: ReturnType<typeof buildTestApp>['app'], ip: string): Promise<string> {
    const created = await post(app, VALID, ip)
    return created.json().id as string
  }

  it('requires an admin session', async () => {
    const { app } = buildTestApp()
    const client = await createVerifiedClientSession(app)
    const id = await createMessage(app, '203.0.113.20')

    const response = await app.inject({
      method: 'PATCH',
      url: `/api/admin/contact-messages/${id}`,
      headers: { cookie: client.cookie },
      payload: { status: 'read' },
    })

    expect(response.statusCode).toBe(403)
  })

  // §13.3: the trail is the row. read_at records that it was read, handled_at and handled_by who
  // dealt with it and when.
  it('marks a message read and records when', async () => {
    const { app } = buildTestApp()
    const admin = await createAdminSession(app)
    const id = await createMessage(app, '203.0.113.21')

    const response = await app.inject({
      method: 'PATCH',
      url: `/api/admin/contact-messages/${id}`,
      headers: { cookie: admin.cookie },
      payload: { status: 'read' },
    })

    expect(response.json().status).toBe('read')
    const stored = await testDb().query<{ read_at: Date | null }>('SELECT read_at FROM contact_messages WHERE id = $1', [id])
    expect(stored.rows[0]?.read_at).not.toBeNull()
  })

  it('marks a message handled and records who did it', async () => {
    const { app } = buildTestApp()
    const admin = await createAdminSession(app)
    const id = await createMessage(app, '203.0.113.22')

    const response = await app.inject({
      method: 'PATCH',
      url: `/api/admin/contact-messages/${id}`,
      headers: { cookie: admin.cookie },
      payload: { status: 'done' },
    })

    expect(response.json().status).toBe('done')
    const stored = await testDb().query<{ handled_at: Date | null; handled_by: string | null; read_at: Date | null }>(
      'SELECT handled_at, handled_by, read_at FROM contact_messages WHERE id = $1',
      [id],
    )
    expect(stored.rows[0]?.handled_at).not.toBeNull()
    expect(stored.rows[0]?.handled_by).toBe(admin.id)
    // An admin cannot handle a message without having read it, so leaving read_at null would make
    // the trail claim otherwise.
    expect(stored.rows[0]?.read_at).not.toBeNull()
  })

  // Re-reading a handled message must not drag it back into the unhandled pile.
  it('refuses to move a handled message back to read', async () => {
    const { app } = buildTestApp()
    const admin = await createAdminSession(app)
    const id = await createMessage(app, '203.0.113.23')

    await app.inject({
      method: 'PATCH',
      url: `/api/admin/contact-messages/${id}`,
      headers: { cookie: admin.cookie },
      payload: { status: 'done' },
    })
    const response = await app.inject({
      method: 'PATCH',
      url: `/api/admin/contact-messages/${id}`,
      headers: { cookie: admin.cookie },
      payload: { status: 'read' },
    })

    expect(response.statusCode).toBe(409)
  })

  // A double click is harmless rather than an error the admin has to interpret.
  it('accepts done twice', async () => {
    const { app } = buildTestApp()
    const admin = await createAdminSession(app)
    const id = await createMessage(app, '203.0.113.24')

    for (let i = 0; i < 2; i++) {
      const response = await app.inject({
        method: 'PATCH',
        url: `/api/admin/contact-messages/${id}`,
        headers: { cookie: admin.cookie },
        payload: { status: 'done' },
      })
      expect(response.statusCode).toBe(200)
    }
  })

  it('rejects a status the enum does not have', async () => {
    const { app } = buildTestApp()
    const admin = await createAdminSession(app)
    const id = await createMessage(app, '203.0.113.25')

    const response = await app.inject({
      method: 'PATCH',
      url: `/api/admin/contact-messages/${id}`,
      headers: { cookie: admin.cookie },
      payload: { status: 'archived' },
    })

    expect(response.statusCode).toBe(400)
  })

  it('404s on an unknown message', async () => {
    const { app } = buildTestApp()
    const admin = await createAdminSession(app)

    const response = await app.inject({
      method: 'PATCH',
      url: '/api/admin/contact-messages/00000000-0000-0000-0000-000000000000',
      headers: { cookie: admin.cookie },
      payload: { status: 'read' },
    })

    expect(response.statusCode).toBe(404)
  })
})

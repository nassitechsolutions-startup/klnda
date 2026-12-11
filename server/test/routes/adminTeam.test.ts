import bcrypt from 'bcryptjs'
import { describe, expect, it } from 'vitest'
import { createAdminSession, createVerifiedClientSession, unique } from '../helpers/fixtures.js'
import { buildTestApp, sessionCookieHeader } from '../helpers/testApp.js'
import { testDb } from '../helpers/testDb.js'
import { markFailed, markSent } from '../../src/lib/notifications/queue.js'

const SUPERADMIN_CODE = 'KLNDA-TEST-CODE'

/** The code is stored hashed and never returned, so a test has to plant a known one. */
async function setSuperadminCode(code: string) {
  await testDb().query('UPDATE platform_settings SET superadmin_code_hash = $1 WHERE id = 1', [await bcrypt.hash(code, 8)])
}

function newAdminPayload(overrides: Record<string, unknown> = {}) {
  return { fullName: 'Serge Fomba', email: `serge-${unique()}@klnda.test`, superadminCode: SUPERADMIN_CODE, ...overrides }
}

describe('GET /api/admin/admins', () => {
  it('requires an admin session', async () => {
    const { app } = buildTestApp()

    const anonymous = await app.inject({ method: 'GET', url: '/api/admin/admins' })
    expect(anonymous.statusCode).toBe(401)

    const client = await createVerifiedClientSession(app)
    const asClient = await app.inject({ method: 'GET', url: '/api/admin/admins', headers: { cookie: client.cookie } })
    expect(asClient.statusCode).toBe(403)
  })

  it('lists admins with their role and last sign-in, and no credentials', async () => {
    const { app } = buildTestApp()
    const admin = await createAdminSession(app, 'superadmin')

    const response = await app.inject({ method: 'GET', url: '/api/admin/admins', headers: { cookie: admin.cookie } })

    expect(response.statusCode).toBe(200)
    const found = response.json().admins.find((a: { id: string }) => a.id === admin.id)
    expect(found).toMatchObject({ email: admin.email, role: 'superadmin' })
    expect(response.payload).not.toMatch(/password|hash|temp_/i)
  })
})

describe('POST /api/admin/admins', () => {
  it('creates an admin that must change its password on first sign-in', async () => {
    const { app } = buildTestApp()
    const admin = await createAdminSession(app, 'superadmin')
    await setSuperadminCode(SUPERADMIN_CODE)
    const payload = newAdminPayload()

    const response = await app.inject({
      method: 'POST',
      url: '/api/admin/admins',
      headers: { cookie: admin.cookie },
      payload,
    })

    expect(response.statusCode).toBe(201)
    expect(response.json().admin).toMatchObject({ fullName: 'Serge Fomba', email: payload.email, role: 'admin', lastLoginAt: null })

    const stored = await testDb().query<{ must_change_password: boolean; temp_password_expires_at: Date | null }>(
      'SELECT must_change_password, temp_password_expires_at FROM users WHERE email = $1',
      [payload.email],
    )
    // §6.5: "Première connexion : changement de mot de passe obligatoire et non contournable."
    expect(stored.rows[0]?.must_change_password).toBe(true)
    expect(stored.rows[0]?.temp_password_expires_at).not.toBeNull()
  })

  // The defect: the invitation stored the temporary password as the account's real password too, so
  // it kept working after its 72 hours, for as long as the admin never changed it.
  it('lets the temporary password sign in until it expires, and never after', async () => {
    const { app } = buildTestApp()
    const superadmin = await createAdminSession(app, 'superadmin')
    await setSuperadminCode(SUPERADMIN_CODE)
    const payload = newAdminPayload()
    await app.inject({ method: 'POST', url: '/api/admin/admins', headers: { cookie: superadmin.cookie }, payload })
    const queued = await testDb().query<{ payload: { temporaryPassword: string } }>(
      "SELECT payload FROM notifications WHERE template_key = 'admin_invite' AND to_address = $1",
      [payload.email],
    )
    const temporaryPassword = queued.rows[0]!.payload.temporaryPassword
    const signIn = () => app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: payload.email, password: temporaryPassword } })

    expect((await signIn()).statusCode).toBe(200)

    await testDb().query(`UPDATE users SET temp_password_expires_at = now() - interval '1 minute' WHERE email = $1`, [payload.email])
    const expired = await signIn()
    expect(expired.statusCode).toBe(401)
    expect(expired.json()).toEqual({ error: { code: 'INVALID_CREDENTIALS' } })
  })

  // The temporary password is a working back-office credential. Returning it would put it in the
  // browser's network log and in any proxy between the two; §6.5 sends it by e-mail.
  it('never returns the temporary password', async () => {
    const { app } = buildTestApp()
    const admin = await createAdminSession(app, 'superadmin')
    await setSuperadminCode(SUPERADMIN_CODE)

    const response = await app.inject({
      method: 'POST',
      url: '/api/admin/admins',
      headers: { cookie: admin.cookie },
      payload: newAdminPayload(),
    })

    expect(Object.keys(response.json())).toEqual(['admin'])
    expect(response.payload).not.toMatch(/password|temporaryPassword|tempPassword/i)
  })

  it('refuses a wrong superadmin code', async () => {
    const { app } = buildTestApp()
    const admin = await createAdminSession(app, 'superadmin')
    await setSuperadminCode(SUPERADMIN_CODE)

    const response = await app.inject({
      method: 'POST',
      url: '/api/admin/admins',
      headers: { cookie: admin.cookie },
      payload: newAdminPayload({ superadminCode: 'MAUVAIS-CODE' }),
    })

    expect(response.statusCode).toBe(400)
    expect(response.json()).toMatchObject({ error: { code: 'SUPERADMIN_CODE_INVALID', field: 'superadminCode' } })
  })

  it('creates nothing when the code is wrong', async () => {
    const { app } = buildTestApp()
    const admin = await createAdminSession(app, 'superadmin')
    await setSuperadminCode(SUPERADMIN_CODE)
    const payload = newAdminPayload({ superadminCode: 'MAUVAIS-CODE' })

    await app.inject({ method: 'POST', url: '/api/admin/admins', headers: { cookie: admin.cookie }, payload })

    const stored = await testDb().query<{ n: string }>('SELECT count(*)::int AS n FROM users WHERE email = $1', [payload.email])
    expect(Number(stored.rows[0]?.n)).toBe(0)
  })

  // §6.5 checks identity before the code, and the frontend shows the three errors in that order.
  // Checking the code first would tell an attacker which half of the form was wrong.
  it('reports a malformed identity before looking at the code', async () => {
    const { app } = buildTestApp()
    const admin = await createAdminSession(app, 'superadmin')
    await setSuperadminCode(SUPERADMIN_CODE)

    const response = await app.inject({
      method: 'POST',
      url: '/api/admin/admins',
      headers: { cookie: admin.cookie },
      payload: newAdminPayload({ email: 'pas-une-adresse', superadminCode: 'MAUVAIS-CODE' }),
    })

    expect(response.json().error.field).toBe('email')
  })

  it('refuses an address that already has an account', async () => {
    const { app } = buildTestApp()
    const admin = await createAdminSession(app, 'superadmin')
    await setSuperadminCode(SUPERADMIN_CODE)

    const response = await app.inject({
      method: 'POST',
      url: '/api/admin/admins',
      headers: { cookie: admin.cookie },
      payload: newAdminPayload({ email: admin.email }),
    })

    expect(response.statusCode).toBe(409)
    expect(response.json()).toMatchObject({ error: { code: 'EMAIL_TAKEN' } })
  })

  it('journals the creation', async () => {
    const { app } = buildTestApp()
    const admin = await createAdminSession(app, 'superadmin')
    await setSuperadminCode(SUPERADMIN_CODE)

    await app.inject({ method: 'POST', url: '/api/admin/admins', headers: { cookie: admin.cookie }, payload: newAdminPayload() })

    // Queried by action rather than "the latest row": created_at is now(), which inside one
    // transaction is constant, so ordering between two entries from the same request chain is
    // arbitrary.
    const log = await testDb().query<{ target_type: string }>(
      "SELECT target_type FROM moderation_log WHERE actor_user_id = $1 AND action = 'admin_create'",
      [admin.id],
    )
    expect(log.rows).toHaveLength(1)
    expect(log.rows[0]?.target_type).toBe('admin')
  })

  it('requires an admin session', async () => {
    const { app } = buildTestApp()
    const client = await createVerifiedClientSession(app)

    const response = await app.inject({
      method: 'POST',
      url: '/api/admin/admins',
      headers: { cookie: client.cookie },
      payload: newAdminPayload(),
    })

    expect(response.statusCode).toBe(403)
  })
})

describe('DELETE /api/admin/admins/:id', () => {
  async function createRemovableAdmin(app: ReturnType<typeof buildTestApp>['app'], cookie: string): Promise<string> {
    await setSuperadminCode(SUPERADMIN_CODE)
    const created = await app.inject({ method: 'POST', url: '/api/admin/admins', headers: { cookie }, payload: newAdminPayload() })
    return created.json().admin.id as string
  }

  it('archives the account and revokes its sessions immediately', async () => {
    const { app } = buildTestApp()
    const admin = await createAdminSession(app, 'superadmin')
    const targetId = await createRemovableAdmin(app, admin.cookie)
    // A live session to revoke, as a real admin who had signed in would have.
    // Two parameters rather than reusing $1: Postgres infers one type per placeholder, and using
    // the same one as a uuid and inside a string concatenation makes the inference fail.
    await testDb().query('INSERT INTO sessions (user_id, refresh_hash) VALUES ($1, $2)', [targetId, `hash-${targetId}`])

    const response = await app.inject({ method: 'DELETE', url: `/api/admin/admins/${targetId}`, headers: { cookie: admin.cookie } })

    expect(response.statusCode).toBe(204)
    const stored = await testDb().query<{ deleted_at: Date | null; status: string }>(
      'SELECT deleted_at, status FROM users WHERE id = $1',
      [targetId],
    )
    // Archived rather than deleted (§17 subtlety #9), so the moderation log keeps pointing at a
    // real row.
    expect(stored.rows[0]?.deleted_at).not.toBeNull()
    expect(stored.rows[0]?.status).toBe('deleted')

    // "Retirer un admin révoque son accès immédiatement (sessions comprises)" (§6.5). Revoked
    // rather than deleted, so the row stays for audit and carries a timestamp.
    const sessions = await testDb().query<{ n: string }>(
      'SELECT count(*)::int AS n FROM sessions WHERE user_id = $1 AND revoked_at IS NULL',
      [targetId],
    )
    expect(Number(sessions.rows[0]?.n)).toBe(0)
  })

  it('removes the account from the list', async () => {
    const { app } = buildTestApp()
    const admin = await createAdminSession(app, 'superadmin')
    const targetId = await createRemovableAdmin(app, admin.cookie)

    await app.inject({ method: 'DELETE', url: `/api/admin/admins/${targetId}`, headers: { cookie: admin.cookie } })

    const list = await app.inject({ method: 'GET', url: '/api/admin/admins', headers: { cookie: admin.cookie } })
    expect(list.json().admins.map((a: { id: string }) => a.id)).not.toContain(targetId)
  })

  // §6.5: a superadmin cannot be removed from the UI. The frontend hides the button; a hidden
  // button is not an access control.
  it('refuses to remove a superadmin', async () => {
    const { app } = buildTestApp()
    const actor = await createAdminSession(app, 'superadmin')
    const other = await createAdminSession(app, 'superadmin')

    const response = await app.inject({ method: 'DELETE', url: `/api/admin/admins/${other.id}`, headers: { cookie: actor.cookie } })

    expect(response.statusCode).toBe(403)
  })

  // Would lock the session out mid-request and, if they were the last one, lock everyone out of
  // the back-office. Since §2 is enforced only a superadmin reaches this route's body, and a
  // superadmin cannot be removed: the route's own self-check stays as a last line behind those.
  it('refuses an ordinary admin removing themselves', async () => {
    const { app } = buildTestApp()
    const admin = await createAdminSession(app, 'admin')

    const response = await app.inject({ method: 'DELETE', url: `/api/admin/admins/${admin.id}`, headers: { cookie: admin.cookie } })

    expect(response.statusCode).toBe(403)
  })

  it('refuses a superadmin removing themselves, and leaves the account in place', async () => {
    const { app } = buildTestApp()
    const superadmin = await createAdminSession(app, 'superadmin')

    const response = await app.inject({ method: 'DELETE', url: `/api/admin/admins/${superadmin.id}`, headers: { cookie: superadmin.cookie } })

    expect(response.statusCode).toBe(403)
    const stored = await testDb().query<{ deleted_at: Date | null }>('SELECT deleted_at FROM users WHERE id = $1', [superadmin.id])
    expect(stored.rows[0]?.deleted_at).toBeNull()
  })

  it('404s on an unknown account and on a non-admin one', async () => {
    const { app } = buildTestApp()
    const admin = await createAdminSession(app, 'superadmin')
    const client = await createVerifiedClientSession(app)

    const unknown = await app.inject({
      method: 'DELETE',
      url: '/api/admin/admins/00000000-0000-0000-0000-000000000000',
      headers: { cookie: admin.cookie },
    })
    expect(unknown.statusCode).toBe(404)

    const notAnAdmin = await app.inject({ method: 'DELETE', url: `/api/admin/admins/${client.id}`, headers: { cookie: admin.cookie } })
    expect(notAnAdmin.statusCode).toBe(404)
  })

  it('journals the removal', async () => {
    const { app } = buildTestApp()
    const admin = await createAdminSession(app, 'superadmin')
    const targetId = await createRemovableAdmin(app, admin.cookie)

    await app.inject({ method: 'DELETE', url: `/api/admin/admins/${targetId}`, headers: { cookie: admin.cookie } })

    const log = await testDb().query<{ n: string }>(
      "SELECT count(*)::int AS n FROM moderation_log WHERE actor_user_id = $1 AND action = 'admin_remove' AND target_id = $2",
      [admin.id, targetId],
    )
    expect(Number(log.rows[0]?.n)).toBe(1)
  })
})

describe('the admin invitation e-mail (spec §6.5)', () => {
  // The temporary password has to reach the new admin somehow. §6.5 says by e-mail, and the queue
  // is what sends e-mail — before this, an admin was created and could never be told its password.
  it('queues an invitation carrying the temporary password', async () => {
    const { app } = buildTestApp()
    await setSuperadminCode(SUPERADMIN_CODE)
    const { cookie } = await createAdminSession(app, 'superadmin')
    const email = `invited-${unique()}@klnda.test`

    const response = await app.inject({
      method: 'POST',
      url: '/api/admin/admins',
      headers: { cookie },
      payload: { fullName: 'Nouvel Admin', email, superadminCode: SUPERADMIN_CODE },
    })
    expect(response.statusCode).toBe(201)

    const queued = await testDb().query<{ channel: string; to_address: string; payload: Record<string, unknown> }>(
      "SELECT channel, to_address, payload FROM notifications WHERE template_key = 'admin_invite' AND to_address = $1",
      [email],
    )
    // §15 routes admin_invite by e-mail only: a back-office password has no business in an SMS.
    expect(queued.rows).toHaveLength(1)
    expect(queued.rows[0]?.channel).toBe('email')
    expect(typeof queued.rows[0]?.payload.temporaryPassword).toBe('string')

    // And still not in the response: returning it would put a working credential into a browser's
    // network log and into any proxy between the two.
    expect(response.payload).not.toMatch(/temporaryPassword/i)
  })

  // The credential must not outlive its delivery. markSent clears it in the same statement that
  // marks the row sent, so it cannot survive a crash between the two (ASVS L3 V14).
  it('clears the password from the queue row once the message is sent', async () => {
    const { app } = buildTestApp()
    await setSuperadminCode(SUPERADMIN_CODE)
    const { cookie } = await createAdminSession(app, 'superadmin')
    const email = `invited-${unique()}@klnda.test`
    await app.inject({
      method: 'POST',
      url: '/api/admin/admins',
      headers: { cookie },
      payload: { fullName: 'Nouvel Admin', email, superadminCode: SUPERADMIN_CODE },
    })
    const id = (
      await testDb().query<{ id: string }>("SELECT id FROM notifications WHERE template_key = 'admin_invite' AND to_address = $1", [email])
    ).rows[0]?.id
    if (!id) throw new Error('invitation was not queued')

    await markSent(testDb(), id, 'provider-ref-1')

    const row = (
      await testDb().query<{ payload: Record<string, unknown>; status: string; provider_ref: string | null }>(
        'SELECT payload, status, provider_ref FROM notifications WHERE id = $1',
        [id],
      )
    ).rows[0]
    expect(row?.status).toBe('sent')
    // The rest of the row is intact: only the payload is emptied.
    expect(row?.provider_ref).toBe('provider-ref-1')
    expect(row?.payload).toEqual({})
  })

  // The defect: with the e-mail provider refusing (an unfunded account, seen in production), the
  // invitation failed and its temporary password stayed in the queue row for good.
  it('clears the password from the queue row when the message fails too', async () => {
    const { app } = buildTestApp()
    await setSuperadminCode(SUPERADMIN_CODE)
    const { cookie } = await createAdminSession(app, 'superadmin')
    const email = `invited-${unique()}@klnda.test`
    await app.inject({
      method: 'POST',
      url: '/api/admin/admins',
      headers: { cookie },
      payload: { fullName: 'Nouvel Admin', email, superadminCode: SUPERADMIN_CODE },
    })
    const id = (
      await testDb().query<{ id: string }>("SELECT id FROM notifications WHERE template_key = 'admin_invite' AND to_address = $1", [email])
    ).rows[0]?.id
    if (!id) throw new Error('invitation was not queued')

    await markFailed(testDb(), id, 'Zindua rejected a email send with HTTP 402 (PAYMENT_REQUIRED)')

    const row = (
      await testDb().query<{ payload: Record<string, unknown>; status: string; error: string }>(
        'SELECT payload, status, error FROM notifications WHERE id = $1',
        [id],
      )
    ).rows[0]
    expect(row?.status).toBe('failed')
    expect(row?.error).toContain('402')
    expect(row?.payload).toEqual({})
  })

  // An ordinary notification keeps its payload: it is not a credential, and nothing is gained by
  // throwing away what a human looking at the queue would want to read.
  it('leaves an ordinary payload alone', async () => {
    const db = testDb()
    const inserted = await db.query<{ id: string }>(
      `INSERT INTO notifications (channel, template_key, to_address, locale, payload, idempotency_key)
       VALUES ('email', 'kyc_approved', $1, 'fr', '{"businessName":"Salon"}'::jsonb, $2)
       RETURNING id`,
      [`kyc-${unique()}@klnda.test`, `kyc:${unique()}:approved:email`],
    )
    const id = inserted.rows[0]?.id
    if (!id) throw new Error('notification insert returned no row')

    await markSent(db, id, null)

    const row = (
      await db.query<{ payload: Record<string, unknown> }>('SELECT payload FROM notifications WHERE id = $1', [id])
    ).rows[0]
    expect(row?.payload).toEqual({ businessName: 'Salon' })
  })
})

describe("an invited admin's temporary password (spec §6.5)", () => {
  /** Invites an admin and returns its address and the temporary password the invitation carries. */
  async function invite(app: ReturnType<typeof buildTestApp>['app']) {
    const superadmin = await createAdminSession(app, 'superadmin')
    await setSuperadminCode(SUPERADMIN_CODE)
    const payload = newAdminPayload()
    await app.inject({ method: 'POST', url: '/api/admin/admins', headers: { cookie: superadmin.cookie }, payload })
    const queued = await testDb().query<{ payload: { temporaryPassword: string } }>(
      "SELECT payload FROM notifications WHERE template_key = 'admin_invite' AND to_address = $1",
      [payload.email],
    )
    return { email: payload.email, temporaryPassword: queued.rows[0]!.payload.temporaryPassword }
  }
  const signIn = (app: ReturnType<typeof buildTestApp>['app'], email: string, password: string) =>
    app.inject({ method: 'POST', url: '/api/auth/login', payload: { email, password } })
  const NEW_PASSWORD = 'GoodPassw0rd12'

  // Failing closed: a temporary password with no expiry is not a temporary password that never ends.
  it('is refused when it has no expiry at all', async () => {
    const { app } = buildTestApp()
    const { email, temporaryPassword } = await invite(app)
    await testDb().query('UPDATE users SET temp_password_expires_at = NULL WHERE email = $1', [email])

    expect((await signIn(app, email, temporaryPassword)).statusCode).toBe(401)
  })

  // The review's finding: a reset left the invitation's password working next to the new one.
  it('stops working once the admin resets their password by e-mail, and the forced change remains', async () => {
    const { app, resetEmails } = buildTestApp()
    const { email, temporaryPassword } = await invite(app)
    await app.inject({ method: 'POST', url: '/api/auth/forgot-password', payload: { email } })
    const token = await resetEmails.lastResetToken()
    const reset = await app.inject({
      method: 'POST',
      url: '/api/auth/reset-password',
      payload: { token, password: 'chosen-by-reset-1', passwordConfirm: 'chosen-by-reset-1' },
    })
    expect(reset.statusCode).toBe(200)

    expect((await signIn(app, email, temporaryPassword)).statusCode).toBe(401)
    const withNew = await signIn(app, email, 'chosen-by-reset-1')
    expect(withNew.statusCode).toBe(200)
    expect(withNew.json()).toEqual({ nextStep: 'change-password' })
  })

  it('tells an admin whose temporary password expired mid-session to use the reset', async () => {
    const { app } = buildTestApp()
    const { email, temporaryPassword } = await invite(app)
    const session = await signIn(app, email, temporaryPassword)
    await testDb().query(`UPDATE users SET temp_password_expires_at = now() - interval '1 minute' WHERE email = $1`, [email])

    const change = await app.inject({
      method: 'POST',
      url: '/api/auth/change-password',
      headers: { cookie: sessionCookieHeader(session) },
      payload: { currentPassword: temporaryPassword, newPassword: NEW_PASSWORD, newPasswordConfirm: NEW_PASSWORD },
    })

    expect(change.statusCode).toBe(400)
    expect(change.json()).toEqual({ error: { code: 'TEMP_PASSWORD_EXPIRED', field: 'currentPassword' } })
  })

  // Two changes racing with the same temporary password (the admin, and someone holding the
  // intercepted invitation): exactly one wins.
  it('lets only one of two simultaneous changes with the same current password through', async () => {
    const { app } = buildTestApp()
    const { email, temporaryPassword } = await invite(app)
    const session = await signIn(app, email, temporaryPassword)
    const cookie = sessionCookieHeader(session)

    const attempts = await Promise.all(
      [NEW_PASSWORD, 'OtherPassw0rd34'].map((newPassword) =>
        app.inject({
          method: 'POST',
          url: '/api/auth/change-password',
          headers: { cookie },
          payload: { currentPassword: temporaryPassword, newPassword, newPasswordConfirm: newPassword },
        }),
      ),
    )

    expect(attempts.map((a) => a.statusCode).sort()).toEqual([200, 400])
  })
})

describe('POST /api/admin/admins/:id/reinvite (spec §6.5)', () => {
  type App = ReturnType<typeof buildTestApp>['app']

  /** A superadmin session, an invited admin who never activated, and the first temporary password. */
  async function setup(app: App) {
    const superadmin = await createAdminSession(app, 'superadmin')
    await setSuperadminCode(SUPERADMIN_CODE)
    const payload = newAdminPayload()
    const created = await app.inject({ method: 'POST', url: '/api/admin/admins', headers: { cookie: superadmin.cookie }, payload })
    const id = created.json().admin.id as string
    await pastCooldown(id)
    return { superadmin, id, email: payload.email, firstPassword: await latestInvitePassword(payload.email) }
  }

  /** Moves the last issue back past the one-minute cooldown, as if it was sent an hour ago. */
  async function pastCooldown(id: string) {
    await testDb().query(`UPDATE users SET temp_password_expires_at = temp_password_expires_at - interval '1 hour' WHERE id = $1`, [id])
  }

  async function latestInvitePassword(email: string): Promise<string> {
    const queued = await testDb().query<{ payload: { temporaryPassword: string } }>(
      `SELECT payload FROM notifications
        WHERE template_key = 'admin_invite' AND to_address = $1 AND status = 'queued'
        ORDER BY created_at DESC, id DESC LIMIT 1`,
      [email],
    )
    return queued.rows[0]!.payload.temporaryPassword
  }

  const reinvite = (app: App, cookie: string, id: string, superadminCode = SUPERADMIN_CODE) =>
    app.inject({ method: 'POST', url: `/api/admin/admins/${id}/reinvite`, headers: { cookie }, payload: { superadminCode } })
  const signIn = (app: App, email: string, password: string) =>
    app.inject({ method: 'POST', url: '/api/auth/login', payload: { email, password } })

  it('lists an invited admin as pending until they choose their own password', async () => {
    const { app } = buildTestApp()
    const { superadmin, id } = await setup(app)

    const list = await app.inject({ method: 'GET', url: '/api/admin/admins', headers: { cookie: superadmin.cookie } })
    const admins = list.json().admins as { id: string; invitePending: boolean }[]
    expect(admins.find((a) => a.id === id)?.invitePending).toBe(true)
    expect(admins.find((a) => a.id === superadmin.id)?.invitePending).toBe(false)
  })

  it('issues a new temporary password that signs in, and retires the previous one', async () => {
    const { app } = buildTestApp()
    const { superadmin, id, email, firstPassword } = await setup(app)

    const response = await reinvite(app, superadmin.cookie, id)

    expect(response.statusCode).toBe(200)
    expect(response.json().admin).toMatchObject({ id, invitePending: true })
    expect(response.payload).not.toMatch(/password|temporaryPassword/i)
    const secondPassword = await latestInvitePassword(email)
    expect(secondPassword).not.toBe(firstPassword)
    expect((await signIn(app, email, firstPassword)).statusCode).toBe(401)
    expect((await signIn(app, email, secondPassword)).statusCode).toBe(200)
  })

  // The admin whose 72 hours ran out is the case this exists for.
  it('gives an expired invitation a fresh 72 hours', async () => {
    const { app } = buildTestApp()
    const { superadmin, id, email } = await setup(app)
    await testDb().query(`UPDATE users SET temp_password_expires_at = now() - interval '1 day' WHERE id = $1`, [id])

    await reinvite(app, superadmin.cookie, id)

    const stored = await testDb().query<{ ok: boolean }>(
      `SELECT temp_password_expires_at > now() + interval '71 hours' AS ok FROM users WHERE id = $1`,
      [id],
    )
    expect(stored.rows[0]?.ok).toBe(true)
    expect((await signIn(app, email, await latestInvitePassword(email))).statusCode).toBe(200)
  })

  it('cancels and clears the previous invitation still waiting in the queue', async () => {
    const { app } = buildTestApp()
    const { superadmin, id, email } = await setup(app)

    await reinvite(app, superadmin.cookie, id)

    const rows = await testDb().query<{ status: string; payload: Record<string, unknown> }>(
      `SELECT status::text AS status, payload FROM notifications
        WHERE template_key = 'admin_invite' AND to_address = $1 ORDER BY status::text`,
      [email],
    )
    expect(rows.rows.map((r) => r.status)).toEqual(['cancelled', 'queued'])
    expect(rows.rows[0]?.payload).toEqual({})
  })

  it('ends a session opened with the previous temporary password', async () => {
    const { app } = buildTestApp()
    const { superadmin, id, email, firstPassword } = await setup(app)
    const session = await signIn(app, email, firstPassword)
    expect(session.statusCode).toBe(200)

    await reinvite(app, superadmin.cookie, id)

    const sessions = await testDb().query('SELECT 1 FROM sessions WHERE user_id = $1 AND revoked_at IS NULL', [id])
    expect(sessions.rows).toHaveLength(0)
  })

  it('refuses a wrong superadmin code and changes nothing', async () => {
    const { app } = buildTestApp()
    const { superadmin, id, email, firstPassword } = await setup(app)

    const response = await reinvite(app, superadmin.cookie, id, 'MAUVAIS-CODE')

    expect(response.statusCode).toBe(400)
    expect(response.json()).toEqual({ error: { code: 'SUPERADMIN_CODE_INVALID', field: 'superadminCode' } })
    expect(await latestInvitePassword(email)).toBe(firstPassword)
    expect((await signIn(app, email, firstPassword)).statusCode).toBe(200)
  })

  // Otherwise any admin holding the code could take over a colleague's working account.
  it('refuses an admin who already chose their own password', async () => {
    const { app } = buildTestApp()
    const { superadmin, id } = await setup(app)
    await testDb().query(`UPDATE users SET password_hash = 'x', temp_password_hash = NULL WHERE id = $1`, [id])

    const response = await reinvite(app, superadmin.cookie, id)

    expect(response.statusCode).toBe(409)
    expect(response.json()).toEqual({ error: { code: 'ADMIN_ALREADY_ACTIVE' } })
    const stored = await testDb().query<{ temp_password_hash: string | null }>('SELECT temp_password_hash FROM users WHERE id = $1', [id])
    expect(stored.rows[0]?.temp_password_hash).toBeNull()
  })

  it('refuses a superadmin, an archived admin, a non-admin and an unknown id', async () => {
    const { app } = buildTestApp()
    const { superadmin, id } = await setup(app)
    const otherSuperadmin = await createAdminSession(app, 'superadmin')
    const client = await createVerifiedClientSession(app)

    expect((await reinvite(app, superadmin.cookie, otherSuperadmin.id)).statusCode).toBe(403)
    expect((await reinvite(app, superadmin.cookie, client.id)).statusCode).toBe(404)
    expect((await reinvite(app, superadmin.cookie, '00000000-0000-0000-0000-000000000000')).statusCode).toBe(404)
    await testDb().query('UPDATE users SET deleted_at = now() WHERE id = $1', [id])
    expect((await reinvite(app, superadmin.cookie, id)).statusCode).toBe(404)
  })

  it('requires an admin session', async () => {
    const { app } = buildTestApp()
    const { id } = await setup(app)
    const client = await createVerifiedClientSession(app)

    const anonymous = await app.inject({ method: 'POST', url: `/api/admin/admins/${id}/reinvite`, payload: { superadminCode: SUPERADMIN_CODE } })
    expect(anonymous.statusCode).toBe(401)
    expect((await reinvite(app, client.cookie, id)).statusCode).toBe(403)
  })

  // A double click, or a script, must not flood the admin's mailbox with passwords that each
  // cancel the last.
  it('refuses a second invitation within a minute of the previous one', async () => {
    const { app } = buildTestApp()
    const { superadmin, id, email } = await setup(app)
    expect((await reinvite(app, superadmin.cookie, id)).statusCode).toBe(200)
    const issued = await latestInvitePassword(email)

    const again = await reinvite(app, superadmin.cookie, id)

    expect(again.statusCode).toBe(429)
    expect(again.json()).toEqual({ error: { code: 'ADMIN_INVITE_TOO_SOON' } })
    expect(await latestInvitePassword(email)).toBe(issued)
  })

  // The review's race: the loser of two resends cancelled the winner's e-mail, leaving the admin
  // with a password that did not match the stored hash.
  it('lets only one of two simultaneous resends through, and its e-mail carries the working password', async () => {
    const { app } = buildTestApp()
    const { superadmin, id, email } = await setup(app)

    const results = await Promise.all([reinvite(app, superadmin.cookie, id), reinvite(app, superadmin.cookie, id)])

    expect(results.map((r) => r.statusCode).sort()).toEqual([200, 429])
    const queued = await testDb().query("SELECT 1 FROM notifications WHERE template_key = 'admin_invite' AND to_address = $1 AND status = 'queued'", [email])
    expect(queued.rows).toHaveLength(1)
    expect((await signIn(app, email, await latestInvitePassword(email))).statusCode).toBe(200)
  })

  // A claimed row is being sent right now: flipping it to cancelled would only make the trail lie.
  it('leaves alone an invitation the worker is already sending', async () => {
    const { app } = buildTestApp()
    const { superadmin, id, email } = await setup(app)
    await testDb().query(
      `UPDATE notifications SET claimed_until = now() + interval '10 minutes'
        WHERE template_key = 'admin_invite' AND to_address = $1`,
      [email],
    )

    await reinvite(app, superadmin.cookie, id)

    const claimed = await testDb().query<{ status: string }>(
      "SELECT status::text AS status FROM notifications WHERE template_key = 'admin_invite' AND to_address = $1 AND claimed_until IS NOT NULL",
      [email],
    )
    expect(claimed.rows.map((r) => r.status)).toEqual(['queued'])
  })

  // The admin this exists for may have locked their address retrying the expired password.
  it('lifts the login lock on the invited address so the fresh password works at once', async () => {
    const { app } = buildTestApp()
    const { superadmin, id, email } = await setup(app)
    await testDb().query(
      `INSERT INTO auth_throttle (key, hits, window_start, blocked_until) VALUES ($1, 10, now(), now() + interval '15 minutes')`,
      [`login:${email.toLowerCase()}`],
    )

    await reinvite(app, superadmin.cookie, id)

    expect((await signIn(app, email, await latestInvitePassword(email))).statusCode).toBe(200)
  })

  it("writes the new invitation in the admin's own language", async () => {
    const { app } = buildTestApp()
    const { superadmin, id, email } = await setup(app)
    await testDb().query("UPDATE users SET locale = 'en' WHERE id = $1", [id])

    await reinvite(app, superadmin.cookie, id)

    const queued = await testDb().query<{ locale: string }>(
      "SELECT locale FROM notifications WHERE template_key = 'admin_invite' AND to_address = $1 AND status = 'queued'",
      [email],
    )
    expect(queued.rows.map((r) => r.locale)).toEqual(['en'])
  })

  it('journals the new invitation', async () => {
    const { app } = buildTestApp()
    const { superadmin, id } = await setup(app)

    await reinvite(app, superadmin.cookie, id)

    const log = await testDb().query(
      "SELECT 1 FROM moderation_log WHERE action = 'admin_reinvite' AND target_id = $1 AND actor_user_id = $2",
      [id, superadmin.id],
    )
    expect(log.rows).toHaveLength(1)
  })
})

describe('the superadmin code throttle', () => {
  type App = ReturnType<typeof buildTestApp>['app']
  const attempt = (app: App, cookie: string, superadminCode: string) =>
    app.inject({ method: 'POST', url: '/api/admin/admins', headers: { cookie }, payload: newAdminPayload({ superadminCode }) })

  // An admin session, or a stolen one, must not be able to guess the code at request speed.
  it('locks the code for this admin after five wrong attempts, even against the right one', async () => {
    const { app } = buildTestApp()
    const admin = await createAdminSession(app, 'superadmin')
    await setSuperadminCode(SUPERADMIN_CODE)

    for (let i = 0; i < 5; i++) expect((await attempt(app, admin.cookie, 'MAUVAIS-CODE')).statusCode).toBe(400)
    const locked = await attempt(app, admin.cookie, SUPERADMIN_CODE)

    expect(locked.statusCode).toBe(429)
    expect(locked.json()).toEqual({ error: { code: 'SUPERADMIN_CODE_RATE_LIMITED', field: 'superadminCode' } })
  })

  // The review's bypass: checking the lock, then comparing, then counting let every request
  // already in flight past the lock. The attempt is now counted before the comparison.
  it('lets no more than five guesses through when they all arrive at once', async () => {
    const { app } = buildTestApp()
    const admin = await createAdminSession(app, 'superadmin')
    await setSuperadminCode(SUPERADMIN_CODE)

    const results = await Promise.all(Array.from({ length: 10 }, () => attempt(app, admin.cookie, 'MAUVAIS-CODE')))

    expect(results.filter((r) => r.statusCode === 400)).toHaveLength(5)
    expect(results.filter((r) => r.statusCode === 429)).toHaveLength(5)
  })

  // Both superadmins: since §2 is enforced an ordinary admin is refused before the code is even
  // read, so it would never reach the count this checks.
  it('counts each admin separately', async () => {
    const { app } = buildTestApp()
    const guesser = await createAdminSession(app, 'superadmin')
    const other = await createAdminSession(app, 'superadmin')
    await setSuperadminCode(SUPERADMIN_CODE)

    for (let i = 0; i < 5; i++) expect((await attempt(app, guesser.cookie, 'MAUVAIS-CODE')).statusCode).toBe(400)
    expect((await attempt(app, guesser.cookie, SUPERADMIN_CODE)).statusCode).toBe(429)

    expect((await attempt(app, other.cookie, SUPERADMIN_CODE)).statusCode).toBe(201)
  })

  it('starts the count again after a right code', async () => {
    const { app } = buildTestApp()
    const admin = await createAdminSession(app, 'superadmin')
    await setSuperadminCode(SUPERADMIN_CODE)

    for (let i = 0; i < 4; i++) await attempt(app, admin.cookie, 'MAUVAIS-CODE')
    expect((await attempt(app, admin.cookie, SUPERADMIN_CODE)).statusCode).toBe(201)
    for (let i = 0; i < 4; i++) await attempt(app, admin.cookie, 'MAUVAIS-CODE')
    expect((await attempt(app, admin.cookie, SUPERADMIN_CODE)).statusCode).toBe(201)
  })
})

// §2: managing the admin team is the superadmin's. Before this, creating needed only the code,
// re-inviting likewise, and removing nothing at all: any admin could cut off a colleague's access.
describe('the admin team is managed by the superadmin only (spec §2)', () => {
  type App = ReturnType<typeof buildTestApp>['app']

  /** A superadmin, an ordinary admin who knows the right code, and a third admin to act on. */
  async function setup(app: App) {
    const superadmin = await createAdminSession(app, 'superadmin')
    const admin = await createAdminSession(app, 'admin')
    await setSuperadminCode(SUPERADMIN_CODE)
    const created = await app.inject({ method: 'POST', url: '/api/admin/admins', headers: { cookie: superadmin.cookie }, payload: newAdminPayload() })
    const targetId = created.json().admin.id as string
    await testDb().query('INSERT INTO sessions (user_id, refresh_hash) VALUES ($1, $2)', [targetId, `hash-${targetId}`])
    return { superadmin, admin, targetId }
  }

  it('refuses an ordinary admin creating an admin, even with the right code, and creates nothing', async () => {
    const { app } = buildTestApp()
    const { admin } = await setup(app)
    const payload = newAdminPayload()

    const response = await app.inject({ method: 'POST', url: '/api/admin/admins', headers: { cookie: admin.cookie }, payload })

    expect(response.statusCode).toBe(403)
    const stored = await testDb().query('SELECT 1 FROM users WHERE email = $1', [payload.email])
    expect(stored.rowCount).toBe(0)
  })

  it('refuses an ordinary admin removing another admin, and leaves that admin and their sessions intact', async () => {
    const { app } = buildTestApp()
    const { admin, targetId } = await setup(app)

    const response = await app.inject({ method: 'DELETE', url: `/api/admin/admins/${targetId}`, headers: { cookie: admin.cookie } })

    expect(response.statusCode).toBe(403)
    const stored = await testDb().query<{ deleted_at: Date | null }>('SELECT deleted_at FROM users WHERE id = $1', [targetId])
    expect(stored.rows[0]?.deleted_at).toBeNull()
    const sessions = await testDb().query('SELECT 1 FROM sessions WHERE user_id = $1 AND revoked_at IS NULL', [targetId])
    expect(sessions.rowCount).toBe(1)
  })

  it('refuses an ordinary admin re-sending an invitation, even with the right code', async () => {
    const { app } = buildTestApp()
    const { admin, targetId } = await setup(app)
    await testDb().query(`UPDATE users SET temp_password_expires_at = temp_password_expires_at - interval '1 hour' WHERE id = $1`, [targetId])
    const before = await testDb().query<{ temp_password_hash: string }>('SELECT temp_password_hash FROM users WHERE id = $1', [targetId])

    const response = await app.inject({
      method: 'POST',
      url: `/api/admin/admins/${targetId}/reinvite`,
      headers: { cookie: admin.cookie },
      payload: { superadminCode: SUPERADMIN_CODE },
    })

    expect(response.statusCode).toBe(403)
    const after = await testDb().query<{ temp_password_hash: string }>('SELECT temp_password_hash FROM users WHERE id = $1', [targetId])
    expect(after.rows[0]?.temp_password_hash).toBe(before.rows[0]?.temp_password_hash)
  })

  it('still lets an ordinary admin see the team', async () => {
    const { app } = buildTestApp()
    const { admin } = await setup(app)

    const response = await app.inject({ method: 'GET', url: '/api/admin/admins', headers: { cookie: admin.cookie } })

    expect(response.statusCode).toBe(200)
  })

  it('lets the superadmin remove an admin', async () => {
    const { app } = buildTestApp()
    const { superadmin, targetId } = await setup(app)

    const response = await app.inject({ method: 'DELETE', url: `/api/admin/admins/${targetId}`, headers: { cookie: superadmin.cookie } })

    expect(response.statusCode).toBe(204)
  })
})

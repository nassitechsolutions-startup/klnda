import bcrypt from 'bcryptjs'
import { describe, expect, it } from 'vitest'
import { createAdminSession, createVerifiedClientSession, unique } from '../helpers/fixtures.js'
import { buildTestApp } from '../helpers/testApp.js'
import { testDb } from '../helpers/testDb.js'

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
  // the back-office.
  it('refuses to remove oneself', async () => {
    const { app } = buildTestApp()
    const admin = await createAdminSession(app, 'admin')

    const response = await app.inject({ method: 'DELETE', url: `/api/admin/admins/${admin.id}`, headers: { cookie: admin.cookie } })

    expect(response.statusCode).toBe(403)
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

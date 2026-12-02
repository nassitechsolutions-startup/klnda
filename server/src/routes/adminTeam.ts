import bcrypt from 'bcryptjs'
import type { FastifyInstance, FastifyPluginOptions, FastifyReply, FastifyRequest } from 'fastify'
import { z } from 'zod'
import type { Queryable } from '../db.js'
import {
  adminAccountView,
  canRemoveAdmin,
  generateTemporaryPassword,
  TEMP_PASSWORD_TTL_HOURS,
  type AdminAccountRow,
} from '../lib/adminTeam.js'
import { Errors } from '../lib/errors.js'
import { enqueue } from '../lib/notifications/queue.js'
import { hashPassword } from '../lib/passwords.js'
import { isUniqueViolation } from '../lib/pgErrors.js'
import { validateEmailField, validateFullName } from '../lib/validation.js'

const SELECT_COLUMNS = 'id, full_name, email, role::text AS role, last_login_at'

const createAdminSchema = z.object({
  fullName: z.string().trim().min(1).max(160),
  email: z.string().trim().min(1).max(320),
  superadminCode: z.string().min(1).max(200),
})

export interface AdminTeamRoutesOptions extends FastifyPluginOptions {
  db: Queryable
  requireAdmin: (db: Queryable, request: FastifyRequest) => Promise<{ id: string }>
}

/**
 * Back-office › Paramètres › Équipe Admin (spec §6.5, §13.3, §16).
 *
 * An admin never self-registers. Creation needs the superadmin code, which is a platform secret:
 * it lives hashed in `platform_settings`, is never returned by any endpoint, and is compared here
 * with bcrypt rather than a string equality that would leak its length through timing.
 */
export async function adminTeamRoutes(fastify: FastifyInstance, opts: AdminTeamRoutesOptions) {
  const { db, requireAdmin } = opts

  fastify.get('/admins', async (request: FastifyRequest, reply: FastifyReply) => {
    await requireAdmin(db, request)

    const result = await db.query<AdminAccountRow>(
      `SELECT ${SELECT_COLUMNS} FROM users
        WHERE role IN ('admin','superadmin') AND deleted_at IS NULL
        ORDER BY role DESC, full_name ASC`,
      [],
    )

    reply.send({ admins: result.rows.map(adminAccountView) })
  })

  fastify.post('/admins', async (request: FastifyRequest, reply: FastifyReply) => {
    const actor = await requireAdmin(db, request)
    const body = createAdminSchema.parse(request.body)

    // §6.5 checks identity before the code, and the frontend shows the three errors in that same
    // order. Checking the code first would tell an attacker which half of the form was wrong.
    const nameError = validateFullName(body.fullName)
    if (nameError) throw Errors.validation('fullName', nameError)
    const emailError = validateEmailField(body.email)
    if (emailError) throw Errors.validation('email', emailError)

    const settings = await db.query<{ superadmin_code_hash: string }>(
      'SELECT superadmin_code_hash FROM platform_settings WHERE id = 1',
    )
    const codeHash = settings.rows[0]?.superadmin_code_hash
    if (!codeHash) throw new Error('platform_settings row id=1 is missing — run the seed')

    // bcrypt rather than ===, so a wrong code costs the same time whatever its length, and so the
    // stored value never has to be a plaintext comparison target.
    if (!(await bcrypt.compare(body.superadminCode, codeHash))) {
      throw Errors.validation('superadminCode', 'SUPERADMIN_CODE_INVALID')
    }

    const temporaryPassword = generateTemporaryPassword()
    const email = body.email.trim()

    let created
    try {
      // The temporary password goes in temp_password_hash ONLY. password_hash stays NULL until the
      // forced first change sets a real one: sign-in honours temp_password_expires_at for the
      // temporary hash alone, so a copy in password_hash would never expire.
      created = await db.query<AdminAccountRow>(
        `INSERT INTO users (
           role, full_name, email, password_hash, temp_password_hash, temp_password_expires_at,
           must_change_password, cgu_accepted_at
         )
         VALUES (
           'admin', $1, $2, NULL, $3, now() + interval '${TEMP_PASSWORD_TTL_HOURS} hours',
           true, now()
         )
         RETURNING ${SELECT_COLUMNS}`,
        [body.fullName.trim(), email, await hashPassword(temporaryPassword)],
      )
    } catch (err) {
      if (isUniqueViolation(err, 'users_email_uniq')) throw Errors.emailTaken()
      throw err
    }

    const row = created.rows[0]
    if (!row) throw Errors.notFound()

    await db.query(
      `INSERT INTO moderation_log (actor_user_id, action, target_type, target_id, target_label)
       VALUES ($1, 'admin_create', 'admin', $2, $3)`,
      [actor.id, row.id, `${row.full_name} <${row.email}>`],
    )

    // §6.5: the temporary password goes out by e-mail, through the queue.
    //
    // It is NOT in the response. Returning it would put a working back-office credential into a
    // browser's network log and into any proxy between the two.
    //
    // It does travel in notifications.payload, which is the one place it has to: an e-mail cannot
    // be composed without it. That is why the worker clears the payload of this template once the
    // message is sent (lib/notifications/matrix.ts, SENSITIVE_PAYLOAD_TEMPLATES) — the credential
    // then exists in the database only for as long as it takes to deliver it, rather than
    // indefinitely in a queue row (ASVS L3 V14).
    await enqueue(db, {
      templateKey: 'admin_invite',
      logicalKey: `admin:${row.id}:invite`,
      recipientUserId: row.id,
      addresses: { email },
      locale: 'fr',
      payload: { fullName: row.full_name, temporaryPassword, expiresInHours: TEMP_PASSWORD_TTL_HOURS },
    })

    reply.code(201).send({ admin: adminAccountView(row) })
  })

  fastify.delete('/admins/:id', async (request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) => {
    const actor = await requireAdmin(db, request)

    const existing = await db.query<{ id: string; role: string; full_name: string; email: string }>(
      "SELECT id, role::text AS role, full_name, email FROM users WHERE id = $1 AND role IN ('admin','superadmin') AND deleted_at IS NULL",
      [request.params.id],
    )
    const target = existing.rows[0]
    if (!target) throw Errors.notFound()
    if (!canRemoveAdmin(target.role)) throw Errors.forbidden()
    // An admin removing themselves would lock the session out mid-request and, if they were the
    // last one, lock everyone out of the back-office. §6.5 does not cover it, so it is refused.
    if (target.id === actor.id) throw Errors.forbidden()

    // Archived rather than deleted, like every other account in this system (§17 subtlety #9),
    // so the moderation log keeps pointing at a real row.
    await db.query("UPDATE users SET deleted_at = now(), status = 'deleted' WHERE id = $1", [target.id])
    // "Retirer un admin révoque son accès immédiatement (sessions comprises)" (§6.5).
    //
    // Archiving the user already invalidates every session, because session lookup joins on
    // `u.deleted_at IS NULL`. This is explicit anyway: relying on that join means the revocation
    // silently depends on a condition in a different file, and a future change to the lookup
    // would quietly re-grant access to removed admins. Revoked rather than deleted, matching
    // revokeSession, so the row stays for audit.
    await db.query('UPDATE sessions SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL', [target.id])

    await db.query(
      `INSERT INTO moderation_log (actor_user_id, action, target_type, target_id, target_label)
       VALUES ($1, 'admin_remove', 'admin', $2, $3)`,
      [actor.id, target.id, `${target.full_name} <${target.email}>`],
    )

    reply.code(204).send()
  })
}

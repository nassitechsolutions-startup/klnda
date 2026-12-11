import { randomUUID } from 'node:crypto'
import bcrypt from 'bcryptjs'
import type { FastifyInstance, FastifyPluginOptions, FastifyReply, FastifyRequest } from 'fastify'
import { z } from 'zod'
import type { Queryable } from '../db.js'
import {
  adminAccountView,
  canRemoveAdmin,
  generateTemporaryPassword,
  REINVITE_COOLDOWN_SECONDS,
  TEMP_PASSWORD_TTL_HOURS,
  type AdminAccountRow,
} from '../lib/adminTeam.js'
import { clearThrottle, loginEmailThrottleRule, reserveAttempt, superadminCodeThrottleRules } from '../lib/authThrottle.js'
import { requireSuperadmin } from '../lib/adminAuth.js'
import { Errors } from '../lib/errors.js'
import { enqueue } from '../lib/notifications/queue.js'
import { hashPassword } from '../lib/passwords.js'
import { isUniqueViolation } from '../lib/pgErrors.js'
import { validateEmailField, validateFullName } from '../lib/validation.js'

// invite_pending: an admin with no password of their own has not finished the invitation yet.
const SELECT_COLUMNS =
  "id, full_name, email, role::text AS role, last_login_at, (role = 'admin' AND password_hash IS NULL) AS invite_pending"

const createAdminSchema = z.object({
  fullName: z.string().trim().min(1).max(160),
  email: z.string().trim().min(1).max(320),
  superadminCode: z.string().min(1).max(200),
})

const reinviteSchema = z.object({
  superadminCode: z.string().min(1).max(200),
})

/**
 * Checks the superadmin code (§6.5) for this signed-in admin, behind its own throttle.
 *
 * bcrypt rather than ===, so a wrong code costs the same time whatever its length, and so the
 * stored value never has to be a plaintext comparison target. The throttle is keyed on the actor:
 * the code is only ever checked behind an admin session, and that session, or a stolen one, is
 * who would be guessing. The attempt is counted before the comparison (reserveAttempt), so
 * parallel requests cannot all slip past the limit, and a locked actor costs no bcrypt comparison.
 */
async function verifySuperadminCode(db: Queryable, actorId: string, code: string): Promise<void> {
  const rules = superadminCodeThrottleRules(actorId)
  for (const rule of rules) {
    if (!(await reserveAttempt(db, rule))) throw Errors.superadminCodeRateLimited()
  }

  const settings = await db.query<{ superadmin_code_hash: string }>(
    'SELECT superadmin_code_hash FROM platform_settings WHERE id = 1',
  )
  const codeHash = settings.rows[0]?.superadmin_code_hash
  if (!codeHash) throw new Error('platform_settings row id=1 is missing — run the seed')

  if (!(await bcrypt.compare(code, codeHash))) {
    throw Errors.validation('superadminCode', 'SUPERADMIN_CODE_INVALID')
  }
  await clearThrottle(db, rules)
}

export interface AdminTeamRoutesOptions extends FastifyPluginOptions {
  db: Queryable
  requireAdmin: (db: Queryable, request: FastifyRequest) => Promise<{ id: string; role: string }>
}

/**
 * Back-office › Paramètres › Équipe Admin (spec §6.5, §13.3, §16).
 *
 * An admin never self-registers. Creating, re-inviting and removing admins are the superadmin's
 * (§2): the role is checked on each, and creating and re-inviting also need the superadmin code,
 * which is a platform secret:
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
    // §2: creating, re-inviting and removing admins are the superadmin's. The code proves the
    // secret is known; the role proves who acts. Before this, any admin who learnt the code could
    // create one, and any admin at all could remove one.
    requireSuperadmin(actor)
    const body = createAdminSchema.parse(request.body)

    // §6.5 checks identity before the code, and the frontend shows the three errors in that same
    // order. Checking the code first would tell an attacker which half of the form was wrong.
    const nameError = validateFullName(body.fullName)
    if (nameError) throw Errors.validation('fullName', nameError)
    const emailError = validateEmailField(body.email)
    if (emailError) throw Errors.validation('email', emailError)

    await verifySuperadminCode(db, actor.id, body.superadminCode)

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

    // What this action queued goes out now, before the answer (worker.ts deliverNow).

    await request.sendQueuedMessages()

    reply.code(201).send({ admin: adminAccountView(row) })
  })

  /**
   * Sends an invited admin a fresh temporary password (§6.5).
   *
   * For the admin whose first e-mail never arrived, or who let the 72 hours run out: without this,
   * the only way back was to archive the account and create another under a different address.
   *
   * Only an account that never chose its own password qualifies. Once it has one, a new temporary
   * password would be a way to take over a colleague's working account; that admin uses "mot de
   * passe oublié" instead, which goes to their own mailbox.
   *
   * The superadmin role and code are both required, as for the creation: issuing a back-office
   * credential is the same act whether the account is new or not.
   */
  fastify.post(
    '/admins/:id/reinvite',
    async (request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) => {
      const actor = await requireAdmin(db, request)
      requireSuperadmin(actor)
      const body = reinviteSchema.parse(request.body)

      const existing = await db.query<{ role: string; activated: boolean }>(
        `SELECT role::text AS role, password_hash IS NOT NULL AS activated
           FROM users WHERE id = $1 AND role IN ('admin','superadmin') AND deleted_at IS NULL`,
        [request.params.id],
      )
      const target = existing.rows[0]
      if (!target) throw Errors.notFound()
      if (target.role !== 'admin') throw Errors.forbidden()
      if (target.activated) throw Errors.adminAlreadyActive()

      await verifySuperadminCode(db, actor.id, body.superadminCode)

      const temporaryPassword = generateTemporaryPassword()
      // One statement, so the credential, the end of its sessions, the cancellation of the previous
      // invitation and the journal entry are committed together or not at all. (Not BEGIN/COMMIT:
      // the test suite isolates each case in a transaction, see lib/paymentsStore.ts.)
      //
      // The WHERE is the whole guard, re-checked by Postgres on the locked row:
      // - only an admin who never chose a password: the check above only picks the error message;
      // - not within REINVITE_COOLDOWN_SECONDS of the previous issue, read from the expiry it set.
      //   Two resends racing for the same account therefore cannot both win: the second one
      //   waits on the row lock, re-reads the new expiry and matches nothing. Without this, the
      //   loser could cancel the winner's e-mail and leave the admin holding a dead password.
      //
      // An invitation the worker has already claimed is left alone: it is being sent right now and
      // will be marked sent with its payload cleared. Its password no longer works, which the new
      // e-mail supersedes.
      const reissued = await db.query<AdminAccountRow & { locale: 'fr' | 'en' }>(
        `WITH reissued AS (
           UPDATE users
              SET temp_password_hash = $2,
                  temp_password_expires_at = now() + interval '${TEMP_PASSWORD_TTL_HOURS} hours',
                  must_change_password = true
            WHERE id = $1 AND role = 'admin' AND password_hash IS NULL AND deleted_at IS NULL
              AND (temp_password_expires_at IS NULL
                   OR temp_password_expires_at
                      <= now() + interval '${TEMP_PASSWORD_TTL_HOURS} hours' - interval '${REINVITE_COOLDOWN_SECONDS} seconds')
            RETURNING ${SELECT_COLUMNS}, locale
         ), revoked AS (
           UPDATE sessions SET revoked_at = now()
            WHERE user_id IN (SELECT id FROM reissued) AND revoked_at IS NULL
           RETURNING 1
         ), cancelled AS (
           UPDATE notifications SET status = 'cancelled', payload = '{}'::jsonb
            WHERE recipient_user_id IN (SELECT id FROM reissued)
              AND template_key = 'admin_invite' AND status = 'queued'
              AND (claimed_until IS NULL OR claimed_until <= now())
           RETURNING 1
         ), journalled AS (
           INSERT INTO moderation_log (actor_user_id, action, target_type, target_id, target_label)
           SELECT $3, 'admin_reinvite', 'admin', id, full_name || ' <' || email || '>' FROM reissued
           RETURNING 1
         )
         SELECT * FROM reissued`,
        [request.params.id, await hashPassword(temporaryPassword), actor.id],
      )
      const row = reissued.rows[0]
      if (!row) {
        const again = await db.query<{ activated: boolean }>('SELECT password_hash IS NOT NULL AS activated FROM users WHERE id = $1', [
          request.params.id,
        ])
        throw again.rows[0]?.activated ? Errors.adminAlreadyActive() : Errors.adminInviteTooSoon()
      }

      // The admin this exists for may have locked their address by retrying the expired password.
      // The fresh password must work when they open the e-mail, not fifteen minutes later.
      await clearThrottle(db, [loginEmailThrottleRule(row.email)])

      // After the statement above, not inside it: enqueue owns the channel routing (§15). If it
      // failed, the account would hold a password nobody received; the superadmin sends again once
      // the cooldown has passed, and nothing is granted meanwhile.
      //
      // A fresh logical key per issue: the queue is idempotent on it, and the first invitation
      // already used the account's own key. The password is cleared from the queue row once the
      // message is sent or has failed (SENSITIVE_PAYLOAD_TEMPLATES).
      await enqueue(db, {
        templateKey: 'admin_invite',
        logicalKey: `admin:${row.id}:invite:${randomUUID()}`,
        recipientUserId: row.id,
        addresses: { email: row.email },
        locale: row.locale,
        payload: { fullName: row.full_name, temporaryPassword, expiresInHours: TEMP_PASSWORD_TTL_HOURS },
      })

      // What this action queued goes out now, before the answer (worker.ts deliverNow).

      await request.sendQueuedMessages()

      reply.send({ admin: adminAccountView(row) })
    },
  )

  fastify.delete('/admins/:id', async (request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) => {
    const actor = await requireAdmin(db, request)
    requireSuperadmin(actor)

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

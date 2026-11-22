import type { FastifyInstance, FastifyPluginOptions, FastifyReply, FastifyRequest } from 'fastify'
import type { Queryable } from '../db.js'
import { requireAdmin } from '../lib/adminAuth.js'
import { Errors } from '../lib/errors.js'
import { queueCalendarSync } from '../lib/google/calendarSync.js'
import { revokeAllSessionsForUser } from '../lib/sessions.js'
import { effectiveKycStatusSql, effectiveUserStatusSql } from '../lib/suspension.js'
import { suspendBusinessBodySchema } from '../lib/validation.js'

interface AdminAccountRoutesOptions extends FastifyPluginOptions {
  db: Queryable
}

type AccountStatus = 'ATTENTE' | 'VALIDE' | 'REJETE' | 'SUSPENDU' | 'BANNI'

interface AccountRow {
  id: string
  account_type: 'business' | 'client'
  name: string
  contact: string
  status: AccountStatus
}

const MIN_QUERY_LENGTH = 2

export async function adminAccountRoutes(fastify: FastifyInstance, opts: AdminAccountRoutesOptions) {
  const { db } = opts

  // spec §9.5: "Recherche par nom, e-mail ou numéro de téléphone" across businesses AND clients
  // in one unified list — a real deployment can have thousands of client accounts, so (unlike
  // the reference mockup's small demo array) an empty query returns nothing rather than dumping
  // every account; the admin has to actually search for someone.
  fastify.get('/', async (request: FastifyRequest<{ Querystring: { q?: string } }>, reply: FastifyReply) => {
    await requireAdmin(db, request)
    const q = (request.query.q ?? '').trim()
    if (q.length < MIN_QUERY_LENGTH) {
      reply.send({ accounts: [] })
      return
    }

    // LIKE wildcards in the query are matched literally: searching "50%" must not mean "anything".
    const like = `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`
    // A phone is typed the way people say it ("6 99 12 34 56"); stored numbers have no spaces.
    const phoneDigits = q.replace(/[\s.-]/g, '')
    const phoneLike = /^\+?\d{4,}$/.test(phoneDigits) ? `%${phoneDigits}%` : null
    // Name, e-mail or phone, each searched on its own (§9.5). The contact shown used to be the
    // only thing searched, as coalesce(phone, email): a client with a phone could not be found by
    // e-mail, and a business could not be found by phone at all.
    const result = await db.query<AccountRow>(
      `SELECT id, account_type, name, contact, status FROM (
         SELECT b.id, 'business'::text AS account_type, b.legal_name AS name, b.email::text AS contact,
                b.email::text AS email, b.phone_e164 AS phone, ${effectiveKycStatusSql('b')} AS status
         FROM businesses b WHERE b.deleted_at IS NULL
         UNION ALL
         SELECT u.id, 'client'::text AS account_type, u.full_name AS name, coalesce(u.phone_e164, u.email::text) AS contact,
                u.email::text AS email, u.phone_e164 AS phone,
                CASE ${effectiveUserStatusSql('u')} WHEN 'suspended' THEN 'SUSPENDU' WHEN 'banned' THEN 'BANNI' ELSE 'VALIDE' END AS status
         FROM users u WHERE u.role = 'client' AND u.deleted_at IS NULL
       ) accounts
       WHERE name ILIKE $1 OR email ILIKE $1 OR ($2::text IS NOT NULL AND phone LIKE $2)
       ORDER BY name
       LIMIT 50`,
      [like, phoneLike],
    )

    reply.send({
      accounts: result.rows.map((row) => ({
        id: row.id,
        accountType: row.account_type,
        name: row.name,
        contact: row.contact,
        status: row.status,
      })),
    })
  })

  // spec §13.1's "Journal des actions" — recent moderation_log entries across every target type
  // (businesses, subscriptions, user accounts), not scoped to the current search.
  fastify.get('/moderation-log', async (request: FastifyRequest, reply: FastifyReply) => {
    await requireAdmin(db, request)
    const result = await db.query<{
      action: string
      target_type: string
      target_label: string
      reason: string | null
      created_at: Date
      actor_name: string
    }>(
      `SELECT l.action, l.target_type, l.target_label, l.reason, l.created_at, u.full_name AS actor_name
       FROM moderation_log l JOIN users u ON u.id = l.actor_user_id
       ORDER BY l.created_at DESC LIMIT 20`,
    )
    reply.send({
      entries: result.rows.map((r) => ({
        actorName: r.actor_name,
        action: r.action,
        targetType: r.target_type,
        targetLabel: r.target_label,
        reason: r.reason,
        createdAt: r.created_at.toISOString(),
      })),
    })
  })

  // spec §9.5: motif + durée, same rule as a business suspension.
  fastify.post('/clients/:id/suspend', async (request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) => {
    const admin = await requireAdmin(db, request)
    const body = suspendBusinessBodySchema.parse(request.body)
    if (!body.reason.trim()) throw Errors.validation('reason', 'REQUIRED')

    const result = await db.query<{ id: string; full_name: string }>(
      `SELECT id, full_name FROM users WHERE id = $1 AND role = 'client' AND deleted_at IS NULL`,
      [request.params.id],
    )
    const client = result.rows[0]
    if (!client) throw Errors.notFound()

    const suspendedUntil = body.duration === 'inf' ? null : new Date(Date.now() + Number(body.duration) * 86_400_000)
    // Active or already suspended (to change the duration) only. Without the condition, suspending
    // a banned client overwrote 'banned' with 'suspended': a ban, which §9.6 makes irreversible,
    // was undone, and a timed suspension would then have ended on its own.
    const updated = await db.query(
      `UPDATE users SET status = 'suspended', suspended_reason = $1, suspended_until = $2, updated_at = now()
       WHERE id = $3 AND status IN ('active', 'suspended')`,
      [body.reason.trim(), suspendedUntil, client.id],
    )
    if (updated.rowCount === 0) throw Errors.invalidTransition()
    await db.query(
      `INSERT INTO moderation_log (actor_user_id, action, target_type, target_id, target_label, reason, metadata)
       VALUES ($1, 'suspend', 'user', $2, $3, $4, $5)`,
      [admin.id, client.id, client.full_name, body.reason.trim(), JSON.stringify({ duration: body.duration })],
    )

    reply.send({ id: client.id, status: 'SUSPENDU' })
  })

  // spec §9.5 point 4: "levée par un admin" — status back to active, booking possible again with
  // nothing for the client to do. Conditional on the current status, so it can never revive a ban.
  fastify.post('/clients/:id/reactivate', async (request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) => {
    const admin = await requireAdmin(db, request)
    const updated = await db.query<{ id: string; full_name: string }>(
      `UPDATE users SET status = 'active', suspended_reason = NULL, suspended_until = NULL, updated_at = now()
       WHERE id = $1 AND role = 'client' AND deleted_at IS NULL AND status = 'suspended'
       RETURNING id, full_name`,
      [request.params.id],
    )
    const client = updated.rows[0]
    if (!client) {
      const exists = await db.query(`SELECT 1 FROM users WHERE id = $1 AND role = 'client' AND deleted_at IS NULL`, [request.params.id])
      throw exists.rows.length ? Errors.invalidTransition() : Errors.notFound()
    }
    await db.query(
      `INSERT INTO moderation_log (actor_user_id, action, target_type, target_id, target_label)
       VALUES ($1, 'reactivate', 'user', $2, $3)`,
      [admin.id, client.id, client.full_name],
    )
    reply.send({ id: client.id, status: 'ACTIF' })
  })

  // spec §9.6: irreversible — same "typed word is a client-side speed bump, not a security
  // control" philosophy as the business ban route right next to this one.
  fastify.post('/clients/:id/ban', async (request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) => {
    const admin = await requireAdmin(db, request)
    const result = await db.query<{ id: string; full_name: string; status: string }>(
      `SELECT id, full_name, status FROM users WHERE id = $1 AND role = 'client' AND deleted_at IS NULL`,
      [request.params.id],
    )
    const client = result.rows[0]
    if (!client) throw Errors.notFound()
    if (client.status === 'banned') throw Errors.invalidTransition()

    await db.query(`UPDATE users SET status = 'banned', banned_at = now(), updated_at = now() WHERE id = $1`, [client.id])
    // §9.6: the account is removed from the platform, so whatever it is signed in to ends now.
    await revokeAllSessionsForUser(db, client.id)
    const cancelled = await db.query<{ appointment_id: string }>(
      `WITH cancelled AS (
         UPDATE appointments SET status = 'ANNULE', cancelled_at = now(), cancelled_by = 'admin'
         WHERE client_user_id = $1 AND status IN ('EN_ATTENTE','CONFIRME','MODIFIE') AND starts_at > now()
         RETURNING id
       )
       INSERT INTO appointment_events (appointment_id, actor_type, actor_user_id, to_status, reason)
       SELECT id, 'admin', $2, 'ANNULE', 'Client banni' FROM cancelled
       RETURNING appointment_id`,
      [client.id, admin.id],
    )
    // §8.5: the cancelled appointments leave the businesses' Google Calendars.
    await queueCalendarSync(db, cancelled.rows.map((r) => r.appointment_id), request.log)
    await db.query(
      `INSERT INTO moderation_log (actor_user_id, action, target_type, target_id, target_label)
       VALUES ($1, 'ban', 'user', $2, $3)`,
      [admin.id, client.id, client.full_name],
    )

    reply.send({ id: client.id, status: 'BANNI' })
  })
}

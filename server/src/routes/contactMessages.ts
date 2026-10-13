import type { FastifyInstance, FastifyPluginOptions, FastifyReply, FastifyRequest } from 'fastify'
import { z } from 'zod'
import type { Queryable } from '../db.js'
import {
  canTransition,
  contactMessageView,
  isOverPublicLimit,
  PUBLIC_SUBMISSION_WINDOW_MINUTES,
  type ContactMessageRow,
  type ContactMessageStatus,
} from '../lib/contactMessages.js'
import { Errors } from '../lib/errors.js'
import { validateEmailField } from '../lib/validation.js'

const SELECT_COLUMNS = 'id, name, email, body, status, received_at'

const createMessageSchema = z.object({
  name: z.string().trim().min(1).max(120),
  email: z.string().trim().min(1).max(320),
  body: z.string().trim().min(1).max(4000),
})

export interface PublicContactRoutesOptions extends FastifyPluginOptions {
  db: Queryable
}

/**
 * POST /api/contact-messages — unauthenticated (spec §14.1, §16).
 *
 * The form promises a reply "sous 24 heures ouvrées" and states that the details are used only to
 * reply. Nothing here sends anything: the message lands in the back-office inbox of §13.3 and an
 * admin answers by e-mail. That is deliberate — an auto-acknowledgement would be a second
 * notification template and a second thing to get wrong, and the public copy does not promise one.
 */
export async function publicContactRoutes(fastify: FastifyInstance, opts: PublicContactRoutesOptions) {
  const { db } = opts

  fastify.post('/', async (request: FastifyRequest, reply: FastifyReply) => {
    const body = createMessageSchema.parse(request.body)
    const email = body.email.trim()
    // Reuses the shared validator so the public form, signup and the admin team form all agree
    // on what an address is, rather than each carrying its own regex.
    const emailError = validateEmailField(email)
    if (emailError) throw Errors.validation('email', emailError)

    // Per-IP ceiling: this is the one write anyone on the internet can perform, and an unbounded
    // one lets a script bury real messages under noise. See lib/contactMessages.ts.
    const recent = await db.query<{ count: number }>(
      `SELECT count(*)::int AS count FROM contact_messages
       WHERE source_ip = $1 AND received_at > now() - interval '${PUBLIC_SUBMISSION_WINDOW_MINUTES} minutes'`,
      [request.ip],
    )
    if (isOverPublicLimit(Number(recent.rows[0]?.count ?? 0))) throw Errors.contactRateLimited()

    const inserted = await db.query<ContactMessageRow>(
      `INSERT INTO contact_messages (name, email, body, source_ip, user_agent)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING ${SELECT_COLUMNS}`,
      [body.name.trim(), email, body.body.trim(), request.ip, request.headers['user-agent'] ?? null],
    )
    const row = inserted.rows[0]
    if (!row) throw Errors.notFound()

    // 201 with nothing but the id: the sender has no business reading back a stored message, and
    // echoing the body would make this endpoint a trivial reflection surface.
    reply.code(201).send({ id: row.id })
  })
}

const listQuerySchema = z.object({
  status: z.enum(['all', 'new', 'read', 'done']).optional(),
})

const patchBodySchema = z.object({
  status: z.enum(['read', 'done']),
})

export interface AdminContactRoutesOptions extends FastifyPluginOptions {
  db: Queryable
  requireAdmin: (db: Queryable, request: FastifyRequest) => Promise<{ id: string }>
}

/**
 * GET/PATCH /api/admin/contact-messages (spec §13.3).
 *
 * §13.3 asks for each status change to be journalled. The trail is the row itself: `read_at`,
 * `handled_at` and `handled_by` record what happened and who did it. It is deliberately not
 * written to `moderation_log`, whose action enum covers account moderation and whose journal the
 * back-office renders as such — filling it with "an admin opened a message" would bury the
 * suspensions and bans it exists to show.
 */
export async function adminContactRoutes(fastify: FastifyInstance, opts: AdminContactRoutesOptions) {
  const { db, requireAdmin } = opts

  fastify.get('/contact-messages', async (request: FastifyRequest, reply: FastifyReply) => {
    await requireAdmin(db, request)
    const query = listQuerySchema.parse(request.query)
    const status = query.status ?? 'all'

    const [messages, unread] = await Promise.all([
      db.query<ContactMessageRow>(
        // id breaks the tie so the order is total. Two messages received in the same instant
        // would otherwise be free to swap between requests, which is how this was noticed: inside
        // one transaction now() does not advance, so a test inserting two rows got an arbitrary
        // order. Rare in production, but "rare" is not "never" for a form anyone can submit.
        `SELECT ${SELECT_COLUMNS} FROM contact_messages
         WHERE ($1::text IS NULL OR status = $1::contact_msg_status)
         ORDER BY received_at DESC, id DESC`,
        [status === 'all' ? null : status],
      ),
      // Counted over the whole table, not the filtered view, so the tab badge keeps showing how
      // many are unread while the admin is looking at the Traités filter.
      db.query<{ count: number }>("SELECT count(*)::int AS count FROM contact_messages WHERE status = 'new'"),
    ])

    reply.send({
      messages: messages.rows.map(contactMessageView),
      unreadCount: Number(unread.rows[0]?.count ?? 0),
    })
  })

  fastify.patch('/contact-messages/:id', async (request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) => {
    const admin = await requireAdmin(db, request)
    const body = patchBodySchema.parse(request.body)

    const existing = await db.query<{ status: ContactMessageStatus }>('SELECT status FROM contact_messages WHERE id = $1', [
      request.params.id,
    ])
    const current = existing.rows[0]
    if (!current) throw Errors.notFound()
    if (!canTransition(current.status, body.status)) throw Errors.invalidTransition()

    const updated =
      body.status === 'read'
        ? await db.query<ContactMessageRow>(
            `UPDATE contact_messages SET status = 'read', read_at = now() WHERE id = $1 RETURNING ${SELECT_COLUMNS}`,
            [request.params.id],
          )
        : await db.query<ContactMessageRow>(
            // read_at is backfilled when a message goes straight to done: an admin cannot handle
            // a message without having read it, and leaving the column null would make the trail
            // claim otherwise.
            `UPDATE contact_messages
             SET status = 'done', handled_at = now(), handled_by = $2, read_at = COALESCE(read_at, now())
             WHERE id = $1
             RETURNING ${SELECT_COLUMNS}`,
            [request.params.id, admin.id],
          )

    const row = updated.rows[0]
    if (!row) throw Errors.notFound()
    reply.send(contactMessageView(row))
  })
}

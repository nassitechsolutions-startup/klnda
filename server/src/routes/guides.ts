import type { FastifyInstance, FastifyPluginOptions, FastifyReply, FastifyRequest } from 'fastify'
import type { Queryable } from '../db.js'
import { Errors } from '../lib/errors.js'
import { canRecordGuide, isGuideStatus } from '../lib/guides.js'
import { requireSessionUser } from '../lib/sessions.js'

interface GuideRoutesOptions extends FastifyPluginOptions {
  db: Queryable
}

/**
 * /api/me/guides: the first-use guidance the signed-in user has finished or dismissed.
 *
 * Scoped to the session's own user on every query: there is no way to read or write another
 * user's rows, whatever the request carries.
 */
export async function guideRoutes(fastify: FastifyInstance, opts: GuideRoutesOptions) {
  const { db } = opts

  fastify.get('/', async (request: FastifyRequest, reply: FastifyReply) => {
    const user = await requireSessionUser(db, request)
    const result = await db.query<{ guide_key: string; status: string }>(
      'SELECT guide_key, status FROM user_guides WHERE user_id = $1 ORDER BY guide_key',
      [user.id],
    )
    reply.send({ guides: Object.fromEntries(result.rows.map((row) => [row.guide_key, row.status])) })
  })

  fastify.put('/:key', async (request: FastifyRequest<{ Params: { key: string }; Body: unknown }>, reply: FastifyReply) => {
    const user = await requireSessionUser(db, request)
    const { key } = request.params
    if (!canRecordGuide(user.role, key)) throw Errors.notFound()

    const status = (request.body as { status?: unknown } | null)?.status
    if (!isGuideStatus(status)) throw Errors.validation('status', 'INVALID')

    // An upsert in one statement: replaying the same answer, or two tabs answering at once, leaves
    // one row with the last status.
    await db.query(
      `INSERT INTO user_guides (user_id, guide_key, status) VALUES ($1, $2, $3)
       ON CONFLICT (user_id, guide_key) DO UPDATE SET status = EXCLUDED.status, updated_at = now()`,
      [user.id, key, status],
    )
    reply.code(204).send()
  })
}

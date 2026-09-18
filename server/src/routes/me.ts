import type { FastifyInstance, FastifyPluginOptions, FastifyReply, FastifyRequest } from 'fastify'
import type { Queryable } from '../db.js'
import { requireSessionUser } from '../lib/sessions.js'

interface MeRoutesOptions extends FastifyPluginOptions {
  db: Queryable
}

// A dedicated "who am I" read the frontend can call on load to know whether a session exists —
// every /api/me/* resource that follows (appointments, favorites, notification preferences) is
// scoped the same way, so this is the one place that state gets resolved.
export async function meRoutes(fastify: FastifyInstance, opts: MeRoutesOptions) {
  const { db } = opts

  fastify.get('/', async (request: FastifyRequest, reply: FastifyReply) => {
    const user = await requireSessionUser(db, request)
    reply.send({ id: user.id, role: user.role, fullName: user.fullName, email: user.email, phoneVerifiedAt: user.phoneVerifiedAt })
  })
}

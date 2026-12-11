import type { FastifyRequest } from 'fastify'
import type { Queryable } from '../db.js'
import { Errors } from './errors.js'
import { requireSessionUser, type SessionUser } from './sessions.js'

// spec §6.5/§13: every /api/admin/* route needs an admin or superadmin session. A forced
// first-login password change (must_change_password) blocks the whole back-office server-side
// too, not just via the frontend's own redirect after login — "/admin reste bloqué tant que ce
// n'est pas fait."
export async function requireAdmin(db: Queryable, request: FastifyRequest): Promise<SessionUser> {
  const user = await requireSessionUser(db, request)
  if (user.role !== 'admin' && user.role !== 'superadmin') throw Errors.forbidden()
  if (user.mustChangePassword) throw Errors.forbidden()
  return user
}

/** §2: managing the admin team (create, re-invite, remove) is the superadmin's alone. */
export function requireSuperadmin(user: Pick<SessionUser, 'role'>): void {
  if (user.role !== 'superadmin') throw Errors.forbidden()
}

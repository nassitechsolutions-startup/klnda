import type { FastifyRequest } from 'fastify'
import type { Queryable } from '../db.js'
import { isWritable, loadOwnedBusiness, type BusinessRow } from './businesses.js'
import { Errors } from './errors.js'
import { requireSessionUser, type SessionUser } from './sessions.js'

// spec §16: "Toutes les routes /api/pro/* vérifient : utilisateur business_owner, propriétaire
// de l'entreprise, entreprise non bannie" — a banned business has no espace pro at all (§9.7),
// which loadOwnedBusiness already encodes (banned_at IS NULL). Shared by every /api/pro/* route
// plugin (pro.ts, proSubscription.ts, ...).
export async function requirePro(db: Queryable, request: FastifyRequest): Promise<{ user: SessionUser; business: BusinessRow }> {
  const user = await requireSessionUser(db, request)
  if (user.role !== 'business_owner') throw Errors.forbidden()
  const business = await loadOwnedBusiness(db, user.id)
  if (!business) throw Errors.notFound()
  return { user, business }
}

// "... et écriture refusée si subscription.status = 'COUPE'" (§16) — SUSPENDU is the same
// read-only case from the espace pro side (§9.7's truth table).
export function requireWritable(business: BusinessRow) {
  if (!isWritable(business)) throw Errors.readOnly()
}

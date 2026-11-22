import type { FastifyReply, FastifyRequest } from 'fastify'
import type { Queryable } from '../db.js'
import { Errors } from './errors.js'
import { effectiveUserStatusSql } from './suspension.js'
import { generateToken, sha256Hex } from './tokens.js'

export const SESSION_COOKIE = 'klnda_session'

/**
 * Absolute lifetime of a session, enforced server-side (ASVS L3 V7).
 *
 * The cookie's own `maxAge` is set to the same value, but that is an instruction to a browser and
 * nothing more: an attacker holding an exfiltrated token does not consult it. Until this was
 * checked in the lookup, a stolen session was valid forever — the comment here even said sessions
 * "never hard-expire server side", which was true and was the bug.
 *
 * `sessions` has no `expires_at` column, so the deadline is derived from `created_at`. That needs
 * no migration and cannot drift out of step with the row.
 */
export const SESSION_ABSOLUTE_MAX_AGE_SECONDS = 60 * 60 * 24 * 30

/**
 * Idle timeout: a session untouched for this long is dead even inside its absolute window.
 *
 * Fourteen days is deliberately generous. This is a booking app people open when they need an
 * appointment, not a banking console, and signing someone out mid-booking because they looked away
 * is the kind of security theatre that gets worked around. `last_seen_at` is already updated on
 * every authenticated request, so the clock is free.
 */
export const SESSION_IDLE_MAX_AGE_SECONDS = 60 * 60 * 24 * 14

export interface SessionUser {
  id: string
  role: string
  fullName: string
  email: string
  phoneVerifiedAt: string | null
  status: string
  mustChangePassword: boolean
}

export async function createSession(
  db: Queryable,
  userId: string,
  reply: FastifyReply,
  meta: { userAgent?: string; ip?: string },
): Promise<void> {
  const token = generateToken()
  await db.query('INSERT INTO sessions (user_id, refresh_hash, user_agent, ip) VALUES ($1, $2, $3, $4)', [
    userId,
    sha256Hex(token),
    meta.userAgent ?? null,
    meta.ip ?? null,
  ])
  reply.setCookie(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: true,
    sameSite: 'lax',
    signed: true,
    path: '/',
    maxAge: SESSION_ABSOLUTE_MAX_AGE_SECONDS,
  })
}

interface SessionUserRow {
  id: string
  role: string
  full_name: string
  email: string
  phone_verified_at: string | null
  status: string
  must_change_password: boolean
}

export async function getSessionUser(db: Queryable, request: FastifyRequest): Promise<SessionUser | undefined> {
  const token = readSessionToken(request)
  if (!token) return undefined

  const tokenHash = sha256Hex(token)
  // Both deadlines are part of the lookup rather than checked afterwards: this query is the single
  // place every authenticated request goes through, so a session that is too old simply does not
  // resolve to a user. COALESCE because last_seen_at is null until the first request after the
  // one that created the session.
  const result = await db.query<SessionUserRow>(
    `SELECT u.id, u.role, u.full_name, u.email, u.phone_verified_at, ${effectiveUserStatusSql('u')} AS status, u.must_change_password
     FROM sessions s
     JOIN users u ON u.id = s.user_id
     WHERE s.refresh_hash = $1
       AND s.revoked_at IS NULL
       AND u.deleted_at IS NULL
       -- A ban removes the account from the platform (§9.6). The ban route also revokes every
       -- session, but the rule lives here too, so a session that escaped the revocation (or a ban
       -- written by any other path) still resolves to nobody.
       AND u.status <> 'banned'
       AND s.created_at > now() - ($2 || ' seconds')::interval
       AND COALESCE(s.last_seen_at, s.created_at) > now() - ($3 || ' seconds')::interval`,
    [tokenHash, String(SESSION_ABSOLUTE_MAX_AGE_SECONDS), String(SESSION_IDLE_MAX_AGE_SECONDS)],
  )
  const row = result.rows[0]
  if (!row) return undefined

  await db.query('UPDATE sessions SET last_seen_at = now() WHERE refresh_hash = $1', [tokenHash])

  return {
    id: row.id,
    role: row.role,
    fullName: row.full_name,
    email: row.email,
    phoneVerifiedAt: row.phone_verified_at,
    status: row.status,
    mustChangePassword: row.must_change_password,
  }
}

export async function requireSessionUser(db: Queryable, request: FastifyRequest): Promise<SessionUser> {
  const user = await getSessionUser(db, request)
  if (!user) throw Errors.unauthenticated()
  return user
}

/**
 * Revokes every session a user holds.
 *
 * §6.4 point 5 requires it after a password reset, and the same reasoning applies to any
 * credential change: if the reason for changing a password is that someone else had it, leaving
 * their session alive defeats the change entirely (ASVS L3 V7).
 *
 * Returns the number of sessions ended, which the caller can log.
 */
export async function revokeAllSessionsForUser(db: Queryable, userId: string): Promise<number> {
  const result = await db.query('UPDATE sessions SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL', [userId])
  return result.rowCount ?? 0
}

export async function revokeSession(db: Queryable, request: FastifyRequest, reply: FastifyReply): Promise<void> {
  const token = readSessionToken(request)
  if (token) {
    await db.query('UPDATE sessions SET revoked_at = now() WHERE refresh_hash = $1', [sha256Hex(token)])
  }
  reply.clearCookie(SESSION_COOKIE, { path: '/' })
}

function readSessionToken(request: FastifyRequest): string | undefined {
  const cookie = request.cookies[SESSION_COOKIE]
  if (!cookie) return undefined
  const unsigned = request.unsignCookie(cookie)
  return unsigned.valid && unsigned.value ? unsigned.value : undefined
}

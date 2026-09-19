import type { FastifyReply, FastifyRequest } from 'fastify'
import type { Queryable } from '../db.js'
import { Errors } from './errors.js'
import { generateToken, sha256Hex } from './tokens.js'

export const SESSION_COOKIE = 'klnda_session'
const SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 30 // 30 days. Sessions never hard-expire server
// side (spec's `sessions` table has no expires_at, only revoked_at) — this is client-side
// cookie hygiene, not the source of truth for validity.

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
    maxAge: SESSION_MAX_AGE_SECONDS,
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
  const result = await db.query<SessionUserRow>(
    `SELECT u.id, u.role, u.full_name, u.email, u.phone_verified_at, u.status, u.must_change_password
     FROM sessions s
     JOIN users u ON u.id = s.user_id
     WHERE s.refresh_hash = $1 AND s.revoked_at IS NULL AND u.deleted_at IS NULL`,
    [tokenHash],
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

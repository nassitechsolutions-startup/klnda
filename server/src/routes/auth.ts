import type { FastifyInstance, FastifyPluginOptions, FastifyReply, FastifyRequest } from 'fastify'
import { env } from '../env.js'
import type { Queryable } from '../db.js'
import { Errors } from '../lib/errors.js'
import { generateOtpCode, type OtpProvider } from '../lib/otp.js'
import { hashPassword, verifyPassword } from '../lib/passwords.js'
import { isUniqueViolation } from '../lib/pgErrors.js'
import { createSession, getSessionUser, revokeSession, type SessionUser } from '../lib/sessions.js'
import { sha256Hex } from '../lib/tokens.js'
import {
  completeProfileBodySchema,
  loginBodySchema,
  signupBodySchema,
  toE164,
  validateEmailField,
  validateFullName,
  validateOtpCodeField,
  validatePasswordConfirmField,
  validatePasswordField,
  validatePhoneField,
  verifyCodeBodySchema,
  type SignupBody,
} from '../lib/validation.js'

// Company signups (role business_owner) go through onboarding separately and aren't wired here
// yet — this route always creates a client account (spec §16 notes role is body-driven; that's
// the next slice, not this one).
const CGU_VERSION = 'v1'
const OTP_RESEND_LOCK_SECONDS = 60
const OTP_TTL_MINUTES = 10
const OTP_MAX_SENDS_PER_HOUR = 5
const OTP_MAX_ATTEMPTS = 5

interface AuthRoutesOptions extends FastifyPluginOptions {
  db: Queryable
  otpProvider: OtpProvider
}

export async function authRoutes(fastify: FastifyInstance, opts: AuthRoutesOptions) {
  const { db, otpProvider } = opts

  function requestMeta(request: FastifyRequest) {
    return { userAgent: request.headers['user-agent'], ip: request.ip }
  }

  async function requireSessionUser(request: FastifyRequest): Promise<SessionUser> {
    const user = await getSessionUser(db, request)
    if (!user) throw Errors.unauthenticated()
    return user
  }

  fastify.post('/signup', async (request: FastifyRequest, reply: FastifyReply) => {
    const body = signupBodySchema.parse(request.body)
    const validationError = validateSignupBody(body)
    if (validationError) throw validationError

    const passwordHash = await hashPassword(body.password)
    let userId: string
    try {
      const result = await db.query<{ id: string }>(
        `INSERT INTO users (role, full_name, email, password_hash, cgu_accepted_at, cgu_version)
         VALUES ('client', $1, $2, $3, now(), $4)
         RETURNING id`,
        [body.fullName.trim(), body.email.trim(), passwordHash, CGU_VERSION],
      )
      const row = result.rows[0]
      if (!row) throw new Error('INSERT ... RETURNING returned no row')
      userId = row.id
    } catch (err) {
      if (isUniqueViolation(err, 'users_email_uniq')) throw Errors.emailTaken()
      throw err
    }

    await createSession(db, userId, reply, requestMeta(request))
    reply.code(201).send({ nextStep: 'complete-profile' })
  })

  fastify.post('/login', async (request: FastifyRequest, reply: FastifyReply) => {
    const body = loginBodySchema.parse(request.body)

    const result = await db.query<{ id: string; password_hash: string | null; status: string; phone_verified_at: string | null }>(
      'SELECT id, password_hash, status, phone_verified_at FROM users WHERE email = $1 AND deleted_at IS NULL',
      [body.email.trim()],
    )
    const user = result.rows[0]
    // Same generic error whether the account doesn't exist or the password is wrong — anti-enumeration (spec §6.1).
    if (!user || !user.password_hash || !(await verifyPassword(body.password, user.password_hash))) {
      throw Errors.invalidCredentials()
    }
    if (user.status === 'banned') throw Errors.accountBanned()
    if (user.status === 'suspended') throw Errors.accountSuspended()

    await db.query('UPDATE users SET last_login_at = now() WHERE id = $1', [user.id])
    await createSession(db, user.id, reply, requestMeta(request))
    reply.send({ nextStep: user.phone_verified_at ? 'done' : 'complete-profile' })
  })

  fastify.post('/complete-profile', async (request: FastifyRequest, reply: FastifyReply) => {
    const user = await requireSessionUser(request)
    const body = completeProfileBodySchema.parse(request.body)
    const phoneError = validatePhoneField(body.countryCode, body.phone)
    if (phoneError) throw Errors.validation('phone', phoneError)

    const phoneE164 = toE164(body.countryCode, body.phone)
    try {
      await db.query('UPDATE users SET phone_e164 = $1 WHERE id = $2', [phoneE164, user.id])
    } catch (err) {
      if (isUniqueViolation(err, 'users_phone_uniq')) throw Errors.phoneTaken()
      throw err
    }
    reply.send({ nextStep: 'otp' })
  })

  fastify.post('/phone/send-code', async (request: FastifyRequest, reply: FastifyReply) => {
    const user = await requireSessionUser(request)
    const phoneResult = await db.query<{ phone_e164: string | null }>('SELECT phone_e164 FROM users WHERE id = $1', [user.id])
    const phoneE164 = phoneResult.rows[0]?.phone_e164
    if (!phoneE164) throw Errors.validation('phone', 'REQUIRED')

    const latest = await db.query<{ resend_after: string }>(
      'SELECT resend_after FROM phone_verification_codes WHERE user_id = $1 ORDER BY created_at DESC LIMIT 1',
      [user.id],
    )
    const resendAfter = latest.rows[0]?.resend_after
    if (resendAfter && new Date(resendAfter) > new Date()) {
      const retryAfterSeconds = Math.ceil((new Date(resendAfter).getTime() - Date.now()) / 1000)
      throw Errors.otpResendTooSoon(retryAfterSeconds)
    }

    const hourly = await db.query<{ count: string }>(
      "SELECT count(*)::int AS count FROM phone_verification_codes WHERE user_id = $1 AND created_at > now() - interval '1 hour'",
      [user.id],
    )
    if (Number(hourly.rows[0]?.count ?? 0) >= OTP_MAX_SENDS_PER_HOUR) throw Errors.otpRateLimited()

    const code = generateOtpCode()
    await db.query(
      `INSERT INTO phone_verification_codes (user_id, phone_e164, code_hash, channel, expires_at, resend_after, created_ip)
       VALUES ($1, $2, $3, 'whatsapp', now() + interval '${OTP_TTL_MINUTES} minutes', now() + interval '${OTP_RESEND_LOCK_SECONDS} seconds', $4)`,
      [user.id, phoneE164, sha256Hex(code), request.ip],
    )
    await otpProvider.sendCode(phoneE164, code)

    // devCode never ships in production — see lib/otp.ts and server.ts's startup guard.
    reply.send({ resendAfterSeconds: OTP_RESEND_LOCK_SECONDS, ...(env.isProduction ? {} : { devCode: code }) })
  })

  fastify.post('/phone/verify-code', async (request: FastifyRequest, reply: FastifyReply) => {
    const user = await requireSessionUser(request)
    const body = verifyCodeBodySchema.parse(request.body)
    if (!validateOtpCodeField(body.code)) throw Errors.otpInvalid()

    const result = await db.query<{ id: string; code_hash: string; attempts: number; expires_at: string }>(
      `SELECT id, code_hash, attempts, expires_at FROM phone_verification_codes
       WHERE user_id = $1 AND consumed_at IS NULL
       ORDER BY created_at DESC LIMIT 1`,
      [user.id],
    )
    const codeRow = result.rows[0]
    if (!codeRow || new Date(codeRow.expires_at) < new Date()) throw Errors.otpExpired()

    if (codeRow.attempts >= OTP_MAX_ATTEMPTS) {
      await db.query('UPDATE phone_verification_codes SET consumed_at = now() WHERE id = $1', [codeRow.id])
      throw Errors.otpExpired()
    }

    if (sha256Hex(body.code) !== codeRow.code_hash) {
      await db.query('UPDATE phone_verification_codes SET attempts = attempts + 1 WHERE id = $1', [codeRow.id])
      throw Errors.otpInvalid()
    }

    await db.query('UPDATE phone_verification_codes SET consumed_at = now() WHERE id = $1', [codeRow.id])
    await db.query('UPDATE users SET phone_verified_at = now() WHERE id = $1', [user.id])
    reply.send({ nextStep: 'done' })
  })

  fastify.post('/logout', async (request: FastifyRequest, reply: FastifyReply) => {
    await revokeSession(db, request, reply)
    reply.code(204).send()
  })
}

function validateSignupBody(body: SignupBody) {
  const nameError = validateFullName(body.fullName)
  if (nameError) return Errors.validation('fullName', nameError)
  const emailError = validateEmailField(body.email)
  if (emailError) return Errors.validation('email', emailError)
  const passwordError = validatePasswordField(body.password)
  if (passwordError) return Errors.validation('password', passwordError)
  const confirmError = validatePasswordConfirmField(body.password, body.passwordConfirm)
  if (confirmError) return Errors.validation('passwordConfirm', confirmError)
  if (!body.cguAccepted) return Errors.validation('cgu', 'TERMS_REQUIRED')
  return undefined
}

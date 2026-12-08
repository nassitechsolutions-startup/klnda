import type { FastifyInstance, FastifyPluginOptions, FastifyReply, FastifyRequest } from 'fastify'
import { env } from '../env.js'
import type { Queryable } from '../db.js'
import { Errors } from '../lib/errors.js'
import { clearThrottle, isThrottled, loginThrottleRules, recordFailure, resetThrottleRules } from '../lib/authThrottle.js'
import { enqueue } from '../lib/notifications/queue.js'
import { generateOtpCode, type OtpProvider } from '../lib/otp.js'
import { ABSENT_USER_PASSWORD_HASH, hashPassword, temporaryPasswordUsable, verifyPassword } from '../lib/passwords.js'
import { MessagingError, type Locale } from '../lib/providers/types.js'
import { isUniqueViolation } from '../lib/pgErrors.js'
import { createSession, requireSessionUser as requireSessionUserShared, revokeAllSessionsForUser, revokeSession, type SessionUser } from '../lib/sessions.js'
import { answerAfterFloor } from '../lib/equalTiming.js'
import { generateToken, sameDigest, sha256Hex } from '../lib/tokens.js'
import {
  changePasswordBodySchema,
  completeProfileBodySchema,
  forgotPasswordBodySchema,
  loginBodySchema,
  resetPasswordBodySchema,
  signupBodySchema,
  toE164,
  validateEmailField,
  validateFullName,
  validateOtpCodeField,
  validatePasswordConfirmField,
  validatePasswordField,
  validatePhoneField,
  validateStrictPasswordField,
  verifyCodeBodySchema,
  type SignupBody,
} from '../lib/validation.js'

const CGU_VERSION = 'v1'
const OTP_RESEND_LOCK_SECONDS = 60
export const OTP_TTL_MINUTES = 10
const OTP_MAX_SENDS_PER_HOUR = 5
const OTP_MAX_ATTEMPTS = 5
// spec §6.4 gives the 30-minute token lifetime explicitly but no resend number — 60s mirrors the
// OTP cooldown above rather than inventing an unrelated figure.
const RESET_TOKEN_TTL_MINUTES = 30
const RESET_RESEND_LOCK_SECONDS = 60
/**
 * How long POST /forgot-password always takes after its throttle check, account or not (ASVS V6,
 * equal timing). Longer than the known-address path at its worst while the database is awake: a
 * few indexed queries, then one e-mail whose provider call is cut at 2.5 s (app.ts
 * IMMEDIATE_PROVIDER_TIMEOUT_MS) and its markSent. So the send has finished, or its claim has been
 * handed back, before the answer leaves; after the answer Cloud Run takes the processor away.
 */
export const RESET_ANSWER_MS = 4000

interface AuthRoutesOptions extends FastifyPluginOptions {
  db: Queryable
  otpProvider: OtpProvider
  /** RESET_ANSWER_MS; shorter only in tests, which would otherwise wait it out on every call. */
  resetAnswerMs?: number
}

export async function authRoutes(fastify: FastifyInstance, opts: AuthRoutesOptions) {
  const { db, otpProvider } = opts
  const resetAnswerMs = opts.resetAnswerMs ?? RESET_ANSWER_MS

  function requestMeta(request: FastifyRequest) {
    return { userAgent: request.headers['user-agent'], ip: request.ip }
  }

  async function requireSessionUser(request: FastifyRequest): Promise<SessionUser> {
    return requireSessionUserShared(db, request)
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
         VALUES ($1, $2, $3, $4, now(), $5)
         RETURNING id`,
        [body.role, body.fullName.trim(), body.email.trim(), passwordHash, CGU_VERSION],
      )
      const row = result.rows[0]
      if (!row) throw new Error('INSERT ... RETURNING returned no row')
      userId = row.id
    } catch (err) {
      if (isUniqueViolation(err, 'users_email_uniq')) throw Errors.emailTaken()
      throw err
    }

    await createSession(db, userId, reply, requestMeta(request))
    // spec §6.3: the phone/OTP requirement gates "l'espace client" specifically — a pro account
    // has nothing left to do here and goes straight to onboarding (a separate screen entirely).
    const nextStep = body.role === 'business_owner' ? 'done' : 'complete-profile'
    reply.code(201).send({ nextStep })
  })

  fastify.post('/login', async (request: FastifyRequest, reply: FastifyReply) => {
    const body = loginBodySchema.parse(request.body)

    // §5.2's auth_throttle, finally used. Checked before anything expensive: a locked key must not
    // buy a bcrypt comparison, or the endpoint stays usable as a CPU exhaustion lever.
    const throttleRules = loginThrottleRules(body.email, request.ip)
    if (await isThrottled(db, throttleRules)) throw Errors.loginRateLimited()

    const result = await db.query<{
      id: string
      password_hash: string | null
      temp_password_hash: string | null
      temp_password_expires_at: string | null
      status: string
      role: string
      phone_verified_at: string | null
      must_change_password: boolean
    }>(
      `SELECT id, password_hash, temp_password_hash, temp_password_expires_at, status, role, phone_verified_at, must_change_password
       FROM users WHERE email = $1 AND deleted_at IS NULL`,
      [body.email.trim()],
    )
    const user = result.rows[0]
    // Same generic error whether the account doesn't exist or the password is wrong — anti-enumeration (spec §6.1).
    if (!user) {
      // The comparison is done anyway, against a hash of nothing. Returning here directly made an
      // unknown account answer in about a millisecond where a real one waits on bcrypt for a few
      // hundred: identical wording, and a clock that told them apart regardless.
      await verifyPassword(body.password, ABSENT_USER_PASSWORD_HASH)
      await recordFailure(db, throttleRules)
      throw Errors.invalidCredentials()
    }

    // Admin/superadmin accounts (spec §6.5) can also authenticate with the temporary password a
    // superadmin issued them, until they complete the forced first-login change — password_hash
    // stays null until then.
    const passwordOk = user.password_hash ? await verifyPassword(body.password, user.password_hash) : false
    const hasUsableTemp = temporaryPasswordUsable(user.temp_password_hash, user.temp_password_expires_at)
    const tempOk = hasUsableTemp ? await verifyPassword(body.password, user.temp_password_hash!) : false
    // An account with no password at all (created through Google, §6.2) would otherwise answer
    // without any bcrypt work, as fast as the unknown-account path used to: the clock would say
    // "this address exists". One comparison against the absent-user hash keeps the timing level.
    if (!user.password_hash && !hasUsableTemp) await verifyPassword(body.password, ABSENT_USER_PASSWORD_HASH)
    if (!passwordOk && !tempOk) {
      await recordFailure(db, throttleRules)
      throw Errors.invalidCredentials()
    }
    if (user.status === 'banned') throw Errors.accountBanned()
    // A suspended client still signs in (§9.5 point 3, decided in §18.10): they keep reading
    // « Mes rendez-vous » and may cancel, so they are not pushed into a no-show. What the
    // suspension blocks is a new request, refused by POST /api/appointments.

    // Cleared only for the keys of this attempt, so a legitimate sign-in cannot wipe the counter
    // an attacker is building against another account.
    await clearThrottle(db, throttleRules)
    await db.query('UPDATE users SET last_login_at = now() WHERE id = $1', [user.id])
    await createSession(db, user.id, reply, requestMeta(request))

    // The phone/OTP step is a client-account requirement (spec §6.3) — admin/superadmin accounts
    // never collect a phone number, so they'd otherwise get stuck asking for one forever.
    const nextStep = user.must_change_password
      ? 'change-password'
      : user.role !== 'client' || user.phone_verified_at
        ? 'done'
        : 'complete-profile'
    reply.send({ nextStep })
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
    const phoneResult = await db.query<{ phone_e164: string | null; locale: Locale }>(
      'SELECT phone_e164, locale FROM users WHERE id = $1',
      [user.id],
    )
    const phoneE164 = phoneResult.rows[0]?.phone_e164
    const locale = phoneResult.rows[0]?.locale ?? 'fr'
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
    // The row is written before the send so the resend lock and the hourly cap apply even if
    // delivery fails. `channel` starts at the channel we intend to use and is corrected below
    // once the provider reports which one the code actually left on (spec §15: WhatsApp first,
    // SMS fallback), so the column always reflects reality rather than the intent.
    const inserted = await db.query<{ id: string }>(
      `INSERT INTO phone_verification_codes (user_id, phone_e164, code_hash, channel, expires_at, resend_after, created_ip)
       VALUES ($1, $2, $3, 'whatsapp', now() + interval '${OTP_TTL_MINUTES} minutes', now() + interval '${OTP_RESEND_LOCK_SECONDS} seconds', $4)
       RETURNING id`,
      [user.id, phoneE164, sha256Hex(code), request.ip],
    )
    const verificationId = inserted.rows[0]?.id
    if (!verificationId) throw new Error('phone_verification_codes insert returned no id')

    let channel: 'whatsapp' | 'sms'
    try {
      ;({ channel } = await otpProvider.sendCode({
        phoneE164,
        code,
        locale,
        idempotencyKey: `phone_otp:${verificationId}`,
      }))
    } catch (err) {
      // The code could not leave (no WhatsApp on the number, provider out of credit, or every
      // channel down). Said plainly rather than as a generic 500, so the person knows a number with
      // WhatsApp is needed. The row stays: the resend lock and the hourly cap still apply, so a
      // failing number cannot be used to hammer the provider. Logged with the provider's status
      // and the verification id, never the number or the code.
      if (!(err instanceof MessagingError)) throw err
      // The row of a code that never left is closed at once: verify-code checks the newest open
      // row, so leaving it open would turn a code the person already received into "incorrect".
      // created_at and resend_after stay, so the attempt still counts against the lock and the cap.
      await db.query('UPDATE phone_verification_codes SET consumed_at = now() WHERE id = $1', [verificationId])
      request.log.warn({ verificationId, channel: err.channel, status: err.status }, 'phone code could not be delivered')
      // Only a WhatsApp failure is "this number may have no WhatsApp". An SMS failure (SMS on, the
      // fallback failing too) is an outage, answered and reported as one.
      if (err.channel !== 'whatsapp') throw err
      throw Errors.otpDeliveryFailed()
    }
    if (channel !== 'whatsapp') {
      await db.query('UPDATE phone_verification_codes SET channel = $2 WHERE id = $1', [verificationId, channel])
    }

    // devCode never ships in production — see lib/otp.ts and server.ts's startup guard.
    reply.send({ resendAfterSeconds: OTP_RESEND_LOCK_SECONDS, ...(env.isProduction ? {} : { devCode: code }) })
  })

  fastify.post('/phone/verify-code', async (request: FastifyRequest, reply: FastifyReply) => {
    const user = await requireSessionUser(request)
    const body = verifyCodeBodySchema.parse(request.body)
    if (!validateOtpCodeField(body.code)) throw Errors.otpInvalid()

    const result = await db.query<{ id: string; code_hash: string; expires_at: string }>(
      `SELECT id, code_hash, expires_at FROM phone_verification_codes
       WHERE user_id = $1 AND consumed_at IS NULL
       ORDER BY created_at DESC LIMIT 1`,
      [user.id],
    )
    const codeRow = result.rows[0]
    if (!codeRow || new Date(codeRow.expires_at) < new Date()) throw Errors.otpExpired()

    // Every attempt takes one of the OTP_MAX_ATTEMPTS slots *before* it is judged, in one
    // conditional statement. Reading the count and incrementing it afterwards let concurrent
    // guesses all read the same count and all be judged: the limit of five held only for someone
    // guessing one at a time. Once the slots are gone the code is burnt.
    const counted = await db.query(
      'UPDATE phone_verification_codes SET attempts = attempts + 1 WHERE id = $1 AND consumed_at IS NULL AND attempts < $2 RETURNING id',
      [codeRow.id, OTP_MAX_ATTEMPTS],
    )
    if (counted.rows.length === 0) {
      await db.query('UPDATE phone_verification_codes SET consumed_at = now() WHERE id = $1 AND consumed_at IS NULL', [codeRow.id])
      throw Errors.otpExpired()
    }

    if (!sameDigest(sha256Hex(body.code), codeRow.code_hash)) throw Errors.otpInvalid()

    // Consumed only if still unconsumed, so two correct requests at once verify once.
    const consumed = await db.query(
      'UPDATE phone_verification_codes SET consumed_at = now() WHERE id = $1 AND consumed_at IS NULL RETURNING id',
      [codeRow.id],
    )
    if (consumed.rows.length === 0) throw Errors.otpExpired()
    await db.query('UPDATE users SET phone_verified_at = now() WHERE id = $1', [user.id])
    reply.send({ nextStep: 'done' })
  })

  fastify.post('/forgot-password', async (request: FastifyRequest, reply: FastifyReply) => {
    const body = forgotPasswordBodySchema.parse(request.body)
    const email = body.email.trim()

    // Per-address, since the caller is unauthenticated and the account named is not theirs to
    // prove. Without it, this endpoint mails reset links on demand: harassment of one address, and
    // a way to burn through the e-mail provider's quota.
    const throttleRules = resetThrottleRules(request.ip)
    if (await isThrottled(db, throttleRules)) throw Errors.loginRateLimited()
    await recordFailure(db, throttleRules)
    // The fixed answer time counts from here, after the first queries: a database waking from
    // sleep spends its wake-up time on them, the same for every address, and that time no longer
    // eats into the margin that hides the known-address path's extra work.
    const startedAt = Date.now()

    const userResult = await db.query<{ id: string; email: string; locale: Locale }>(
      'SELECT id, email, locale FROM users WHERE email = $1 AND deleted_at IS NULL',
      [email],
    )
    const user = userResult.rows[0]

    let devResetUrl: string | undefined
    if (user) {
      const latest = await db.query<{ created_at: string }>(
        'SELECT created_at FROM password_reset_tokens WHERE user_id = $1 ORDER BY created_at DESC LIMIT 1',
        [user.id],
      )
      const lastRequestedAt = latest.rows[0]?.created_at
      const withinCooldown = lastRequestedAt && Date.now() - new Date(lastRequestedAt).getTime() < RESET_RESEND_LOCK_SECONDS * 1000

      // Anti-enumeration (spec §6.1/§6.4): the response is identical whether the account exists
      // or not, and whether or not this particular request actually sent a new email — silently
      // skipping a resend still-in-cooldown keeps that guarantee instead of a distinct 429 that
      // would itself leak "this email has an account".
      if (!withinCooldown) {
        const token = generateToken()
        const inserted = await db.query<{ id: string }>(
          `INSERT INTO password_reset_tokens (user_id, token_hash, expires_at, requested_ip)
           VALUES ($1, $2, now() + interval '${RESET_TOKEN_TTL_MINUTES} minutes', $3)
           RETURNING id`,
          [user.id, sha256Hex(token), request.ip],
        )
        const resetUrl = `${env.appUrl}/mot-de-passe-oublie?token=${token}`
        // Queued, then sent before the answer (below), inside a fixed answer time. Sending it
        // directly once made the known-address path slower than the unknown one, and a provider
        // failure (a 402 from an unfunded account, seen in production) a 500 where an unknown
        // address got a 200: two ways to tell which addresses have an account. Sending after the
        // response was lost on Cloud Run, which takes the CPU away once the response is sent; and
        // leaving it to the scheduler (every thirty minutes) could deliver a link valid thirty
        // minutes already expired. Now: the queue row is written first, the immediate sending never
        // fails the request (a failure stays queued, logged against the row, never the address),
        // and every answer takes RESET_ANSWER_MS whatever happened.
        //
        // The reset link is a credential: the queue clears this template's payload once the message
        // is sent or has failed (SENSITIVE_PAYLOAD_TEMPLATES).
        await enqueue(db, {
          templateKey: 'password_reset',
          logicalKey: `password_reset:${inserted.rows[0]?.id ?? sha256Hex(token)}`,
          recipientUserId: user.id,
          addresses: { email: user.email },
          locale: user.locale ?? 'fr',
          payload: {
            resetUrl,
            ttlMinutes: RESET_TOKEN_TTL_MINUTES,
            // Not sent once the link it carries is dead (worker.ts SEND_BEFORE_KEY).
            sendBefore: new Date(Date.now() + RESET_TOKEN_TTL_MINUTES * 60_000).toISOString(),
          },
        })
        devResetUrl = resetUrl
      }
    }

    // Every path that answers 200 comes here and leaves at the same moment: unknown address, known
    // address in cooldown, and known address whose e-mail was just sent. The throttle's 429 above
    // depends on the address and IP asked about, not on whether an account exists.
    await answerAfterFloor(startedAt, resetAnswerMs, request.sendQueuedMessages())

    // devResetUrl never ships in production — see lib/email.ts and server.ts's startup guard.
    reply.send({ resendAfterSeconds: RESET_RESEND_LOCK_SECONDS, ...(env.isProduction ? {} : { devResetUrl }) })
  })

  fastify.post('/reset-password', async (request: FastifyRequest, reply: FastifyReply) => {
    const body = resetPasswordBodySchema.parse(request.body)
    if (!body.token) throw Errors.linkExpired()

    const passwordError = validatePasswordField(body.password)
    if (passwordError) throw Errors.validation('password', passwordError)
    const confirmError = validatePasswordConfirmField(body.password, body.passwordConfirm)
    if (confirmError) throw Errors.validation('passwordConfirm', confirmError)

    // The token is claimed and checked in one conditional statement: unused, unexpired, and now
    // used. Reading it first and marking it used afterwards let two requests carrying the same link
    // both pass. If anything fails after the claim, the link is spent and a new one has to be
    // asked for: failing closed.
    const claimed = await db.query<{ user_id: string }>(
      `UPDATE password_reset_tokens SET used_at = now()
        WHERE token_hash = $1 AND used_at IS NULL AND expires_at > now()
        RETURNING user_id`,
      [sha256Hex(body.token)],
    )
    const tokenRow = claimed.rows[0]
    if (!tokenRow) throw Errors.linkExpired()

    const passwordHash = await hashPassword(body.password)
    // The temporary password an admin was issued dies with the reset: otherwise an intercepted
    // invitation kept signing in until its expiry, next to the password just chosen. The forced
    // change (must_change_password) stays: a reset follows the ordinary password rules, and an admin
    // still has to pass the stricter ones before the back office opens.
    await db.query(
      'UPDATE users SET password_hash = $1, temp_password_hash = NULL, temp_password_expires_at = NULL WHERE id = $2',
      [passwordHash, tokenRow.user_id],
    )
    // spec §6.4 point 5: every session the user had is revoked once the password changes.
    await db.query('UPDATE sessions SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL', [tokenRow.user_id])

    reply.send({ ok: true })
  })

  // spec §6.5: change-password for an already-authenticated session — this is what the admin
  // forced first-login change (must_change_password) uses, verifying against either the real
  // password_hash or the temp_password_hash a superadmin issued, whichever is set.
  fastify.post('/change-password', async (request: FastifyRequest, reply: FastifyReply) => {
    const user = await requireSessionUser(request)
    const body = changePasswordBodySchema.parse(request.body)

    const result = await db.query<{
      password_hash: string | null
      temp_password_hash: string | null
      temp_password_expires_at: string | null
    }>('SELECT password_hash, temp_password_hash, temp_password_expires_at FROM users WHERE id = $1', [user.id])
    const row = result.rows[0]
    if (!row) throw Errors.unauthenticated()

    const passwordOk = row.password_hash ? await verifyPassword(body.currentPassword, row.password_hash) : false
    const tempUsable = temporaryPasswordUsable(row.temp_password_hash, row.temp_password_expires_at)
    const tempOk = tempUsable ? await verifyPassword(body.currentPassword, row.temp_password_hash!) : false
    if (!passwordOk && !tempOk) {
      // An admin who signed in with the temporary password and came back after it expired has no
      // password left that this form accepts: say so, and point to the reset, rather than call
      // their correct password wrong.
      if (!row.password_hash && row.temp_password_hash && !tempUsable) throw Errors.validation('currentPassword', 'TEMP_PASSWORD_EXPIRED')
      throw Errors.validation('currentPassword', 'CURRENT_PASSWORD_INCORRECT')
    }

    const passwordError = validateStrictPasswordField(body.newPassword, body.currentPassword)
    if (passwordError) throw Errors.validation('newPassword', passwordError)
    const confirmError = validatePasswordConfirmField(body.newPassword, body.newPasswordConfirm)
    if (confirmError) throw Errors.validation('newPasswordConfirm', confirmError)

    const newHash = await hashPassword(body.newPassword)
    // Conditional on the hashes just verified: two changes racing with the same current password
    // (the admin, and someone holding the intercepted invitation) cannot both win. The second finds
    // the hashes changed and is refused, before any session is touched.
    const changed = await db.query(
      `UPDATE users SET password_hash = $1, must_change_password = false, temp_password_hash = NULL, temp_password_expires_at = NULL
       WHERE id = $2 AND password_hash IS NOT DISTINCT FROM $3 AND temp_password_hash IS NOT DISTINCT FROM $4`,
      [newHash, user.id, row.password_hash, row.temp_password_hash],
    )
    if (changed.rowCount !== 1) throw Errors.validation('currentPassword', 'CURRENT_PASSWORD_INCORRECT')

    // Every other session ends here, as it already does after a reset (§6.4 point 5). If the
    // reason for changing a password is that someone else had it, leaving their session alive
    // defeats the change entirely (ASVS L3 V7). The caller gets a fresh session so they are not
    // signed out of the tab they just did this in.
    await revokeAllSessionsForUser(db, user.id)
    await createSession(db, user.id, reply, requestMeta(request))

    reply.send({ ok: true })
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

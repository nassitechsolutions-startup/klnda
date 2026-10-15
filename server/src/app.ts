import cookie from '@fastify/cookie'
import multipart from '@fastify/multipart'
import cors from '@fastify/cors'
import Fastify, { type FastifyInstance } from 'fastify'
import { ZodError } from 'zod'
import type { Queryable } from './db.js'
import { env } from './env.js'
import type { EmailProvider } from './lib/email.js'
import { ApiError } from './lib/errors.js'
import { DataUrlImageStore, type ImageStore } from './lib/imageStore.js'
import type { OtpProvider } from './lib/otp.js'
import { requireAdmin } from './lib/adminAuth.js'
import { adminAccountRoutes } from './routes/adminAccounts.js'
import { adminRoutes } from './routes/admin.js'
import { adminBusinessRoutes } from './routes/adminBusinesses.js'
import { adminSubscriptionRoutes } from './routes/adminSubscriptions.js'
import { appointmentRoutes } from './routes/appointments.js'
import { authRoutes } from './routes/auth.js'
import { businessRoutes } from './routes/businesses.js'
import { meRoutes } from './routes/me.js'
import { proRoutes } from './routes/pro.js'
import { proOnboardingRoutes } from './routes/proOnboarding.js'
import { proProfileRoutes } from './routes/proProfile.js'
import { proSubscriptionRoutes } from './routes/proSubscription.js'
import { proVerificationRoutes } from './routes/proVerification.js'
import { adminContactRoutes, publicContactRoutes } from './routes/contactMessages.js'
import { searchRoutes } from './routes/search.js'
import { adminTeamRoutes } from './routes/adminTeam.js'
import { adminSettingsRoutes, publicSettingsRoutes } from './routes/settings.js'

function hasClientStatusCode(err: unknown): err is { statusCode: number } {
  if (typeof err !== 'object' || err === null || !('statusCode' in err)) return false
  const statusCode = (err as { statusCode: unknown }).statusCode
  return typeof statusCode === 'number' && statusCode >= 400 && statusCode < 500
}

export interface BuildAppOptions {
  db: Queryable
  otpProvider: OtpProvider
  emailProvider: EmailProvider
  /** Defaults to the data-URL stopgap; swapped for the S3/R2 store when that lands. */
  imageStore?: ImageStore
}

// Default is 1 MiB — too small for the KYC onboarding submit, which carries RCCM + NIU as
// base64 data URLs inline in the JSON body (spec §9.0: 5 MB max per document; base64 inflates
// that by ~33%, so two documents alone can approach 14 MB before the rest of the payload).
const BODY_LIMIT_BYTES = 20 * 1024 * 1024

export function buildApp({ db, otpProvider, emailProvider, imageStore = new DataUrlImageStore() }: BuildAppOptions): FastifyInstance {
  const app = Fastify({ logger: true, trustProxy: true, bodyLimit: BODY_LIMIT_BYTES })

  app.register(cors, { origin: env.corsOrigin, credentials: true })
  app.register(cookie, { secret: env.cookieSecret })
  // Business logo and banner uploads. The per-file ceiling is enforced per route from
  // IMAGE_LIMITS; this is the outer bound so a malformed stream cannot stream forever.
  app.register(multipart, { limits: { files: 1, fileSize: 8 * 1024 * 1024 } })

  app.get('/health', async () => ({ status: 'ok' }))
  // Unauthenticated: prices, trial, public contact details and the platform status (§16).
  app.register(publicSettingsRoutes, { prefix: '/api/settings', db })
  app.register(searchRoutes, { prefix: '/api/search', db })
  app.register(publicContactRoutes, { prefix: '/api/contact-messages', db })
  app.register(authRoutes, { prefix: '/api/auth', db, otpProvider, emailProvider })
  app.register(businessRoutes, { prefix: '/api/businesses', db })
  app.register(meRoutes, { prefix: '/api/me', db })
  app.register(appointmentRoutes, { prefix: '/api/appointments', db })
  app.register(proRoutes, { prefix: '/api/pro', db })
  app.register(proProfileRoutes, { prefix: '/api/pro', db, imageStore })
  app.register(proVerificationRoutes, { prefix: '/api/pro', db })
  app.register(proSubscriptionRoutes, { prefix: '/api/pro', db })
  app.register(proOnboardingRoutes, { prefix: '/api/pro/onboarding', db })
  app.register(adminRoutes, { prefix: '/api/admin', db })
  app.register(adminSettingsRoutes, { prefix: '/api/admin', db, requireAdmin })
  app.register(adminContactRoutes, { prefix: '/api/admin', db, requireAdmin })
  app.register(adminTeamRoutes, { prefix: '/api/admin', db, requireAdmin })
  app.register(adminBusinessRoutes, { prefix: '/api/admin/businesses', db })
  app.register(adminSubscriptionRoutes, { prefix: '/api/admin/subscriptions', db })
  app.register(adminAccountRoutes, { prefix: '/api/admin/accounts', db })

  app.setErrorHandler((err, request, reply) => {
    if (err instanceof ApiError) {
      reply.code(err.statusCode).send({ error: { code: err.code, field: err.field, retryAfterSeconds: err.retryAfterSeconds } })
      return
    }
    if (err instanceof ZodError) {
      reply.code(400).send({ error: { code: 'INVALID_BODY' } })
      return
    }
    // Fastify's own framework errors (malformed JSON body, unsupported content-type, …) carry a
    // real 4xx statusCode of their own — respecting it here matters, not just for a nicer error
    // code: falling through to the 500 branch below was masking genuine 400s as server errors.
    const frameworkStatusCode = hasClientStatusCode(err) ? err.statusCode : undefined
    if (frameworkStatusCode !== undefined) {
      reply.code(frameworkStatusCode).send({ error: { code: 'BAD_REQUEST' } })
      return
    }
    request.log.error(err)
    reply.code(500).send({ error: { code: 'INTERNAL_ERROR' } })
  })

  return app
}

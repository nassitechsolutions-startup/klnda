import cookie from '@fastify/cookie'
import { redactUrl } from './lib/logRedaction.js'
import helmet from '@fastify/helmet'
import multipart from '@fastify/multipart'
import rateLimit from '@fastify/rate-limit'
import cors from '@fastify/cors'
import Fastify, { type FastifyInstance, type FastifyRequest } from 'fastify'
import { ZodError } from 'zod'
import type { Queryable } from './db.js'
import { env } from './env.js'
import { ApiError, Errors } from './lib/errors.js'
import { statusForError } from './lib/errorStatus.js'
import { assertKeyMatchesMode, type PaymentsMode } from './lib/paymentsMode.js'
import { firstMalformedIdParam } from './lib/ids.js'
import { isInvalidTextRepresentation } from './lib/pgErrors.js'
import { DataUrlImageStore, ObjectImageStore, type ImageStore } from './lib/imageStore.js'
import { kycDocumentStoreFor, type KycDocumentStore } from './lib/kycDocuments.js'
import { R2ObjectStore } from './lib/objectStorage.js'
import { API_CSP_DIRECTIVES, GLOBAL_RATE_LIMIT, HSTS_MAX_AGE_SECONDS, isRateLimitExempt } from './lib/security.js'
import { hasValidOriginAuth, ORIGIN_AUTH_HEADER, trustFirstHops } from './lib/proxyTrust.js'
import { KpayClient, type PaymentGateway } from './lib/providers/kpay.js'
import { SaspayClient } from './lib/providers/saspay.js'
import type { OtpProvider } from './lib/otp.js'
import { requireAdmin } from './lib/adminAuth.js'
import { adminCategoryRoutes } from './routes/adminCategories.js'
import { adminAccountRoutes } from './routes/adminAccounts.js'
import { adminRoutes } from './routes/admin.js'
import { adminBusinessRoutes } from './routes/adminBusinesses.js'
import { adminSubscriptionRoutes } from './routes/adminSubscriptions.js'
import { appointmentRoutes } from './routes/appointments.js'
import { authRoutes } from './routes/auth.js'
import { businessRoutes } from './routes/businesses.js'
import { meRoutes } from './routes/me.js'
import { guideRoutes } from './routes/guides.js'
import { googleAuthRoutes, type GoogleSignIn } from './routes/googleAuth.js'
import { HttpGoogleOAuthClient } from './lib/google/oauth.js'
import { defaultCalendarFeature, type CalendarFeature } from './lib/google/calendarFeature.js'
import { googleCalendarWebhookRoutes, proCalendarRoutes } from './routes/proCalendar.js'
import { proRoutes } from './routes/pro.js'
import { proOnboardingRoutes } from './routes/proOnboarding.js'
import { proProfileRoutes } from './routes/proProfile.js'
import { proSubscriptionRoutes } from './routes/proSubscription.js'
import { proVerificationRoutes } from './routes/proVerification.js'
import { adminContactRoutes, publicContactRoutes } from './routes/contactMessages.js'
import { searchRoutes } from './routes/search.js'
import { adminTeamRoutes } from './routes/adminTeam.js'
import { webhookRoutes } from './routes/webhooks.js'
import { scheduledTaskRoutes } from './routes/scheduledTasks.js'
import { defaultTaskRunners, environmentTaskConfig, messagingClients, unavailableReason, type TaskName, type TaskRunners } from './lib/scheduled/tasks.js'
import { queuedThisRequest } from './lib/notifications/queue.js'
import { deliverNow } from './lib/notifications/worker.js'
import { adminSettingsRoutes, publicSettingsRoutes } from './routes/settings.js'


export interface BuildAppOptions {
  db: Queryable
  /** Where the request log goes; stdout when omitted. Lets a test read what was actually logged. */
  logStream?: { write(line: string): void }
  /**
   * Sends what a request queued before it answers (worker.ts deliverNow). Omitted: on
   * when the providers are configured (the same check as the queue's task). null: off, the queue's
   * runs send everything.
   */
  immediateDelivery?: ((ids: string[]) => Promise<unknown>) | null
  /** The fixed answer time of POST /api/auth/forgot-password (routes/auth.ts RESET_ANSWER_MS). Tests only. */
  resetAnswerMs?: number
  otpProvider: OtpProvider
  /** Defaults to the public R2 bucket when configured, data URLs otherwise (lib/imageStore.ts). */
  imageStore?: ImageStore
  /** Defaults to the private R2 bucket when configured, data URLs otherwise (lib/kycDocuments.ts). */
  kycDocumentStore?: KycDocumentStore
  /**
   * Webhook signing secrets, defaulting to the environment.
   *
   * Injectable so the webhook tests can sign a request with a known secret. They must be able to:
   * a signature check that is never exercised against a real signature is not a verified control,
   * and this is the control standing between a stranger's POST and a free subscription.
   */
  webhookSecrets?: { kpay?: string; zindua?: string; saspay?: string }
  /** SMS_ENABLED. Injectable so a test can turn SMS off. */
  smsEnabled?: boolean
  /** PAYMENTS_MODE. Injectable so a test can run in test mode. */
  paymentsMode?: PaymentsMode
  /**
   * Reverse proxies trusted to append to X-Forwarded-For, defaulting to the environment.
   *
   * Injectable so the tests can stand in for a proxy and prove that what a client writes into the
   * header is never read as its address (lib/proxyTrust.ts).
   */
  trustedProxyHops?: number
  /**
   * The origin lock's secret. Omitted takes the environment's; `null` means explicitly no lock,
   * so a test is never locked or unlocked by whatever the machine running it has configured.
   *
   * Injectable so the tests can prove a request that skipped the outer proxy is turned away.
   */
  originAuthSecret?: string | null
  /**
   * Mobile Money gateway (§10.5).
   *
   * Omitted means "use the configured default": a real KPay client when both keys are present, and
   * none otherwise. `null` means "explicitly none", which is how a test asserts that a deployment
   * without credentials refuses to take payments.
   *
   * The distinction is not pedantry. `undefined` is what an omitted argument looks like, so a
   * single optional field cannot express "no gateway" — passing undefined silently fell back to
   * the real client, and the test meant to prove the endpoint refuses instead called KPay's
   * sandbox for real.
   *
   * Injectable so the subscription tests can drive the whole flow against a fake. They have to:
   * the alternative is hitting KPay from the test suite, or leaving the most money-sensitive
   * endpoint in the application untested.
   */
  paymentGateway?: PaymentGateway | null
  /**
   * Google sign-in (§6.2). Omitted takes the environment's configuration with the real client;
   * `null` means explicitly unavailable. Injectable so the tests drive the whole flow against a
   * fake Google without ever calling the real one.
   */
  googleSignIn?: GoogleSignIn | null
  /** Google Calendar sync (§8.5). Same convention: omitted reads the environment, `null` is off. */
  calendarFeature?: CalendarFeature | null
  /**
   * POST /internal/tasks/:name (routes/scheduledTasks.ts). Omitted: on when SCHEDULER_SECRET is set,
   * with the real tasks; `null`: off. Injectable so the tests drive it with fake tasks.
   */
  scheduledTasks?: {
    secret: string
    runners: TaskRunners
    unavailableReason?: (name: TaskName) => string | undefined
    onRun?: (run: Promise<boolean>) => void
    runBeforeReply?: boolean
    connectionRetryDelayMs?: number
  } | null
}

function defaultGoogleSignIn(): GoogleSignIn | undefined {
  const config = env.google
  if (!config) return undefined
  return { config, client: new HttpGoogleOAuthClient({ clientId: config.clientId, clientSecret: config.clientSecret }) }
}

/**
 * A real payment client (SasPay when configured, KPay otherwise), or nothing.
 *
 * Nothing is the safe answer: a deployment without credentials must refuse to take payments, not
 * fall back to pretending they succeeded. That fallback is exactly what this change removes.
 */
function defaultPaymentGateway(log: { error: (details: Record<string, unknown>, message: string) => void }): PaymentGateway | undefined {
  const { apiKey, secretKey, baseUrl, mode } = env.kpay
  // SasPay replaces KPay: when its key is present it is the gateway, and a KPay key is not
  // consulted at all, so the two can never both start collections.
  if (env.saspay.apiKey) {
    try {
      assertKeyMatchesMode(env.saspay.apiKey, mode, env.isProduction, 'saspay')
    } catch (err) {
      log.error({ paymentsMode: mode, error: err instanceof Error ? err.message : String(err) }, 'payments disabled: SasPay key does not match PAYMENTS_MODE')
      return undefined
    }
    return new SaspayClient({ apiKey: env.saspay.apiKey, baseUrl: env.saspay.baseUrl })
  }
  if (!apiKey || !secretKey) return undefined
  // A key that does not match PAYMENTS_MODE turns payments off (activate answers 503), not the whole
  // API: bookings and sign-in have nothing to do with it (lib/paymentsMode.ts).
  try {
    assertKeyMatchesMode(apiKey, mode, env.isProduction)
  } catch (err) {
    log.error({ paymentsMode: mode, error: err instanceof Error ? err.message : String(err) }, 'payments disabled: KPay key does not match PAYMENTS_MODE')
    return undefined
  }
  return new KpayClient({ apiKey, secretKey, baseUrl })
}

/**
 * The public R2 bucket when storage is configured; data URLs otherwise. Production never reaches
 * the fallback: env.ts refuses to start without storage there.
 */
function defaultImageStore(): ImageStore {
  const storage = env.storage
  if (!storage) return new DataUrlImageStore()
  return new ObjectImageStore(new R2ObjectStore({ ...storage, bucket: storage.publicBucket }), storage.publicBaseUrl)
}

/** The private R2 bucket when storage is configured; data URLs otherwise (lib/kycDocuments.ts). */
function defaultKycDocumentStore(): KycDocumentStore {
  return kycDocumentStoreFor(env.storage)
}

// Default is 1 MiB — too small for the KYC onboarding submit, which carries RCCM + NIU as
// base64 data URLs inline in the JSON body (spec §9.0: 5 MB max per document; base64 inflates
// that by ~33%, so two documents alone can approach 14 MB before the rest of the payload).
const BODY_LIMIT_BYTES = 20 * 1024 * 1024

/** How many queued messages one request sends before answering; the rest wait for the queue. */
const IMMEDIATE_DELIVERY_MAX = 6

declare module 'fastify' {
  interface FastifyRequest {
    /** Sends what this request queued, now, within deliverNow's limits; the rest stays queued. */
    sendQueuedMessages(): Promise<void>
  }
}

/** The messages each request queued (see the preHandler hook below). */
const queuedRequests = new WeakMap<object, string[]>()

/** A provider call made while a request waits: short, the queue retries with the normal timeout. */
const IMMEDIATE_PROVIDER_TIMEOUT_MS = 2500

export function buildApp({
  logStream,
  immediateDelivery: immediateDeliveryOption,
  resetAnswerMs,
  db,
  otpProvider,
  imageStore = defaultImageStore(),
  kycDocumentStore = defaultKycDocumentStore(),
  webhookSecrets,
  smsEnabled = env.messaging.smsEnabled,
  paymentsMode = env.kpay.mode,
  paymentGateway,
  trustedProxyHops = env.trustedProxyHops,
  originAuthSecret: originAuthSecretOption,
  googleSignIn: googleSignInOption,
  calendarFeature: calendarFeatureOption,
  scheduledTasks: scheduledTasksOption,
}: BuildAppOptions): FastifyInstance {
  // undefined means "take the default"; null means "none" (see BuildAppOptions).
  const googleSignIn = googleSignInOption === undefined ? defaultGoogleSignIn() : (googleSignInOption ?? undefined)
  const calendarFeature = calendarFeatureOption === undefined ? defaultCalendarFeature(db) : (calendarFeatureOption ?? undefined)
  const originAuthSecret = originAuthSecretOption === undefined ? env.originAuthSecret : (originAuthSecretOption ?? undefined)

  // A fixed number of hops, never `true`: `true` believes the whole X-Forwarded-For header, whose
  // left-most entry the client writes itself, so the client would choose the address every
  // per-address control is keyed on (lib/proxyTrust.ts).
  const app = Fastify({
    // The request log keeps Fastify's usual fields, with credentials in the query string hidden
    // (lib/logRedaction.ts): the OAuth callbacks carry their code there.
    logger: {
      ...(logStream ? { stream: logStream } : {}),
      serializers: {
        req: (request: FastifyRequest) => ({
          method: request.method,
          url: redactUrl(request.url),
          hostname: request.hostname,
          remoteAddress: request.ip,
          remotePort: request.socket?.remotePort,
        }),
      },
    },
    trustProxy: trustFirstHops(trustedProxyHops),
    bodyLimit: BODY_LIMIT_BYTES,
  })
  const gateway = paymentGateway === undefined ? defaultPaymentGateway(app.log) : (paymentGateway ?? undefined)

  const schedulerSecret = scheduledTasksOption === undefined ? env.schedulerSecret : undefined
  const scheduledTasks =
    scheduledTasksOption === undefined
      ? schedulerSecret
        ? {
            secret: schedulerSecret,
            runners: defaultTaskRunners(db, app.log),
            unavailableReason: (name: TaskName) => unavailableReason(name, environmentTaskConfig()),
            runBeforeReply: env.tasksRunBeforeReply,
          }
        : undefined
      : (scheduledTasksOption ?? undefined)

  // Messages a request queues (a confirmation, a cancellation, a proposed time…) are sent before it
  // answers, not at the next run of the queue (every 30 minutes, so the free database can sleep):
  // the person they are for gets them within seconds. Before the answer, not after it: Cloud Run
  // takes the processor away once a request has answered (TASKS_RUN_BEFORE_REPLY). Bounded
  // (deliverNow: a 3 s deadline, one WhatsApp message, a short provider timeout here): anything not
  // sent then is handed back to the queue, whose next run sends it with its retries and fallback.
  const immediateDelivery =
    immediateDeliveryOption === undefined
      ? unavailableReason('notifications', environmentTaskConfig()) === undefined
        ? (ids: string[]) => deliverNow({ ...messagingClients(environmentTaskConfig().messaging, { timeoutMs: IMMEDIATE_PROVIDER_TIMEOUT_MS }), db, logger: app.log }, ids)
        : undefined
      : (immediateDeliveryOption ?? undefined)
  // The list of what a request queues is opened just before its handler (once the body has been
  // read) and kept on the request. The routes that queue messages for an action (a confirmation, a
  // cancellation, a file decision…) call request.sendQueuedMessages() right before answering: an
  // explicit step, not a hook after reply.send, which raced the routes' own answer (Fastify:
  // "Reply was already sent"). Where it is not called, the queue's run sends as before.
  app.addHook('preHandler', (request, _reply, done) => {
    const queued: string[] = []
    queuedRequests.set(request, queued)
    queuedThisRequest.run(queued, done)
  })
  app.decorateRequest('sendQueuedMessages', async function (this: FastifyRequest) {
    const queued = queuedRequests.get(this)
    if (!immediateDelivery || !queued || queued.length === 0) return
    const ids = queued.splice(0, IMMEDIATE_DELIVERY_MAX)
    await immediateDelivery(ids).catch((err: unknown) =>
      this.log.warn({ error: err instanceof Error ? err.message : String(err), count: ids.length }, 'immediate notification sending failed; the queue will send them'),
    )
  })

  // Security headers before anything that can answer a request, so even a 404 or a thrown error
  // carries them (ASVS L3 V3).
  app.register(helmet, {
    // useDefaults: false matters. Helmet's defaults are written for a site that serves documents
    // — they add script-src 'self', style-src 'unsafe-inline', img-src and others, which would
    // re-allow exactly what API_CSP_DIRECTIVES exists to forbid.
    contentSecurityPolicy: { useDefaults: false, directives: { ...API_CSP_DIRECTIVES } },
    // Consistent with frame-ancestors 'none' above: Helmet's default is SAMEORIGIN, which would
    // say two different things about framing to two generations of browser.
    xFrameOptions: { action: 'deny' },
    // A year, subdomains included, deliberately without preload — see lib/security.ts.
    strictTransportSecurity: { maxAge: HSTS_MAX_AGE_SECONDS, includeSubDomains: true, preload: false },
    // Helmet's default is same-origin, which leaks the path to any same-origin navigation. This
    // API has no pages to navigate between, so nothing needs a referrer at all.
    referrerPolicy: { policy: 'no-referrer' },
    // Irrelevant to a JSON API and noisy in a response: Helmet still sets them by default.
    crossOriginEmbedderPolicy: false,
    xPoweredBy: false,
  })

  // A ceiling so one client cannot exhaust the connection pool and take the API down for
  // everyone. The real per-action limits live where they matter; see lib/security.ts.
  app.register(rateLimit, {
    max: GLOBAL_RATE_LIMIT.max,
    timeWindow: GLOBAL_RATE_LIMIT.timeWindow,
    allowList: (request) => isRateLimitExempt(request.url),
    // Keyed on the client address rather than a session, so an unauthenticated flood counts too.
    keyGenerator: (request) => request.ip,
  })

  app.register(cors, { origin: env.corsOrigin, credentials: true })
  app.register(cookie, { secret: env.cookieSecret })
  // Business logo and banner uploads. The per-file ceiling is enforced per route from
  // IMAGE_LIMITS; this is the outer bound so a malformed stream cannot stream forever.
  app.register(multipart, { limits: { files: 1, fileSize: 8 * 1024 * 1024 } })

  // Routes last, and inside a plugin rather than on the root instance. @fastify/rate-limit
  // attaches its per-route hook through an onRoute listener, which only sees routes registered
  // after it has finished loading; a route declared directly on the root instance is registered
  // before avvio ever runs the plugin, so it would silently carry no limit at all. Nesting them
  // defers their registration past that point. They still inherit cors, cookie and multipart
  // from the root scope, and the error handler below.
  app.register(async (scope) => {
    // The origin lock, ahead of every route and of the per-route rate limit: a request that did
    // not come through the outer proxy is refused before it is counted, authenticated or parsed.
    // Helmet's hook is on the root, so the refusal still carries the security headers.
    if (originAuthSecret !== undefined) {
      const secret = originAuthSecret
      scope.addHook('onRequest', async (request, reply) => {
        // The liveness check is answered for anyone: it says nothing beyond "the process is up",
        // and the platform's own probes reach the instance directly, never through Cloudflare.
        if (request.routeOptions.url === '/health') return
        if (!hasValidOriginAuth(request.headers[ORIGIN_AUTH_HEADER], secret)) {
          request.log.warn('refused a request that did not come through the outer proxy')
          await reply.code(403).send({ error: { code: 'FORBIDDEN' } })
        }
      })
    }

    // An identifier in the path that is not a UUID cannot name any row, so the answer is the one a
    // well-formed but unknown id gets: 404. Checked here once for every route rather than in each
    // handler, so a route added later is covered without anyone remembering to. It runs before the
    // handlers' own session checks, which reveals nothing: the routes and the shape of an id are
    // both public.
    scope.addHook('preValidation', async (request) => {
      if (firstMalformedIdParam(request.params) !== undefined) throw Errors.notFound()
    })

    scope.get('/health', async () => ({ status: 'ok' }))
    // Unauthenticated: prices, trial, public contact details and the platform status (§16).
    // Provider callbacks. Unauthenticated by nature — they authenticate by signature — and
    // exempt from the global rate limit, because a burst of payment callbacks after an outage is
    // exactly when every one of them must arrive (lib/security.ts).
    scope.register(webhookRoutes, {
      prefix: '/api/webhooks',
      db,
      kpayWebhookSecret: webhookSecrets?.kpay ?? env.kpay.webhookSecret,
      saspayWebhookSecret: webhookSecrets?.saspay ?? env.saspay.webhookSecret,
      paymentGateway: gateway,
      whatsappWebhookSecret: webhookSecrets?.zindua ?? env.messaging.zinduaWebhookSecret,
      isProduction: env.isProduction,
      smsEnabled,
      paymentsMode,
    })
    scope.register(publicSettingsRoutes, { prefix: '/api/settings', db, paymentsMode })
    scope.register(searchRoutes, { prefix: '/api/search', db })
    scope.register(publicContactRoutes, { prefix: '/api/contact-messages', db })
    scope.register(authRoutes, { prefix: '/api/auth', db, otpProvider, resetAnswerMs })
    scope.register(googleAuthRoutes, { prefix: '/api/auth', db, google: googleSignIn, appUrl: env.appUrl })
    scope.register(businessRoutes, { prefix: '/api/businesses', db })
    scope.register(meRoutes, { prefix: '/api/me', db })
    scope.register(guideRoutes, { prefix: '/api/me/guides', db })
    scope.register(appointmentRoutes, { prefix: '/api/appointments', db })
    scope.register(proRoutes, { prefix: '/api/pro', db })
    scope.register(proProfileRoutes, { prefix: '/api/pro', db, imageStore })
    scope.register(proVerificationRoutes, { prefix: '/api/pro', db, kycDocumentStore })
    scope.register(proSubscriptionRoutes, { prefix: '/api/pro', db, paymentGateway: gateway, paymentsMode })
    scope.register(proCalendarRoutes, { prefix: '/api/pro', db, feature: calendarFeature, appUrl: env.appUrl })
    scope.register(googleCalendarWebhookRoutes, { prefix: '/api/webhooks', feature: calendarFeature })
    scope.register(proOnboardingRoutes, { prefix: '/api/pro/onboarding', db, imageStore, kycDocumentStore })
    scope.register(adminRoutes, { prefix: '/api/admin', db })
    scope.register(adminSettingsRoutes, { prefix: '/api/admin', db, requireAdmin })
    scope.register(adminContactRoutes, { prefix: '/api/admin', db, requireAdmin })
    scope.register(adminTeamRoutes, { prefix: '/api/admin', db, requireAdmin })
    scope.register(adminBusinessRoutes, { prefix: '/api/admin/businesses', db, kycDocumentStore })
    scope.register(adminSubscriptionRoutes, { prefix: '/api/admin/subscriptions', db })
    scope.register(adminAccountRoutes, { prefix: '/api/admin/accounts', db })
    scope.register(adminCategoryRoutes, { prefix: '/api/admin/categories', db, imageStore })
    // Registered only with a secret: an unconfigured deployment exposes no such route at all.
    if (scheduledTasks) scope.register(scheduledTaskRoutes, { prefix: '/internal/tasks', ...scheduledTasks })
  })

  // The status comes from statusForError (lib/errorStatus.ts), which error reporting uses too, so
  // what the API answers 5xx and what reaches Sentry cannot drift apart.
  app.setErrorHandler((err, request, reply) => {
    const status = statusForError(err)
    if (err instanceof ApiError) {
      reply.code(status).send({ error: { code: err.code, field: err.field, retryAfterSeconds: err.retryAfterSeconds } })
      return
    }
    if (err instanceof ZodError) {
      reply.code(status).send({ error: { code: 'INVALID_BODY' } })
      return
    }
    if (status < 500) {
      // Fastify's own framework errors (malformed JSON body, unsupported content-type, …) keep their
      // real 4xx. A value of the wrong shape that still reaches a query (22P02) is the caller's
      // mistake, not a server failure: logged as a warning with the code only, never the value.
      if (isInvalidTextRepresentation(err)) {
        request.log.warn({ pgCode: '22P02', url: request.routeOptions.url }, 'refused a value of the wrong type for its column')
      }
      reply.code(status).send({ error: { code: 'BAD_REQUEST' } })
      return
    }
    request.log.error(err)
    reply.code(500).send({ error: { code: 'INTERNAL_ERROR' } })
  })

  return app
}

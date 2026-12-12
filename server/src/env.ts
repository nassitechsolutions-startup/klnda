import { parseGoogleCalendarConfig, parseGoogleConfig, type GoogleCalendarConfig, type GoogleOAuthConfig } from './lib/google/config.js'
import { parseSmsEnabled, resolveMessagingDelivery } from './lib/messagingDelivery.js'
import { parsePaymentsMode } from './lib/paymentsMode.js'
import { parseOriginAuthSecret, parseTrustedProxyHops } from './lib/proxyTrust.js'
import { parseBooleanFlag, parseSchedulerSecret } from './lib/scheduled/secret.js'
import { parseStorageConfig, type StorageConfig } from './lib/storageConfig.js'

function required(name: string): string {
  const value = process.env[name]
  if (!value) throw new Error(`${name} is not set — copy server/.env.example to server/.env and fill it in.`)
  return value
}

function optional(name: string): string | undefined {
  const value = process.env[name]
  return value && value.length > 0 ? value : undefined
}

function optionalNumber(name: string, fallback: number): number {
  const raw = optional(name)
  if (raw === undefined) return fallback
  const value = Number(raw)
  if (!Number.isFinite(value) || value <= 0) throw new Error(`${name} must be a positive number, got ${raw}`)
  return value
}

function otpPrimaryChannel(): 'whatsapp' | 'sms' {
  const raw = optional('OTP_PRIMARY_CHANNEL') ?? 'whatsapp'
  if (raw !== 'whatsapp' && raw !== 'sms') throw new Error(`OTP_PRIMARY_CHANNEL must be "whatsapp" or "sms", got ${raw}`)
  return raw
}

const isProduction = process.env.NODE_ENV === 'production'

/**
 * Settings only the HTTP server uses, read the first time it asks for them rather than when this
 * module is imported. The scheduled processes (scripts/worker.ts, scripts/reconcile.ts) import env
 * for their own keys; validating these eagerly would make them require configuration they never
 * use, and so be handed secrets they do not need. The server still fails at start-up, because
 * buildApp reads them before it listens.
 */
function lazy<T>(read: () => T): () => T {
  let read_ = false
  let value: T
  return () => {
    if (!read_) {
      value = read()
      read_ = true
    }
    return value
  }
}

const readTrustedProxyHops = lazy(() => parseTrustedProxyHops(optional('TRUSTED_PROXY_HOPS'), isProduction))
const readOriginAuthSecret = lazy(() => parseOriginAuthSecret(optional('ORIGIN_AUTH_SECRET'), readTrustedProxyHops(), isProduction))
const readStorage = lazy(() => parseStorageConfig(optional, isProduction))
const readGoogle = lazy(() => parseGoogleConfig(optional, isProduction))
const readCookieSecret = lazy(() => required('COOKIE_SECRET'))
const readSchedulerSecret = lazy(() => parseSchedulerSecret(optional('SCHEDULER_SECRET')))
const readTasksRunBeforeReply = lazy(() => parseBooleanFlag('TASKS_RUN_BEFORE_REPLY', optional('TASKS_RUN_BEFORE_REPLY')))
const readGoogleCalendar = lazy(() => parseGoogleCalendarConfig(optional, isProduction, readGoogle()))

export const env = {
  databaseUrl: required('DATABASE_URL'),
  port: Number(process.env.PORT ?? 8787),
  corsOrigin: process.env.CORS_ORIGIN ?? 'http://localhost:5173',
  // Signs the session cookie: the HTTP server's alone. Read lazily like the settings below, so the
  // scheduled processes, which never set or read a cookie, are not handed it (ASVS V13).
  get cookieSecret(): string {
    return readCookieSecret()
  },
  // Base URL of the frontend — used to build the password-reset link (server/src/routes/auth.ts).
  appUrl: process.env.APP_URL ?? 'http://localhost:5173',
  isProduction,
  // Reverse proxies in front of the API, which decides how the client address is read. Required
  // in production; see lib/proxyTrust.ts for why there is no safe default. Read lazily, see above.
  get trustedProxyHops(): number {
    return readTrustedProxyHops()
  },
  // Secret the outer proxy adds to every request; requests without it are refused. Required in
  // production when more than one proxy is trusted (lib/proxyTrust.ts).
  get originAuthSecret(): string | undefined {
    return readOriginAuthSecret()
  },
  // Uptime heartbeat pinged after each successful jobs run (lib/scheduled/tasks.ts). Optional.
  heartbeatJobsUrl: optional('HEARTBEAT_JOBS_URL'),
  // Bearer secret of POST /internal/tasks/:name, for a host without its own scheduler
  // (routes/scheduledTasks.ts). Unset: the route does not exist. Read lazily like the settings above.
  get schedulerSecret(): string | undefined {
    return readSchedulerSecret()
  },
  // Run a scheduled task before answering its call rather than after a 202: for a host that takes
  // the CPU away once a response is sent (Cloud Run billed per request). routes/scheduledTasks.ts.
  get tasksRunBeforeReply(): boolean {
    return readTasksRunBeforeReply()
  },

  // Cloudflare R2 for images and KYC documents. Unset locally, where files fall back to data URLs;
  // required in production (lib/storageConfig.ts). Read lazily like the proxy settings: only the
  // API stores files, so the scheduled processes are never handed the bucket credentials.
  get storage(): StorageConfig | undefined {
    return readStorage()
  },

  // Google OAuth client from the client's own Google Cloud project (spec §6.2, §8.5). Optional:
  // unset, "Continuer avec Google" reports itself unavailable. Read lazily like the settings above.
  get google(): GoogleOAuthConfig | undefined {
    return readGoogle()
  },

  // Google Calendar sync (§8.5) on the same OAuth client. Optional; when on, the token encryption
  // keys are required (lib/google/config.ts). Read lazily like the settings above.
  get googleCalendar(): GoogleCalendarConfig | undefined {
    return readGoogleCalendar()
  },

  // Outbound messaging (spec §15). Left unset in local dev, where server.ts falls back to the
  // console providers; required in production, where it refuses to start without them.
  messaging: {
    zinduaApiKey: optional('ZINDUA_API_KEY'),
    zinduaBaseUrl: optional('ZINDUA_BASE_URL'),
    zinduaOtpTemplate: optional('ZINDUA_OTP_TEMPLATE') ?? 'otp-verification',
    zinduaPasswordResetTemplate: optional('ZINDUA_PASSWORD_RESET_TEMPLATE') ?? 'password-reset',
    mboaSmsApiKey: optional('MBOASMS_API_KEY'),
    mboaSmsBaseUrl: optional('MBOASMS_BASE_URL'),
    mboaSmsSenderId: optional('MBOASMS_SENDER_ID'),
    smsEnabled: parseSmsEnabled(optional('SMS_ENABLED')),
    otpPrimaryChannel: otpPrimaryChannel(),
    timeoutMs: optionalNumber('MESSAGING_TIMEOUT_MS', 10_000),
    delivery: resolveMessagingDelivery(optional('MESSAGING_DELIVERY'), isProduction),
    /**
     * Verifies the x-zindua-signature header on a delivery-status callback (§15/§16).
     *
     * Zindua signs with HMAC-SHA256 over the raw body and formats the value as `sha256=…`.
     * Without the secret the webhook refuses every request: a forged delivery status would not
     * move money, but it would let a stranger make the platform send SMS fallbacks at our cost.
     */
    zinduaWebhookSecret: optional('ZINDUA_WEBHOOK_SECRET'),
  },

  // Mobile Money through KPay (spec §10.5). The provider is fixed by the signed contract, so
  // there is no provider switch here — only the sandbox or live credentials.
  kpay: {
    /** "test" while the client tries subscriptions with KPay's sandbox (lib/paymentsMode.ts). */
    mode: parsePaymentsMode(optional('PAYMENTS_MODE')),
    apiKey: optional('KPAY_API_KEY'),
    /**
     * The X-Secret-Key header. KPay's reference requires it alongside X-API-Key on every call —
     * a request carrying only the API key answers 401, so without this nothing can be collected.
     */
    secretKey: optional('KPAY_SECRET_KEY'),
    baseUrl: optional('KPAY_BASE_URL'),
    /** Verifies the X-KPAY-Signature header on an incoming webhook (§16). */
    webhookSecret: optional('KPAY_WEBHOOK_SECRET'),
    /** Verifies the signature on a gateway return URL after a hosted payment. */
    gatewaySecret: optional('KPAY_GATEWAY_SECRET'),
  },

  // Mobile Money through SasPay (spec §10.5), which replaces KPay. When SASPAY_API_KEY is set it is
  // the gateway used for new payments; KPay stays readable for the payments it already started.
  // PAYMENTS_MODE (above, under kpay) applies to both: sk_test_ keys in test, sk_live_ in live.
  saspay: {
    apiKey: optional('SASPAY_API_KEY'),
    baseUrl: optional('SASPAY_BASE_URL'),
    /** The webhook's signing secret, shown once by the SasPay dashboard (X-Webhook-Signature). */
    webhookSecret: optional('SASPAY_WEBHOOK_SECRET'),
  },
}

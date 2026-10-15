import { resolveMessagingDelivery } from './lib/messagingDelivery.js'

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

export const env = {
  databaseUrl: required('DATABASE_URL'),
  port: Number(process.env.PORT ?? 8787),
  corsOrigin: process.env.CORS_ORIGIN ?? 'http://localhost:5173',
  cookieSecret: required('COOKIE_SECRET'),
  // Base URL of the frontend — used to build the password-reset link (server/src/routes/auth.ts).
  appUrl: process.env.APP_URL ?? 'http://localhost:5173',
  isProduction,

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
    otpPrimaryChannel: otpPrimaryChannel(),
    timeoutMs: optionalNumber('MESSAGING_TIMEOUT_MS', 10_000),
    delivery: resolveMessagingDelivery(optional('MESSAGING_DELIVERY'), isProduction),
  },

  // Mobile Money through KPay (spec §10.5). The provider is fixed by the signed contract, so
  // there is no provider switch here — only the sandbox or live credentials.
  kpay: {
    apiKey: optional('KPAY_API_KEY'),
    baseUrl: optional('KPAY_BASE_URL'),
    /** Verifies the X-KPAY-Signature header on an incoming webhook (§16). */
    webhookSecret: optional('KPAY_WEBHOOK_SECRET'),
    /** Verifies the signature on a gateway return URL after a hosted payment. */
    gatewaySecret: optional('KPAY_GATEWAY_SECRET'),
  },
}

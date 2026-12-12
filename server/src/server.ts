// First: error reporting must be set up before the rest of the server loads.
import './instrument.js'
import { buildApp } from './app.js'
import { getPool } from './db.js'
import { env } from './env.js'
import { ConsoleOtpProvider, type OtpProvider } from './lib/otp.js'
import { MboaSmsClient } from './lib/providers/mboaSms.js'
import { SmsOnlyOtpProvider, WhatsAppFirstOtpProvider, WhatsAppOnlyOtpProvider } from './lib/providers/otpRouting.js'
import { ZinduaClient } from './lib/providers/zindua.js'
import { endTestPeriodSubscriptions } from './lib/jobs/endTestPeriod.js'
import { installGracefulShutdown } from './lib/shutdown.js'
import { OTP_TTL_MINUTES } from './routes/auth.js'

// The real providers need Zindua, and MboaSMS too while SMS is on (SMS_ENABLED): the WhatsApp-first
// routing needs both to honour its fallback, and a half-configured environment that delivered some
// messages but silently dropped others would be worse than one that delivers none. A partial
// config therefore falls back to the console providers, which production refuses outright.
function buildProviders(): { otpProvider: OtpProvider } {
  const { messaging } = env
  const timeoutMs = messaging.timeoutMs

  const zindua = messaging.zinduaApiKey
    ? new ZinduaClient({ apiKey: messaging.zinduaApiKey, baseUrl: messaging.zinduaBaseUrl, timeoutMs })
    : undefined
  const sms = messaging.smsEnabled && messaging.mboaSmsApiKey
    ? new MboaSmsClient({
        apiKey: messaging.mboaSmsApiKey,
        baseUrl: messaging.mboaSmsBaseUrl,
        senderId: messaging.mboaSmsSenderId,
        timeoutMs,
      })
    : undefined

  // Hard stop rather than a silent security downgrade: an OTP that only ever reaches the server
  // log is not a second factor, and a reset link nobody receives locks every user out.
  if (env.isProduction) {
    if (!zindua) throw new Error('ZINDUA_API_KEY is required in production — transactional e-mail cannot fall back to the console provider.')
    if (messaging.smsEnabled && !sms) {
      throw new Error('MBOASMS_API_KEY is required in production while SMS_ENABLED is on — the OTP SMS fallback has no other transport.')
    }
    if (!messaging.smsEnabled && messaging.otpPrimaryChannel === 'sms') {
      throw new Error('OTP_PRIMARY_CHANNEL is "sms" but SMS_ENABLED is false: codes would have no channel.')
    }
  }

  // Outside production the console providers are the default even with both keys configured,
  // unless MESSAGING_DELIVERY=live says otherwise. See env.ts for why.
  if (!zindua || (messaging.smsEnabled && !sms) || messaging.delivery === 'console') {
    return { otpProvider: new ConsoleOtpProvider() }
  }

  // SMS off: WhatsApp alone, no fallback (lib/notifications/matrix.ts, decision of 2026-12-04).
  if (!sms) {
    return { otpProvider: new WhatsAppOnlyOtpProvider({ zindua, whatsappTemplate: messaging.zinduaOtpTemplate, ttlMinutes: OTP_TTL_MINUTES }) }
  }

  const otpProvider =
    messaging.otpPrimaryChannel === 'sms'
      ? new SmsOnlyOtpProvider({ sms, ttlMinutes: OTP_TTL_MINUTES })
      : new WhatsAppFirstOtpProvider({
          zindua,
          sms,
          whatsappTemplate: messaging.zinduaOtpTemplate,
          ttlMinutes: OTP_TTL_MINUTES,
        })

  // Reset e-mails go through the notification queue (routes/auth.ts), like every other e-mail.
  return { otpProvider }
}

const { otpProvider } = buildProviders()
const pool = getPool()
const app = buildApp({ db: pool, otpProvider })

// Lets a deploy or a scale-down finish the requests in flight instead of cutting them
// (lib/shutdown.ts).
installGracefulShutdown({
  closeServer: () => app.close(),
  closeResources: () => pool.end(),
  log: { info: (message) => app.log.info(message), error: (message) => app.log.error(message) },
})

// The routing policy logs WhatsApp failures through Fastify's logger once the app exists, so the
// warning lands in the same event stream as every other server log (Twelve-Factor, factor 11).
if (otpProvider instanceof WhatsAppFirstOtpProvider) otpProvider.useLogger(app.log)

// Payments live: whatever a sandbox payment granted during the test period ends at once, not at the
// next jobs run (lib/jobs/endTestPeriod.ts). A failure is logged and retried by the jobs task.
if (env.payments.mode === 'live') {
  endTestPeriodSubscriptions(pool)
    .then((ended) => {
      if (ended > 0) app.log.warn({ ended }, 'ended subscriptions granted by test payments')
    })
    .catch((err: unknown) => app.log.error({ error: err instanceof Error ? err.message : String(err) }, 'could not end test-period subscriptions'))
}

app.listen({ port: env.port, host: '0.0.0.0' }).catch((err) => {
  app.log.error(err)
  process.exitCode = 1
})

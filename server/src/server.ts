// First: error reporting must be set up before the rest of the server loads.
import './instrument.js'
import { buildApp } from './app.js'
import { getPool } from './db.js'
import { env } from './env.js'
import { ConsoleOtpProvider, type OtpProvider } from './lib/otp.js'
import { MboaSmsClient } from './lib/providers/mboaSms.js'
import { SmsOnlyOtpProvider, WhatsAppFirstOtpProvider } from './lib/providers/otpRouting.js'
import { ZinduaClient } from './lib/providers/zindua.js'
import { Sentry } from './lib/sentry.js'
import { installGracefulShutdown } from './lib/shutdown.js'
import { OTP_TTL_MINUTES } from './routes/auth.js'

// Both API keys have to be present for the real providers to be used: the WhatsApp-first routing
// needs Zindua *and* MboaSMS to honour its fallback, and a half-configured environment that
// delivered OTPs but silently dropped reset e-mails would be worse than one that delivers
// neither. A partial config therefore falls back to the console providers, which production
// refuses outright.
function buildProviders(): { otpProvider: OtpProvider } {
  const { messaging } = env
  const timeoutMs = messaging.timeoutMs

  const zindua = messaging.zinduaApiKey
    ? new ZinduaClient({ apiKey: messaging.zinduaApiKey, baseUrl: messaging.zinduaBaseUrl, timeoutMs })
    : undefined
  const sms = messaging.mboaSmsApiKey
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
    if (!sms) throw new Error('MBOASMS_API_KEY is required in production — the OTP SMS fallback (spec §15) has no other transport.')
  }

  // Outside production the console providers are the default even with both keys configured,
  // unless MESSAGING_DELIVERY=live says otherwise. See env.ts for why.
  if (!zindua || !sms || messaging.delivery === 'console') {
    return { otpProvider: new ConsoleOtpProvider() }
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
// Reports unhandled errors (5xx) to Sentry; a no-op when SENTRY_DSN is unset. Refusals (4xx) are
// the API working as designed and are not reported.
Sentry.setupFastifyErrorHandler(app)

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

app.listen({ port: env.port, host: '0.0.0.0' }).catch((err) => {
  app.log.error(err)
  process.exitCode = 1
})

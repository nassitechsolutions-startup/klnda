import { buildApp } from './app.js'
import { getPool } from './db.js'
import { env } from './env.js'
import { ConsoleOtpProvider } from './lib/otp.js'

// ConsoleOtpProvider logs codes instead of delivering them — fine for local dev, never
// acceptable once real users are involved. Hard stop rather than a silent security downgrade.
if (env.isProduction) {
  throw new Error('No production OTP provider is wired up yet (Meta WhatsApp/SMS gateway) — refusing to start with ConsoleOtpProvider in production.')
}

const app = buildApp({ db: getPool(), otpProvider: new ConsoleOtpProvider() })

app.listen({ port: env.port, host: '0.0.0.0' }).catch((err) => {
  app.log.error(err)
  process.exitCode = 1
})

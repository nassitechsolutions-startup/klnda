import { buildApp } from './app.js'
import { getPool } from './db.js'
import { env } from './env.js'
import { ConsoleEmailProvider } from './lib/email.js'
import { ConsoleOtpProvider } from './lib/otp.js'

// ConsoleOtpProvider/ConsoleEmailProvider log codes and links instead of delivering them — fine
// for local dev, never acceptable once real users are involved. Hard stop rather than a silent
// security downgrade.
if (env.isProduction) {
  throw new Error(
    'No production OTP or email provider is wired up yet (Meta WhatsApp/SMS gateway, transactional email) — refusing to start with the console providers in production.',
  )
}

const app = buildApp({ db: getPool(), otpProvider: new ConsoleOtpProvider(), emailProvider: new ConsoleEmailProvider() })

app.listen({ port: env.port, host: '0.0.0.0' }).catch((err) => {
  app.log.error(err)
  process.exitCode = 1
})

// Imported first by server.ts, so Sentry is set up before Fastify and the rest load (lib/sentry.ts).
import { initSentry } from './lib/sentry.js'

initSentry()

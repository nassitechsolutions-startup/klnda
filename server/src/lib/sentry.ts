// Error reporting to Sentry (organisation `klnda`, project `klnda-api`, data stored in the EU).
//
// Off unless SENTRY_DSN is set. What leaves the process is cut down to what diagnosing a crash needs:
// the stack, the route and the method. Never a request body, a header, a cookie, a query string, an
// IP address or a local variable's value, and contact details are masked in error messages: a
// database error can quote the value that broke a constraint. ASVS V14: nothing sensitive to a third
// party.
//
// Two layers, on purpose. SDK 11 collects ALL of these by default (`dataCollection`, every field
// defaulting to true, local variables in stack frames included: a crash during sign-in would ship the
// password), so NO_DATA_COLLECTION turns each one off; and scrubEvent removes them again before
// sending, so a field a future SDK version adds cannot quietly start sending data.
import * as Sentry from '@sentry/node'
import { isServerFault } from './errorStatus.js'

type SentryEvent = Sentry.ErrorEvent
type SentryBreadcrumb = Sentry.Breadcrumb

const EMAIL = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi
// Six digits or more, also when grouped by spaces, dots or hyphens: "+237 655 00 10 01", codes.
const DIGIT_RUNS = /\+?\d(?:[\s.-]?\d){5,}/g

/** Masks e-mail addresses and digit runs (phone numbers, codes) in free text. */
export function maskContactDetails(text: string): string {
  return text.replace(EMAIL, '<email>').replace(DIGIT_RUNS, '<digits>')
}

/** A URL without its query string or fragment: a reset or verification token travels there. */
export function withoutQuery(url: string): string {
  return url.split(/[?#]/, 1)[0] ?? url
}

/** Every automatic collection off. Exported so a test pins it. */
export const NO_DATA_COLLECTION = {
  userInfo: false,
  cookies: false,
  httpHeaders: false,
  httpBodies: [],
  urlQueryParams: false,
  graphQL: { document: false, variables: false },
  genAI: { inputs: false, outputs: false },
  mcp: { inputs: false, outputs: false },
  databaseQueryData: false,
  queues: false,
  stackFrameVariables: false,
  // No source code around stack frames either: snippets of the code would reach the client's Sentry
  // before the code itself is delivered, and a line can hold a literal value.
  frameContextLines: 0,
} satisfies NonNullable<Sentry.NodeOptions['dataCollection']>

/** What is kept of an event before it is sent. Exported for its tests. */
export function scrubEvent(event: SentryEvent): SentryEvent {
  if (event.request) {
    event.request = {
      method: event.request.method,
      url: event.request.url ? withoutQuery(event.request.url) : undefined,
    }
  }
  delete event.user
  delete event.server_name
  for (const exception of event.exception?.values ?? []) {
    if (exception.value) exception.value = maskContactDetails(exception.value)
    for (const frame of exception.stacktrace?.frames ?? []) delete frame.vars
  }
  delete event.extra
  if (event.message) event.message = maskContactDetails(event.message)
  if (event.breadcrumbs) {
    event.breadcrumbs = event.breadcrumbs.map(scrubBreadcrumb).filter((b): b is SentryBreadcrumb => b !== null)
  }
  return event
}

/** Keys under which the SDK files a request's query string and fragment apart from its URL. */
const QUERY_KEYS = ['url.query', 'url.fragment', 'http.query', 'http.fragment']

/** Console breadcrumbs are dropped (they repeat log lines); URLs lose their query strings. */
export function scrubBreadcrumb(breadcrumb: SentryBreadcrumb): SentryBreadcrumb | null {
  if (breadcrumb.category === 'console') return null
  if (breadcrumb.data) {
    const data = { ...breadcrumb.data }
    for (const key of QUERY_KEYS) delete data[key]
    if (typeof data.url === 'string') data.url = withoutQuery(data.url)
    breadcrumb.data = data
  }
  if (breadcrumb.message) breadcrumb.message = maskContactDetails(withoutQuery(breadcrumb.message))
  return breadcrumb
}

/**
 * Starts Sentry when a DSN is configured. Returns whether it did. `transport` is for tests only: it
 * replaces the network so a test can read exactly what would leave.
 */
export function initSentry(env: NodeJS.ProcessEnv = process.env, transport?: Sentry.NodeOptions['transport']): boolean {
  const dsn = env.SENTRY_DSN?.trim()
  if (!dsn) return false
  Sentry.init({
    dsn,
    environment: env.NODE_ENV === 'production' ? 'production' : 'development',
    release: env.SENTRY_RELEASE?.trim() || undefined,
    dataCollection: NO_DATA_COLLECTION,
    // Errors only: no tracing, no profiling, no logs (those stay in Cloud Logging). tracesSampleRate is
    // left unset on purpose: even 0 counts as "tracing on" for the SDK. And no trace headers on
    // outgoing calls: by default they go to every host, telling SasPay, Zindua or Google our release.
    tracePropagationTargets: [],
    // Only what the API answers 5xx (lib/errorStatus.ts): a refused request is the API working, and
    // reporting every malformed body would let anyone flood the error quota and bury real failures.
    integrations: (defaults) => [
      ...defaults.filter((integration) => integration.name !== 'Fastify'),
      Sentry.fastifyIntegration({ shouldHandleError: (error) => isServerFault(error) }),
    ],
    beforeSend: (event) => scrubEvent(event),
    beforeBreadcrumb: (breadcrumb) => scrubBreadcrumb(breadcrumb),
    ...(transport ? { transport } : {}),
  })
  return true
}

export { Sentry }

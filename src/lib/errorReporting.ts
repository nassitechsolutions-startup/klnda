// Error reporting to Sentry for the website (organisation `klnda`, project `klnda-web`, EU storage).
//
// Off unless the build sets VITE_SENTRY_DSN. Loaded only after the page has finished loading: the
// SDK is tens of kilobytes the first screen does not need. An error raised before then is queued
// (up to a few) and sent once it is up.
//
// What is sent is cut down to the error, its stack and the page path, the same rules as the API's
// (server/src/lib/sentry.ts): SDK 11 collects cookies, headers, query strings, user details and
// local variables by default, so each collection is turned off, and scrubEvent removes them again.
// Query strings matter most here: the password-reset page carries its token in the URL.
import type { BrowserOptions, Breadcrumb, ErrorEvent } from '@sentry/browser'

type SentryModule = typeof import('./sentryClient')

const EMAIL = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi
const LONG_DIGITS = /\d{6,}/g
const MAX_QUEUED = 10

export function maskContactDetails(text: string): string {
  return text.replace(EMAIL, '<email>').replace(LONG_DIGITS, '<digits>')
}

export function withoutQuery(url: string): string {
  return url.split(/[?#]/, 1)[0] ?? url
}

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
} satisfies NonNullable<BrowserOptions['dataCollection']>

export function scrubEvent(event: ErrorEvent): ErrorEvent {
  if (event.request) event.request = { url: event.request.url ? withoutQuery(event.request.url) : undefined }
  delete event.user
  delete event.extra
  for (const exception of event.exception?.values ?? []) {
    if (exception.value) exception.value = maskContactDetails(exception.value)
    for (const frame of exception.stacktrace?.frames ?? []) delete frame.vars
  }
  if (event.message) event.message = maskContactDetails(event.message)
  if (event.breadcrumbs) {
    event.breadcrumbs = event.breadcrumbs.map(scrubBreadcrumb).filter((b): b is Breadcrumb => b !== null)
  }
  return event
}

/**
 * Console breadcrumbs are dropped; clicks keep their element path but not its text (which can be
 * a name or a phone number); navigation and request URLs lose their query strings.
 */
export function scrubBreadcrumb(breadcrumb: Breadcrumb): Breadcrumb | null {
  if (breadcrumb.category === 'console') return null
  if (breadcrumb.data) {
    const data = { ...breadcrumb.data }
    for (const key of ['url', 'from', 'to']) if (typeof data[key] === 'string') data[key] = withoutQuery(data[key] as string)
    breadcrumb.data = data
  }
  if (breadcrumb.message) {
    breadcrumb.message = breadcrumb.category?.startsWith('ui.') ? breadcrumb.message.replace(/"[^"]*"/g, '""') : maskContactDetails(withoutQuery(breadcrumb.message))
  }
  return breadcrumb
}

let sentry: SentryModule | undefined
const queued: unknown[] = []

/** Reports an error, now if Sentry is up, or once it is. A no-op without a DSN. */
export function reportError(error: unknown): void {
  if (!import.meta.env.VITE_SENTRY_DSN) return
  if (sentry) sentry.captureException(error)
  else if (queued.length < MAX_QUEUED) queued.push(error)
}

/** Loads and starts Sentry once the page has loaded. Call once, from main.tsx. */
export function startErrorReporting(): void {
  const dsn = import.meta.env.VITE_SENTRY_DSN
  if (!dsn || typeof window === 'undefined') return
  const load = () => {
    import('./sentryClient')
      .then((module) => {
        // Errors only: no tracing, no session replay (sentryClient.ts loads no such integration).
        module.startClient({
          dsn,
          environment: import.meta.env.MODE,
          release: import.meta.env.VITE_RELEASE || undefined,
          dataCollection: NO_DATA_COLLECTION,
          beforeSend: (event: ErrorEvent) => scrubEvent(event),
          beforeBreadcrumb: (breadcrumb: Breadcrumb) => scrubBreadcrumb(breadcrumb),
        })
        sentry = module
        for (const error of queued.splice(0)) module.captureException(error)
      })
      .catch(() => undefined)
  }
  if (document.readyState === 'complete') load()
  else window.addEventListener('load', load, { once: true })
}

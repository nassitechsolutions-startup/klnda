// Error reporting to Sentry for the website (organisation `klnda`, project `klnda-web`, EU storage).
//
// Off unless the build sets VITE_SENTRY_DSN. The client (sentryClient.ts) is loaded only after the
// page has finished loading: the first screen does not need it. Until then, errors are queued (up to
// MAX_QUEUED) and sent once it is up: React's own (reportError) and uncaught errors and promise
// rejections, which listeners installed at start-up catch.
//
// What is sent is cut down to the error, its stack and the page path, the same rules as the API's
// (server/src/lib/sentry.ts): SDK 11 collects cookies, headers, query strings, user details and
// local variables by default, so each collection is turned off, and scrubEvent removes them again.
// Query strings matter most here: the password-reset page carries its token in the URL.
import type { BrowserOptions, Breadcrumb, ErrorEvent } from '@sentry/browser'

type SentryModule = typeof import('./sentryClient')

const EMAIL = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi
// Six digits or more, also when grouped by spaces, dots or hyphens: "+237 655 00 10 01", codes.
const DIGIT_RUNS = /\+?\d(?:[\s.-]?\d){5,}/g
const MAX_QUEUED = 10
/** Keys under which the SDK files a request's query string and fragment apart from its URL. */
const QUERY_KEYS = ['url.query', 'url.fragment', 'http.query', 'http.fragment']

export function maskContactDetails(text: string): string {
  return text.replace(EMAIL, '<email>').replace(DIGIT_RUNS, '<digits>')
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
  // No source code around stack frames either: snippets of the code would reach the client's Sentry
  // before the code itself is delivered, and a line can hold a literal value.
  frameContextLines: 0,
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
 * Console breadcrumbs are dropped; clicks keep their element path but not the quoted values in it
 * (an aria-label can be a name), and anything left that looks like contact details is masked;
 * navigation and request URLs lose their query strings.
 */
export function scrubBreadcrumb(breadcrumb: Breadcrumb): Breadcrumb | null {
  if (breadcrumb.category === 'console') return null
  if (breadcrumb.data) {
    const data = { ...breadcrumb.data }
    for (const key of QUERY_KEYS) delete data[key]
    for (const key of ['url', 'from', 'to']) if (typeof data[key] === 'string') data[key] = withoutQuery(data[key] as string)
    breadcrumb.data = data
  }
  if (breadcrumb.message) {
    const message = breadcrumb.category?.startsWith('ui.') ? breadcrumb.message.replace(/"[^"]*"/g, '""') : withoutQuery(breadcrumb.message)
    breadcrumb.message = maskContactDetails(message)
  }
  return breadcrumb
}

let sentry: SentryModule | undefined
const queued: unknown[] = []

function enqueue(error: unknown): void {
  if (queued.length < MAX_QUEUED) queued.push(error)
}

/** Reports an error, now if Sentry is up, or once it is. A no-op without a DSN. */
export function reportError(error: unknown): void {
  if (!import.meta.env.VITE_SENTRY_DSN) return
  if (sentry) sentry.captureException(error)
  else enqueue(error)
}

/** Loads and starts Sentry once the page has loaded. Call once, from main.tsx. */
export function startErrorReporting(): void {
  const dsn = import.meta.env.VITE_SENTRY_DSN
  if (!dsn || typeof window === 'undefined') return

  // Until the client is up, nothing else is listening for these: hold them for it.
  const onError = (event: globalThis.ErrorEvent) => enqueue(event.error ?? event.message)
  const onRejection = (event: PromiseRejectionEvent) => enqueue(event.reason)
  window.addEventListener('error', onError)
  window.addEventListener('unhandledrejection', onRejection)

  const load = () => {
    import('./sentryClient')
      .then((module) => {
        // Errors only: no tracing, no session replay (sentryClient.ts loads no such integration).
        module.startClient({
          dsn,
          environment: import.meta.env.MODE,
          release: import.meta.env.VITE_RELEASE || undefined,
          dataCollection: NO_DATA_COLLECTION,
          tracePropagationTargets: [],
          beforeSend: (event: ErrorEvent) => scrubEvent(event),
          beforeBreadcrumb: (breadcrumb: Breadcrumb) => scrubBreadcrumb(breadcrumb),
        })
        // The client's own global handlers take over from here.
        window.removeEventListener('error', onError)
        window.removeEventListener('unhandledrejection', onRejection)
        sentry = module
        for (const error of queued.splice(0)) module.captureException(error)
      })
      .catch(() => undefined)
  }
  if (document.readyState === 'complete') load()
  else window.addEventListener('load', load, { once: true })
}

// The Sentry client itself, in its own module so the site loads it only when needed
// (errorReporting.ts imports it dynamically). Built from the SDK's parts rather than with Sentry.init:
// init pulls in every default integration, which made this chunk 154 KB compressed, more than the
// whole first screen. These few cover what we use: uncaught errors and rejections, error causes,
// duplicates, and breadcrumbs (console ones are dropped and the rest scrubbed in errorReporting.ts).
import {
  breadcrumbsIntegration,
  BrowserClient,
  captureException,
  dedupeIntegration,
  defaultStackParser,
  getCurrentScope,
  globalHandlersIntegration,
  linkedErrorsIntegration,
  makeFetchTransport,
  type BrowserOptions,
} from '@sentry/browser'

export type StartOptions = Pick<
  BrowserOptions,
  'dsn' | 'environment' | 'release' | 'dataCollection' | 'tracePropagationTargets' | 'beforeSend' | 'beforeBreadcrumb'
>

export function startClient(options: StartOptions): void {
  const client = new BrowserClient({
    ...options,
    transport: makeFetchTransport,
    stackParser: defaultStackParser,
    integrations: [globalHandlersIntegration(), linkedErrorsIntegration(), dedupeIntegration(), breadcrumbsIntegration()],
  })
  getCurrentScope().setClient(client)
  client.init()
}

export { captureException }

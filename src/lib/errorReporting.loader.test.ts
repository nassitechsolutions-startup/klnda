import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// The loader: errors raised before the Sentry client is up are held and sent once it is, and the
// client is started with every data collection off and no trace headers.
const startClient = vi.fn()
const captureException = vi.fn()
vi.mock('./sentryClient', () => ({ startClient, captureException }))

beforeEach(() => {
  vi.resetModules()
  startClient.mockReset()
  captureException.mockReset()
})

afterEach(() => {
  vi.unstubAllEnvs()
})

async function freshModule() {
  return import('./errorReporting')
}

describe('startErrorReporting', () => {
  it('does nothing without a DSN', async () => {
    vi.stubEnv('VITE_SENTRY_DSN', '')
    const { reportError, startErrorReporting } = await freshModule()
    startErrorReporting()
    reportError(new Error('x'))
    await new Promise((resolve) => setTimeout(resolve, 10))
    expect(startClient).not.toHaveBeenCalled()
    expect(captureException).not.toHaveBeenCalled()
  })

  it('starts the client with collection off and sends what was reported before it was up', async () => {
    vi.stubEnv('VITE_SENTRY_DSN', 'https://public@o1.ingest.de.sentry.io/1')
    const { reportError, startErrorReporting, NO_DATA_COLLECTION } = await freshModule()
    const early = new Error('before load')
    reportError(early)
    startErrorReporting() // jsdom's document is already complete: the client loads now

    await vi.waitFor(() => expect(startClient).toHaveBeenCalledTimes(1))
    expect(startClient.mock.calls[0]![0]).toMatchObject({ dataCollection: NO_DATA_COLLECTION, tracePropagationTargets: [] })
    expect(captureException).toHaveBeenCalledWith(early)

    const later = new Error('after load')
    reportError(later)
    expect(captureException).toHaveBeenCalledWith(later)
  })
})

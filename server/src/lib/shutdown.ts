/**
 * Graceful shutdown (Twelve-Factor, factor 9: disposability).
 *
 * A platform stops an instance by sending SIGTERM and killing it a few seconds later — ten on
 * Cloud Run, after every deploy and every scale-down. Without a handler, Node dies on the signal
 * at once: requests in flight are cut mid-way, and a booking or a payment callback half handled
 * is answered by a dropped connection the caller may never retry.
 *
 * On the first signal the server stops accepting connections, lets the requests in flight finish,
 * then closes the database pool. A deadline under the platform's own makes the exit ours rather
 * than a kill: if something hangs, the process still leaves with a failure code and a log line
 * saying why. A second signal means the operator wants out now, and gets it.
 */

/** Below Cloud Run's 10 seconds, so the process exits on its own terms rather than being killed. */
export const SHUTDOWN_DEADLINE_MS = 8_000

export const SHUTDOWN_SIGNALS = ['SIGTERM', 'SIGINT'] as const

interface SignalSource {
  once(signal: string, listener: () => void): unknown
}

interface ShutdownLogger {
  info(message: string): void
  error(message: string): void
}

export interface GracefulShutdownOptions {
  /** Stops accepting connections and waits for the requests in flight: `app.close()`. */
  closeServer: () => Promise<void>
  /** Releases everything else, the database pool first. */
  closeResources: () => Promise<void>
  log: ShutdownLogger
  /** Injected so the tests can drive signals and observe the exit without ending the test run. */
  signals?: SignalSource
  exit?: (code: number) => void
  deadlineMs?: number
}

export function installGracefulShutdown({
  closeServer,
  closeResources,
  log,
  signals = process,
  exit = (code) => process.exit(code),
  deadlineMs = SHUTDOWN_DEADLINE_MS,
}: GracefulShutdownOptions): void {
  let shuttingDown = false

  const onSignal = (signal: string) => {
    if (shuttingDown) {
      log.error(`received ${signal} again during shutdown, exiting immediately`)
      exit(1)
      return
    }
    shuttingDown = true
    log.info(`received ${signal}, finishing requests in flight before exiting`)

    // Registered again so a second signal reaches the branch above instead of Node's default.
    for (const name of SHUTDOWN_SIGNALS) signals.once(name, () => onSignal(name))

    const deadline = setTimeout(() => {
      log.error(`shutdown did not finish within ${deadlineMs} ms, exiting`)
      exit(1)
    }, deadlineMs)
    // The timer alone must not keep an otherwise finished process alive.
    deadline.unref()

    void (async () => {
      try {
        await closeServer()
        await closeResources()
        clearTimeout(deadline)
        log.info('shutdown complete')
        exit(0)
      } catch (err) {
        clearTimeout(deadline)
        log.error(`shutdown failed: ${err instanceof Error ? err.message : String(err)}`)
        exit(1)
      }
    })()
  }

  for (const name of SHUTDOWN_SIGNALS) signals.once(name, () => onSignal(name))
}

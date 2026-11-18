import { EventEmitter } from 'node:events'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { installGracefulShutdown } from '../../src/lib/shutdown.js'

function harness(overrides: { closeServer?: () => Promise<void>; closeResources?: () => Promise<void>; deadlineMs?: number } = {}) {
  const signals = new EventEmitter()
  const order: string[] = []
  const exit = vi.fn<(code: number) => void>()
  const log = { info: vi.fn<(message: string) => void>(), error: vi.fn<(message: string) => void>() }

  installGracefulShutdown({
    closeServer:
      overrides.closeServer ??
      (async () => {
        order.push('server')
      }),
    closeResources:
      overrides.closeResources ??
      (async () => {
        order.push('resources')
      }),
    log,
    signals,
    exit,
    deadlineMs: overrides.deadlineMs ?? 1_000,
  })

  return { signals, order, exit, log }
}

afterEach(() => {
  vi.useRealTimers()
})

describe('installGracefulShutdown', () => {
  it('drains the server, then releases the pool, then exits cleanly', async () => {
    const { signals, order, exit } = harness()

    signals.emit('SIGTERM')

    await vi.waitFor(() => expect(exit).toHaveBeenCalledWith(0))
    expect(order).toEqual(['server', 'resources'])
  })

  it('does not exit on its own before a signal arrives', () => {
    const { exit } = harness()
    expect(exit).not.toHaveBeenCalled()
  })

  // The defeat case: a request that never finishes must not keep the process alive until the
  // platform kills it without a trace.
  it('gives up at the deadline with a failure code when draining hangs', async () => {
    vi.useFakeTimers()
    const { signals, exit, log } = harness({ closeServer: () => new Promise(() => {}), deadlineMs: 500 })

    signals.emit('SIGTERM')
    await vi.advanceTimersByTimeAsync(499)
    expect(exit).not.toHaveBeenCalled()

    await vi.advanceTimersByTimeAsync(1)
    expect(exit).toHaveBeenCalledWith(1)
    expect(log.error).toHaveBeenCalledWith(expect.stringContaining('did not finish within 500 ms'))
  })

  it('exits with a failure code when closing fails', async () => {
    const { signals, exit, log } = harness({
      closeResources: async () => {
        throw new Error('pool already ended')
      },
    })

    signals.emit('SIGINT')

    await vi.waitFor(() => expect(exit).toHaveBeenCalledWith(1))
    expect(log.error).toHaveBeenCalledWith('shutdown failed: pool already ended')
  })

  it('exits immediately on a second signal during shutdown', async () => {
    const { signals, exit } = harness({ closeServer: () => new Promise(() => {}) })

    signals.emit('SIGTERM')
    signals.emit('SIGINT')

    expect(exit).toHaveBeenCalledWith(1)
  })
})

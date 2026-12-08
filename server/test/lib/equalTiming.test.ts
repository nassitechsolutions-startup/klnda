import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { answerAfterFloor } from '../../src/lib/equalTiming.js'

describe('answerAfterFloor', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  async function settleTime(promise: Promise<void>): Promise<number> {
    const start = Date.now()
    let done = -1
    void promise.then(() => (done = Date.now() - start))
    for (let i = 0; i < 100 && done < 0; i++) await vi.advanceTimersByTimeAsync(100)
    return done
  }

  // The unknown address: nothing to do, still the full floor.
  it('waits for the floor when there is no work', async () => {
    expect(await settleTime(answerAfterFloor(Date.now(), 3000, Promise.resolve()))).toBe(3000)
  })

  // The known address: the e-mail goes out inside the floor, and the answer comes at the same time.
  it('answers at the floor when the work finishes inside it', async () => {
    const work = new Promise((resolve) => setTimeout(resolve, 1200))
    expect(await settleTime(answerAfterFloor(Date.now(), 3000, work))).toBe(3000)
  })

  // A slow provider must not make the known address answer later than the unknown one.
  it('answers at the floor even when the work is still running', async () => {
    const work = new Promise((resolve) => setTimeout(resolve, 8000))
    expect(await settleTime(answerAfterFloor(Date.now(), 3000, work))).toBe(3000)
  })

  // A rejection after the floor answered would otherwise be unhandled and take the process down.
  it('swallows a rejection of the work, at or after the floor', async () => {
    const late = new Promise((_, reject) => setTimeout(() => reject(new Error('provider down')), 5000))
    expect(await settleTime(answerAfterFloor(Date.now(), 3000, late))).toBe(3000)
    await vi.advanceTimersByTimeAsync(3000)
    const early = Promise.reject(new Error('provider down'))
    expect(await settleTime(answerAfterFloor(Date.now(), 3000, early))).toBe(3000)
  })

  // Time already spent before the call counts toward the floor.
  it('counts from the start of the request, not from the call', async () => {
    const startedAt = Date.now() - 1000
    expect(await settleTime(answerAfterFloor(startedAt, 3000, Promise.resolve()))).toBe(2000)
  })
})

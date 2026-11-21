import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Pool } from 'pg'
import { createPool, POOL_CONNECTION_TIMEOUT_MS, POOL_IDLE_TIMEOUT_MS } from '../../src/db.js'

// A local, plaintext URL: nothing here connects. The pool only opens a connection on first query.
const URL = 'postgresql://user:password@localhost:5432/klnda?sslmode=disable'

let pool: Pool | undefined
afterEach(async () => {
  await pool?.end()
  pool = undefined
})

describe('createPool', () => {
  // The defect: with no listener, a connection the database drops while idle (Neon scaling to zero)
  // made the pool emit an unhandled 'error', and Node exited the whole API.
  it('survives a dropped idle connection, and reports it without the connection string', () => {
    const log = vi.fn<(line: string) => void>()
    pool = createPool(URL, false, log)

    const dropped = Object.assign(new Error('Connection terminated unexpectedly'), { code: '57P01' })
    expect(() => pool!.emit('error', dropped)).not.toThrow()

    expect(log).toHaveBeenCalledTimes(1)
    const line = log.mock.calls[0]![0]
    expect(JSON.parse(line)).toEqual({ level: 'error', msg: 'an idle database connection was lost', code: '57P01' })
    expect(line).not.toContain('password')
  })

  it('lets go of idle connections before the database does, and does not wait forever for one', () => {
    pool = createPool(URL, false, () => undefined)
    expect(pool.options.idleTimeoutMillis).toBe(POOL_IDLE_TIMEOUT_MS)
    expect(pool.options.connectionTimeoutMillis).toBe(POOL_CONNECTION_TIMEOUT_MS)
    expect(POOL_IDLE_TIMEOUT_MS).toBeLessThan(5 * 60_000)
  })

  // Same TLS rule as before: production never accepts a plaintext database.
  it('still refuses a plaintext database in production', () => {
    expect(() => createPool(URL, true, () => undefined)).toThrow()
  })
})

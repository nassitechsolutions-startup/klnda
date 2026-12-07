import { describe, expect, it } from 'vitest'
import { buildTestApp } from '../helpers/testApp.js'
// "A plugin that is registered is not a plugin that runs": read what the server actually logged.
describe('the request log', () => {
  it('never contains the code or the state of a Google callback', async () => {
    const lines: string[] = []
    const { app } = buildTestApp({ logStream: { write: (line) => void lines.push(line) } })

    await app.inject({ method: 'GET', url: '/api/auth/google/callback?state=STATE-SECRET-123&code=CODE-SECRET-456' })
    await app.close()

    const log = lines.join('')
    expect(log).toContain('/api/auth/google/callback?state=[redacted]&code=[redacted]')
    expect(log).not.toContain('CODE-SECRET-456')
    expect(log).not.toContain('STATE-SECRET-123')
  })
})


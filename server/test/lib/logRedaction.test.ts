import { describe, expect, it } from 'vitest'
import { redactUrl } from '../../src/lib/logRedaction.js'

describe('redactUrl', () => {
  // Found in the production log: the Google callback, code and state in clear.
  it('hides the code and the state of an OAuth callback, keeping the rest', () => {
    const logged = redactUrl('/api/auth/google/callback?state=UaHVmUUK&iss=https://accounts.google.com&code=4/0Abco6Ukl&scope=email+profile')
    expect(logged).toBe('/api/auth/google/callback?state=[redacted]&iss=https://accounts.google.com&code=[redacted]&scope=email+profile')
    expect(logged).not.toContain('4/0Abco6Ukl')
    expect(logged).not.toContain('UaHVmUUK')
  })

  it('hides tokens and secrets whatever their case or encoding', () => {
    expect(redactUrl('/x?Token=abc&%61ccess_token=def&PASSWORD=ghi')).toBe('/x?Token=[redacted]&%61ccess_token=[redacted]&PASSWORD=[redacted]')
  })

  it('leaves an ordinary query and a URL without one untouched', () => {
    expect(redactUrl('/api/search?q=coiffure&city=Douala')).toBe('/api/search?q=coiffure&city=Douala')
    expect(redactUrl('/health')).toBe('/health')
    expect(redactUrl('/x?flag&code')).toBe('/x?flag&code')
  })
})


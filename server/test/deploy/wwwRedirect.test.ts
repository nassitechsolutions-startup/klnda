import { describe, expect, it } from 'vitest'
import { redirectToCanonical } from '../../deploy/www-redirect/redirect.js'

describe('redirectToCanonical', () => {
  it('sends www to the same path and query on klnda.cm, permanently', () => {
    const response = redirectToCanonical('https://www.klnda.cm/salon/eclat?ref=sms#top')

    expect(response.status).toBe(301)
    expect(response.headers.get('location')).toBe('https://klnda.cm/salon/eclat?ref=sms')
  })

  it('upgrades plain http too', () => {
    expect(redirectToCanonical('http://www.klnda.cm/').headers.get('location')).toBe('https://klnda.cm/')
  })

  // An open redirect would let anyone send a klnda link that lands on another site.
  it.each(['https://www.klnda.cm//evil.example/x', 'https://www.klnda.cm/\\evil.example', 'https://www.klnda.cm:8443/a'])(
    'never leaves klnda.cm (%s)',
    (url) => {
      const location = new URL(redirectToCanonical(url).headers.get('location')!)
      expect(location.origin).toBe('https://klnda.cm')
    },
  )
})

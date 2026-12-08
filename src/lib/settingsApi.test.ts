import { describe, expect, it } from 'vitest'
import { SOCIAL_NETWORKS as SERVER_NETWORKS, normalizeSocialLink } from '../../server/src/lib/socialLinks'
import { hasHttpsScheme, SOCIAL_NETWORKS } from './settingsApi'

// A rule expressed twice drifts (CONTRIBUTING.md): the site's list of networks is a copy of the
// API's. A network added to one only would never show in the footer or the form.
describe('SOCIAL_NETWORKS', () => {
  it('is the same list, in the same order, as the API', () => {
    expect(SOCIAL_NETWORKS).toEqual(SERVER_NETWORKS)
  })

  // The form's courtesy check flags only what the API also refuses: no https:// scheme.
  it.each(['https://facebook.com/klnda', 'HTTPS://facebook.com/klnda', 'http://facebook.com/klnda', 'facebook.com/klnda'])(
    'agrees with the API about the scheme of %s',
    (input) => {
      expect(hasHttpsScheme(input)).toBe(normalizeSocialLink('facebook', input).ok)
    },
  )
})

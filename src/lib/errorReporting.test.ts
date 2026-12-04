import { describe, expect, it } from 'vitest'
import { NO_DATA_COLLECTION, maskContactDetails, scrubBreadcrumb, scrubEvent, withoutQuery } from './errorReporting'

// What leaves the browser for Sentry is a third party's copy: nothing personal, no token.
describe('scrubEvent', () => {
  it('keeps the page path and drops its query string (the reset page carries its token there)', () => {
    const event = scrubEvent({
      type: undefined,
      request: { url: 'https://klnda.cm/mot-de-passe-oublie?token=secret-token', headers: { 'User-Agent': 'x' }, cookies: { a: 'b' } },
      user: { ip_address: '102.244.1.7' },
    })

    expect(event.request).toEqual({ url: 'https://klnda.cm/mot-de-passe-oublie' })
    expect(JSON.stringify(event)).not.toMatch(/secret-token|102\.244/)
  })

  it('masks contact details in messages and drops local variables', () => {
    const event = scrubEvent({
      type: undefined,
      exception: {
        values: [{ type: 'Error', value: 'cannot book for aicha@exemple.cm', stacktrace: { frames: [{ vars: { phone: '+237655001001' } }] } }],
      },
    })

    expect(event.exception?.values?.[0]?.value).toBe('cannot book for <email>')
    expect(JSON.stringify(event)).not.toContain('655001001')
  })
})

describe('scrubBreadcrumb', () => {
  it('drops console breadcrumbs', () => {
    expect(scrubBreadcrumb({ category: 'console', message: 'x' })).toBeNull()
  })

  it('strips queries from navigation and keeps no clicked text', () => {
    expect(scrubBreadcrumb({ category: 'navigation', data: { from: '/a?token=t', to: '/b?x=1' } })?.data).toEqual({ from: '/a', to: '/b' })
    expect(scrubBreadcrumb({ category: 'ui.click', message: 'button.primary[aria-label="Appeler Aïcha"]' })?.message).toBe('button.primary[aria-label=""]')
  })
})

describe('NO_DATA_COLLECTION', () => {
  it('turns every automatic collection off, local variables included', () => {
    expect(NO_DATA_COLLECTION).toMatchObject({ userInfo: false, cookies: false, httpHeaders: false, httpBodies: [], urlQueryParams: false, stackFrameVariables: false })
  })
})

describe('helpers', () => {
  it('withoutQuery and maskContactDetails', () => {
    expect(withoutQuery('/a?b#c')).toBe('/a')
    expect(maskContactDetails('code 123456 for a@b.cm')).toBe('code <digits> for <email>')
  })
})

describe('scrubbing, review follow-ups', () => {
  it('masks phone numbers written with spaces, and contact details in clicked elements', () => {
    expect(maskContactDetails('call +237 655 00 10 01 now')).toBe('call <digits> now')
    expect(scrubBreadcrumb({ category: 'ui.click', message: 'a#call-237655001001' })?.message).toBe('a#call-<digits>')
  })

  it('drops the query and fragment the SDK files apart from the URL', () => {
    const crumb = scrubBreadcrumb({ category: 'fetch', data: { url: '/x?t=1', 'url.query': 't=1', 'http.query': 't=1', 'url.fragment': 'f' } })
    expect(crumb?.data).toEqual({ url: '/x' })
  })
})

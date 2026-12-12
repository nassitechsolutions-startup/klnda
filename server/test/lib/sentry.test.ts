import { describe, expect, it } from 'vitest'
import { initSentry, maskContactDetails, NO_DATA_COLLECTION, scrubBreadcrumb, scrubEvent, withoutQuery } from '../../src/lib/sentry.js'

// What leaves for Sentry is a third party's copy: these tests pin that it holds nothing personal.
describe('scrubEvent', () => {
  it('keeps the method and the path, and drops the body, headers, cookies and query string', () => {
    const event = scrubEvent({
      type: undefined,
      request: {
        method: 'POST',
        url: 'https://api.klnda.cm/api/auth/reset-password?token=secret-token',
        data: { password: 'hunter2hunter2' },
        headers: { cookie: 'sid=abc', authorization: 'Bearer x' },
        cookies: { sid: 'abc' },
        query_string: 'token=secret-token',
      },
      user: { ip_address: '102.244.1.7', email: 'a@b.cm' },
      server_name: 'localhost',
    })

    expect(event.request).toEqual({ method: 'POST', url: 'https://api.klnda.cm/api/auth/reset-password' })
    expect(event.user).toBeUndefined()
    expect(event.server_name).toBeUndefined()
    expect(JSON.stringify(event)).not.toMatch(/secret-token|hunter2|sid=abc|102\.244|a@b\.cm/)
  })

  // A constraint error quotes the value that broke it.
  it('masks e-mail addresses and numbers in error messages', () => {
    const event = scrubEvent({
      type: undefined,
      exception: { values: [{ type: 'Error', value: 'Key (email)=(aicha@exemple.cm) conflicts; phone 237655001001' }] },
    })

    expect(event.exception?.values?.[0]?.value).toBe('Key (email)=(<email>) conflicts; phone <digits>')
  })

  // SDK 11 captures local variables by default: a crash during sign-in would ship the password.
  it('removes local variable values from every stack frame', () => {
    const event = scrubEvent({
      type: undefined,
      exception: { values: [{ type: 'Error', value: 'boom', stacktrace: { frames: [{ function: 'login', vars: { password: 'hunter2hunter2' } }] } }] },
      extra: { body: { password: 'hunter2hunter2' } },
    })

    expect(JSON.stringify(event)).not.toContain('hunter2')
  })
})

describe('NO_DATA_COLLECTION', () => {
  // The library default is to collect every one of these; each must be explicitly off.
  it('turns every automatic collection off', () => {
    expect(NO_DATA_COLLECTION).toMatchObject({
      userInfo: false,
      cookies: false,
      httpHeaders: false,
      httpBodies: [],
      urlQueryParams: false,
      databaseQueryData: false,
      queues: false,
      stackFrameVariables: false,
      frameContextLines: 0,
    })
  })
})

describe('scrubBreadcrumb', () => {
  it('drops console breadcrumbs', () => {
    expect(scrubBreadcrumb({ category: 'console', message: 'login for a@b.cm' })).toBeNull()
  })

  it('removes query strings from request breadcrumbs', () => {
    const crumb = scrubBreadcrumb({ category: 'http', data: { url: 'https://api.saspay.example/v1/pay?msisdn=237655001001', method: 'GET' } })
    expect(crumb?.data).toEqual({ url: 'https://api.saspay.example/v1/pay', method: 'GET' })
  })
})

describe('helpers', () => {
  it('withoutQuery strips the query and the fragment', () => {
    expect(withoutQuery('/a/b?x=1#y')).toBe('/a/b')
    expect(withoutQuery('/a/b')).toBe('/a/b')
  })

  it('maskContactDetails leaves ordinary text alone', () => {
    expect(maskContactDetails('relation "users" does not exist')).toBe('relation "users" does not exist')
  })
})

describe('initSentry', () => {
  it('stays off without a DSN', () => {
    expect(initSentry({})).toBe(false)
    expect(initSentry({ SENTRY_DSN: '  ' })).toBe(false)
  })
})

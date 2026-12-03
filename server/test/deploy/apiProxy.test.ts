import { describe, expect, it } from 'vitest'
import { toUpstream } from '../../deploy/api-proxy/proxy.js'

const ENV = { UPSTREAM_URL: 'https://klnda-api-abc-ey.a.run.app', ORIGIN_AUTH_SECRET: 'origin-secret' }

function incoming(path: string, init: RequestInit & { headers?: Record<string, string> } = {}) {
  return new Request(`https://api.klnda.cm${path}`, {
    ...init,
    headers: { 'cf-connecting-ip': '102.244.1.7', ...init.headers },
  })
}

describe('toUpstream', () => {
  it('forwards the path and query to the Cloud Run address', () => {
    const upstream = toUpstream(incoming('/api/businesses?city=Douala&page=2'), ENV) as Request

    expect(upstream).toBeInstanceOf(Request)
    expect(upstream.url).toBe('https://klnda-api-abc-ey.a.run.app/api/businesses?city=Douala&page=2')
  })

  it('adds the origin secret, so the run.app address alone gets nothing', () => {
    const upstream = toUpstream(incoming('/health'), ENV) as Request

    expect(upstream.headers.get('x-klnda-origin-auth')).toBe('origin-secret')
  })

  // A caller who guessed or stole the header name must not choose its value.
  it('replaces an origin secret the caller sent', () => {
    const upstream = toUpstream(incoming('/health', { headers: { 'x-klnda-origin-auth': 'forged' } }), ENV) as Request

    expect(upstream.headers.get('x-klnda-origin-auth')).toBe('origin-secret')
  })

  // The login throttle and every rate limit are keyed on this address (src/lib/proxyTrust.ts).
  it('starts X-Forwarded-For from the address Cloudflare verified, dropping any the caller wrote', () => {
    const upstream = toUpstream(
      incoming('/api/auth/login', { headers: { 'x-forwarded-for': '1.2.3.4', 'x-real-ip': '1.2.3.4', forwarded: 'for=1.2.3.4' } }),
      ENV,
    ) as Request

    expect(upstream.headers.get('x-forwarded-for')).toBe('102.244.1.7')
    expect(upstream.headers.get('x-real-ip')).toBeNull()
    expect(upstream.headers.get('forwarded')).toBeNull()
  })

  it('keeps the method, the cookies and the body', async () => {
    const upstream = toUpstream(
      incoming('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email: 'a@b.cm' }),
        headers: { cookie: 'sid=abc', 'content-type': 'application/json' },
      }),
      ENV,
    ) as Request

    expect(upstream.method).toBe('POST')
    expect(upstream.headers.get('cookie')).toBe('sid=abc')
    expect(await upstream.text()).toBe('{"email":"a@b.cm"}')
  })

  it('hands redirects back to the browser instead of following them', () => {
    const upstream = toUpstream(incoming('/api/auth/google/start'), ENV) as Request

    expect(upstream.redirect).toBe('manual')
  })

  // Fails closed: forwarding without the secret would be refused anyway, and forwarding without a
  // verified client address would put the proxy's own address in every throttle.
  it.each([
    ['the origin secret', { UPSTREAM_URL: ENV.UPSTREAM_URL }, 503],
    ['the upstream address', { ORIGIN_AUTH_SECRET: 'origin-secret' }, 503],
  ])('refuses to forward without %s', (_label, env, status) => {
    const result = toUpstream(incoming('/health'), env)

    expect(result).toBeInstanceOf(Response)
    expect((result as Response).status).toBe(status)
  })

  it('refuses a request without the address Cloudflare sets', () => {
    const result = toUpstream(new Request('https://api.klnda.cm/health'), ENV)

    expect((result as Response).status).toBe(400)
  })
})

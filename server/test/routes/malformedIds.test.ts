import type { HTTPMethods } from 'fastify'
import { describe, expect, it } from 'vitest'
import { isIdParamName } from '../../src/lib/ids.js'
import { createAdminSession, createTestBusiness, createVerifiedClientSession } from '../helpers/fixtures.js'
import { buildTestApp } from '../helpers/testApp.js'

// Identifier columns are uuids. A value of another shape used to reach Postgres, which refused it
// with 22P02, and the API answered 500: a server error for a caller's mistake, logged as a fault.
const MALFORMED = ['svc-1', '1 OR 1=1', '00000000-0000-0000-0000-00000000000Z', '%27']

describe('identifiers in the path (ASVS V2)', () => {
  // Every route, so one added later is covered without anyone remembering to add it here.
  it('answers 404, not 500, on every route when an id is not a uuid', async () => {
    const { app } = buildTestApp()
    const routes: { method: HTTPMethods; url: string }[] = []
    app.addHook('onRoute', (route) => {
      const params = [...route.url.matchAll(/:(\w+)/g)].map((m) => m[1] ?? '')
      if (!params.some(isIdParamName)) return
      for (const method of [route.method].flat()) {
        if (method !== 'HEAD') routes.push({ method, url: route.url })
      }
    })
    await app.ready()
    // A superadmin passes every admin guard, so the answer is about the id and nothing else.
    const admin = await createAdminSession(app, 'superadmin')

    expect(routes.length).toBeGreaterThan(20)
    for (const route of routes) {
      for (const bad of MALFORMED) {
        const url = route.url.replace(/:(\w+)/g, (whole, name: string) => (isIdParamName(name) ? encodeURIComponent(bad) : whole))
        const response = await app.inject({ method: route.method, url, headers: { cookie: admin.cookie } })
        expect({ route: `${route.method} ${route.url}`, bad, status: response.statusCode }).toEqual({
          route: `${route.method} ${route.url}`,
          bad,
          status: 404,
        })
      }
    }
  })
})

describe('service identifiers in a query string or body', () => {
  it('answers 404 to an availability request for a service id that is not a uuid', async () => {
    const { app } = buildTestApp()
    const { slug } = await createTestBusiness()

    const response = await app.inject({ method: 'GET', url: `/api/businesses/${slug}/availability?service_id=svc-1` })

    expect(response.statusCode).toBe(404)
  })

  it('answers 404 to a booking for a service id that is not a uuid', async () => {
    const { app } = buildTestApp()
    const { slug } = await createTestBusiness()
    const client = await createVerifiedClientSession(app)

    const response = await app.inject({
      method: 'POST',
      url: '/api/appointments',
      headers: { cookie: client.cookie },
      payload: { businessSlug: slug, serviceId: 'svc-1', date: '2099-01-05', time: '10:00' },
    })

    expect(response.statusCode).toBe(404)
  })
})

describe('a value of the wrong type that still reaches a query', () => {
  // The safety net behind the checks above: the caller's mistake is a 400, and the database's
  // message, which echoes the value, is not returned.
  it('answers 400 without the database message', async () => {
    const { app } = buildTestApp({
      wrapDb: (db) => ({
        query: (text, params) =>
          text.includes('FROM services')
            ? Promise.reject(Object.assign(new Error('invalid input syntax for type uuid: "x"'), { code: '22P02' }))
            : db.query(text, params),
      }),
    })
    const { slug } = await createTestBusiness()

    const response = await app.inject({ method: 'GET', url: `/api/businesses/${slug}` })

    expect(response.statusCode).toBe(400)
    expect(response.json()).toEqual({ error: { code: 'BAD_REQUEST' } })
    expect(response.body).not.toContain('invalid input syntax')
  })
})

import { describe, expect, it } from 'vitest'
import { canRecordGuide, GUIDE_KEYS } from '../../src/lib/guides.js'
import { createAdminSession, createBusinessOwnerSession, createVerifiedClientSession } from '../helpers/fixtures.js'
import { buildTestApp } from '../helpers/testApp.js'

describe('canRecordGuide', () => {
  it('lets each audience record only its own keys', () => {
    expect(canRecordGuide('client', 'client-tour')).toBe(true)
    expect(canRecordGuide('business_owner', 'pro-tour')).toBe(true)
    expect(canRecordGuide('business_owner', 'pro-link-shared')).toBe(true)
    expect(canRecordGuide('admin', 'admin-tour')).toBe(true)
    expect(canRecordGuide('superadmin', 'admin-tour')).toBe(true)

    expect(canRecordGuide('client', 'pro-tour')).toBe(false)
    expect(canRecordGuide('business_owner', 'admin-tour')).toBe(false)
    expect(canRecordGuide('admin', 'client-tour')).toBe(false)
  })

  // Keys come from the URL: anything that only looks like a key, or that an object inherits, is no key.
  it('refuses unknown keys, inherited properties and unknown roles', () => {
    expect(canRecordGuide('client', 'anything')).toBe(false)
    expect(canRecordGuide('client', 'constructor')).toBe(false)
    expect(canRecordGuide('client', '__proto__')).toBe(false)
    expect(canRecordGuide('robot', 'client-tour')).toBe(false)
  })

  it('names keys the database will accept', () => {
    for (const key of Object.keys(GUIDE_KEYS)) expect(key).toMatch(/^[a-z][a-z0-9-]{1,63}$/)
  })
})

describe('/api/me/guides', () => {
  it('requires a session', async () => {
    const { app } = buildTestApp()

    expect((await app.inject({ method: 'GET', url: '/api/me/guides' })).statusCode).toBe(401)
    expect((await app.inject({ method: 'PUT', url: '/api/me/guides/client-tour', payload: { status: 'done' } })).statusCode).toBe(401)
  })

  it('starts empty, then remembers what the user finished or dismissed', async () => {
    const { app } = buildTestApp()
    const { cookie } = await createBusinessOwnerSession(app)

    const before = await app.inject({ method: 'GET', url: '/api/me/guides', headers: { cookie } })
    expect(before.json()).toEqual({ guides: {} })

    const done = await app.inject({ method: 'PUT', url: '/api/me/guides/pro-tour', headers: { cookie }, payload: { status: 'done' } })
    expect(done.statusCode).toBe(204)
    await app.inject({ method: 'PUT', url: '/api/me/guides/pro-checklist', headers: { cookie }, payload: { status: 'dismissed' } })

    const after = await app.inject({ method: 'GET', url: '/api/me/guides', headers: { cookie } })
    expect(after.json()).toEqual({ guides: { 'pro-checklist': 'dismissed', 'pro-tour': 'done' } })
  })

  it('keeps one row per key, with the last answer', async () => {
    const { app } = buildTestApp()
    const { cookie } = await createVerifiedClientSession(app)

    await app.inject({ method: 'PUT', url: '/api/me/guides/client-tour', headers: { cookie }, payload: { status: 'dismissed' } })
    await app.inject({ method: 'PUT', url: '/api/me/guides/client-tour', headers: { cookie }, payload: { status: 'done' } })

    const guides = (await app.inject({ method: 'GET', url: '/api/me/guides', headers: { cookie } })).json().guides
    expect(guides).toEqual({ 'client-tour': 'done' })
  })

  // The defeat cases: a key from another audience, an invented key, a status that is not one.
  it('refuses a key outside the caller’s audience, or unknown, with nothing written', async () => {
    const { app } = buildTestApp()
    const { cookie } = await createVerifiedClientSession(app)

    for (const key of ['pro-tour', 'admin-tour', 'made-up-key', 'constructor']) {
      const response = await app.inject({ method: 'PUT', url: `/api/me/guides/${key}`, headers: { cookie }, payload: { status: 'done' } })
      expect(response.statusCode).toBe(404)
    }
    expect((await app.inject({ method: 'GET', url: '/api/me/guides', headers: { cookie } })).json()).toEqual({ guides: {} })
  })

  it('refuses a status that is not done or dismissed', async () => {
    const { app } = buildTestApp()
    const { cookie } = await createAdminSession(app)

    for (const payload of [{ status: 'seen' }, { status: 1 }, {}]) {
      const response = await app.inject({ method: 'PUT', url: '/api/me/guides/admin-tour', headers: { cookie }, payload })
      expect(response.statusCode).toBe(400)
    }
  })

  it('never shows one user what another one recorded', async () => {
    const { app } = buildTestApp()
    const first = await createVerifiedClientSession(app)
    const second = await createVerifiedClientSession(app)

    await app.inject({ method: 'PUT', url: '/api/me/guides/client-tour', headers: { cookie: first.cookie }, payload: { status: 'done' } })

    const seenBySecond = await app.inject({ method: 'GET', url: '/api/me/guides', headers: { cookie: second.cookie } })
    expect(seenBySecond.json()).toEqual({ guides: {} })
  })
})

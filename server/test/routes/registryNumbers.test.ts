import { describe, expect, it } from 'vitest'
import { normalizeRegistryNumber } from '../../src/lib/registryNumbers.js'
import { createAdminSession, createTestBusiness, unique } from '../helpers/fixtures.js'
import { buildTestApp } from '../helpers/testApp.js'

// Ban evasion at review time (spec §9.6): a banned business can come back under a new account and a
// new e-mail, not under a new RCCM or NIU. The admin sees the match before validating.

/** A registry number unique to this test run, so other tests' businesses never match. */
function rccmNumber() {
  return `RC/DLA/2026/B/${unique().replace(/[^0-9a-z]/gi, '').slice(-10)}`
}

describe('normalizeRegistryNumber', () => {
  it('compares numbers whatever their spacing, separators and case', () => {
    expect(normalizeRegistryNumber('RC/DLA/2024/B/1187')).toBe(normalizeRegistryNumber('rc dla 2024 b 1187'))
    expect(normalizeRegistryNumber(' P-0428.00001K ')).toBe('P042800001K')
    expect(normalizeRegistryNumber(null)).toBe('')
  })
})

describe('GET /api/admin/businesses/:id — registry matches', () => {
  it('alerts when the RCCM belongs to a banned business, even written differently', async () => {
    const { app } = buildTestApp()
    const { cookie } = await createAdminSession(app)
    const number = rccmNumber()
    const banned = await createTestBusiness({ kycStatus: 'BANNI', bannedAt: new Date(), rccm: number, niu: `P${unique().slice(-10)}X` })
    const comeback = await createTestBusiness({ kycStatus: 'ATTENTE', rccm: number.toLowerCase().replace(/\//g, ' '), niu: `P${unique().slice(-10)}Y` })

    const response = await app.inject({ method: 'GET', url: `/api/admin/businesses/${comeback.businessId}`, headers: { cookie } })

    const body = response.json()
    expect(body.registryAlert).toBe(true)
    expect(body.registryMatches).toEqual([
      expect.objectContaining({ id: banned.businessId, kycStatus: 'BANNI', shared: ['RCCM'], alert: true }),
    ])
  })

  it('alerts on a shared NIU with a suspended business too', async () => {
    const { app } = buildTestApp()
    const { cookie } = await createAdminSession(app)
    const niu = `P${unique().replace(/[^0-9a-z]/gi, '').slice(-10)}K`
    await createTestBusiness({ kycStatus: 'SUSPENDU', rccm: rccmNumber(), niu })
    const other = await createTestBusiness({ kycStatus: 'ATTENTE', rccm: rccmNumber(), niu })

    const body = (await app.inject({ method: 'GET', url: `/api/admin/businesses/${other.businessId}`, headers: { cookie } })).json()

    expect(body.registryAlert).toBe(true)
    expect(body.registryMatches[0]).toMatchObject({ shared: ['NIU'], alert: true })
  })

  // §2: a second outlet opens a second account, under the same company. Shown, not alarmed.
  it('shows a match with a business in good standing as information, not an alert', async () => {
    const { app } = buildTestApp()
    const { cookie } = await createAdminSession(app)
    const number = rccmNumber()
    await createTestBusiness({ kycStatus: 'VALIDE', rccm: number, niu: `P${unique().slice(-10)}A` })
    const outlet = await createTestBusiness({ kycStatus: 'ATTENTE', rccm: number, niu: `P${unique().slice(-10)}B` })

    const body = (await app.inject({ method: 'GET', url: `/api/admin/businesses/${outlet.businessId}`, headers: { cookie } })).json()

    expect(body.registryAlert).toBe(false)
    expect(body.registryMatches).toHaveLength(1)
    expect(body.registryMatches[0]).toMatchObject({ kycStatus: 'VALIDE', alert: false })
  })

  // A placeholder ("-", "0") would match every other placeholder: too short to mean anything.
  it('does not match placeholder numbers', async () => {
    const { app } = buildTestApp()
    const { cookie } = await createAdminSession(app)
    await createTestBusiness({ kycStatus: 'BANNI', bannedAt: new Date(), rccm: '-', niu: '0' })
    const business = await createTestBusiness({ kycStatus: 'ATTENTE', rccm: '-', niu: '0' })

    const body = (await app.inject({ method: 'GET', url: `/api/admin/businesses/${business.businessId}`, headers: { cookie } })).json()

    expect(body.registryMatches).toEqual([])
    expect(body.registryAlert).toBe(false)
  })
})

describe('GET /api/admin/businesses — the review queue', () => {
  it('flags the files that share a number with a banned business, and only those', async () => {
    const { app } = buildTestApp()
    const { cookie } = await createAdminSession(app)
    const number = rccmNumber()
    await createTestBusiness({ kycStatus: 'BANNI', bannedAt: new Date(), rccm: number, niu: `P${unique().slice(-10)}C` })
    const comeback = await createTestBusiness({ kycStatus: 'ATTENTE', rccm: number, niu: `P${unique().slice(-10)}D` })
    const clean = await createTestBusiness({ kycStatus: 'ATTENTE', rccm: rccmNumber(), niu: `P${unique().slice(-10)}E` })

    const body = (await app.inject({ method: 'GET', url: '/api/admin/businesses?status=ATTENTE', headers: { cookie } })).json()
    const flag = (id: string) => body.businesses.find((b: { id: string }) => b.id === id)?.registryAlert

    expect(flag(comeback.businessId)).toBe(true)
    expect(flag(clean.businessId)).toBe(false)
  })
})

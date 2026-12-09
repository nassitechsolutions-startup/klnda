import { describe, expect, it } from 'vitest'
import { createAdminSession, createOwnerSession, createTestBusiness, createVerifiedClientSession } from '../helpers/fixtures.js'
import { buildTestApp } from '../helpers/testApp.js'
import { testDb } from '../helpers/testDb.js'

/** The whole editable row, so a PUT never has to be assembled field by field in a test. */
async function currentSettings(app: Awaited<ReturnType<typeof buildTestApp>>['app'], cookie: string) {
  const response = await app.inject({ method: 'GET', url: '/api/admin/settings', headers: { cookie } })
  return response.json() as Record<string, unknown>
}

describe('GET /api/settings/public', () => {
  // §16 lists this route under "Public": the landing page, the businesses page and the
  // maintenance gate all read it before anyone has signed in.
  it('answers without a session', async () => {
    const { app } = buildTestApp()

    const response = await app.inject({ method: 'GET', url: '/api/settings/public' })

    expect(response.statusCode).toBe(200)
    const body = response.json()
    expect(body.pricing.monthlyXaf).toBeTypeOf('number')
    expect(body.trial.unit).toMatch(/^(days|weeks|months)$/)
    expect(body.contact.email).toBeTruthy()
    expect(body.platformStatus).toMatch(/^(normal|maintenance)$/)
  })

  it('never exposes the superadmin code or the audit columns', async () => {
    const { app } = buildTestApp()

    const response = await app.inject({ method: 'GET', url: '/api/settings/public' })

    expect(response.payload).not.toMatch(/superadmin/i)
    expect(response.payload).not.toMatch(/updated_by|updatedBy|code_hash/)
  })

  // An admin writes the maintenance copy while the site is still up. Publishing that draft would
  // let anyone read an outage explanation, and its planned time, before it happens.
  it('withholds the maintenance copy until maintenance is actually on', async () => {
    const { app } = buildTestApp()
    const admin = await createAdminSession(app, 'superadmin')
    const settings = await currentSettings(app, admin.cookie)

    const draft = await app.inject({
      method: 'PUT',
      url: '/api/admin/settings',
      headers: { cookie: admin.cookie },
      payload: { ...settings, platformStatus: 'normal', maintenanceMessage: 'Secret de maintenance.', maintenanceEta: 'demain 06:00' },
    })
    expect(draft.statusCode).toBe(200)

    const published = await app.inject({ method: 'GET', url: '/api/settings/public' })
    expect(published.json().maintenanceMessage).toBeNull()
    expect(published.json().maintenanceEta).toBeNull()
    expect(published.payload).not.toContain('Secret de maintenance.')

    const on = await app.inject({
      method: 'PUT',
      url: '/api/admin/settings',
      headers: { cookie: admin.cookie },
      payload: { ...settings, platformStatus: 'maintenance', maintenanceMessage: 'Secret de maintenance.', maintenanceEta: 'demain 06:00' },
    })
    expect(on.statusCode).toBe(200)

    const live = await app.inject({ method: 'GET', url: '/api/settings/public' })
    expect(live.json().maintenanceMessage).toBe('Secret de maintenance.')
    expect(live.json().maintenanceEta).toBe('demain 06:00')
  })
})

describe('GET /api/admin/settings', () => {
  it('requires an admin session', async () => {
    const { app } = buildTestApp()

    const anonymous = await app.inject({ method: 'GET', url: '/api/admin/settings' })
    expect(anonymous.statusCode).toBe(401)

    const client = await createVerifiedClientSession(app)
    const asClient = await app.inject({ method: 'GET', url: '/api/admin/settings', headers: { cookie: client.cookie } })
    expect(asClient.statusCode).toBe(403)
  })

  it('carries the maintenance draft, unlike the public view', async () => {
    const { app } = buildTestApp()
    const admin = await createAdminSession(app)
    const settings = await currentSettings(app, admin.cookie)

    await app.inject({
      method: 'PUT',
      url: '/api/admin/settings',
      headers: { cookie: admin.cookie },
      payload: { ...settings, platformStatus: 'normal', maintenanceMessage: 'Brouillon.' },
    })

    const response = await app.inject({ method: 'GET', url: '/api/admin/settings', headers: { cookie: admin.cookie } })
    expect(response.json().maintenanceMessage).toBe('Brouillon.')
  })
})

describe('PUT /api/admin/settings', () => {
  it('requires an admin session', async () => {
    const { app } = buildTestApp()
    const client = await createVerifiedClientSession(app)

    const response = await app.inject({
      method: 'PUT',
      url: '/api/admin/settings',
      headers: { cookie: client.cookie },
      payload: {},
    })

    expect(response.statusCode).toBe(403)
  })

  it('saves every field and reads it back', async () => {
    const { app } = buildTestApp()
    const admin = await createAdminSession(app)
    const settings = await currentSettings(app, admin.cookie)

    const response = await app.inject({
      method: 'PUT',
      url: '/api/admin/settings',
      headers: { cookie: admin.cookie },
      payload: {
        ...settings,
        priceMonthlyXaf: 15000,
        priceYearlyXaf: 150000,
        trialLength: 30,
        trialUnit: 'days',
        contactPhone: '+237 6 99 00 11 22',
        contactEmail: 'contact@klnda.test',
        contactAddress: 'Akwa, Douala',
      },
    })

    expect(response.statusCode).toBe(200)
    expect(response.json()).toMatchObject({
      priceMonthlyXaf: 15000,
      priceYearlyXaf: 150000,
      // 12 × 15 000 = 180 000; 150 000 saves 30 000, 16.7 %, rounded up.
      yearlyDiscountPct: 17,
      trialLength: 30,
      contactEmail: 'contact@klnda.test',
    })
  })

  // Decision of 2026-12-09: the badge is computed from the prices (migration 0027). An admin typed
  // "17 %" for a 20 % saving; a value sent now changes nothing.
  it('computes the discount from the prices, ignoring a value sent', async () => {
    const { app } = buildTestApp()
    const admin = await createAdminSession(app)
    const settings = await currentSettings(app, admin.cookie)

    const response = await app.inject({
      method: 'PUT',
      url: '/api/admin/settings',
      headers: { cookie: admin.cookie },
      // 12 × 12 500 = 150 000, so a 120 000 yearly price saves exactly 20 %.
      payload: { ...settings, priceMonthlyXaf: 12500, priceYearlyXaf: 120000, yearlyDiscountPct: 90 },
    })

    expect(response.statusCode).toBe(200)
    expect(response.json().yearlyDiscountPct).toBe(20)
    const published = await app.inject({ method: 'GET', url: '/api/settings/public' })
    expect(published.json().pricing.yearlyDiscountPct).toBe(20)
  })

  // A rule expressed twice drifts: the database's generated column and lib/pricing.ts must agree,
  // rounding up and never showing a decimal.
  it.each([
    [12000, 120000],
    [12500, 120000],
    [10000, 100000],
    [9999, 100000],
    [5000, 60000],
    [5000, 70000],
    [100000000, 1],
  ])('agrees with yearlyDiscountPercent for %i a month and %i a year', async (monthly, yearly) => {
    const { yearlyDiscountPercent } = await import('../../src/lib/pricing.js')
    const { app } = buildTestApp()
    const admin = await createAdminSession(app)
    const settings = await currentSettings(app, admin.cookie)

    const response = await app.inject({
      method: 'PUT',
      url: '/api/admin/settings',
      headers: { cookie: admin.cookie },
      payload: { ...settings, priceMonthlyXaf: monthly, priceYearlyXaf: yearly },
    })

    expect(response.statusCode).toBe(200)
    expect(response.json().yearlyDiscountPct).toBe(yearlyDiscountPercent(monthly, yearly))
    expect(Number.isInteger(response.json().yearlyDiscountPct)).toBe(true)
  })

  // The column cannot be written, even by a statement that bypasses the API.
  it('is generated by the database and cannot be written', async () => {
    await expect(testDb().query('UPDATE platform_settings SET yearly_discount_pct = 90 WHERE id = 1')).rejects.toThrow()
  })

  // The maintenance page falls back to the §13.4 default when the message is null. An empty
  // string would defeat that fallback while looking identical in the admin form.
  it('normalises a blank maintenance message to null', async () => {
    const { app } = buildTestApp()
    const admin = await createAdminSession(app)
    const settings = await currentSettings(app, admin.cookie)

    const response = await app.inject({
      method: 'PUT',
      url: '/api/admin/settings',
      headers: { cookie: admin.cookie },
      payload: { ...settings, maintenanceMessage: '   ', maintenanceEta: '  ' },
    })

    expect(response.json().maintenanceMessage).toBeNull()
    expect(response.json().maintenanceEta).toBeNull()
  })

  it('rejects a malformed payload', async () => {
    const { app } = buildTestApp()
    const admin = await createAdminSession(app)
    const settings = await currentSettings(app, admin.cookie)

    const badStatus = await app.inject({
      method: 'PUT',
      url: '/api/admin/settings',
      headers: { cookie: admin.cookie },
      payload: { ...settings, platformStatus: 'degraded' },
    })
    expect(badStatus.statusCode).toBe(400)

    const badPrice = await app.inject({
      method: 'PUT',
      url: '/api/admin/settings',
      headers: { cookie: admin.cookie },
      payload: { ...settings, priceMonthlyXaf: -1 },
    })
    expect(badPrice.statusCode).toBe(400)
  })

  describe('social links', () => {
    it('saves the links, shows them publicly, and hides a cleared one', async () => {
      const { app } = buildTestApp()
      const admin = await createAdminSession(app)
      const settings = await currentSettings(app, admin.cookie)

      const saved = await app.inject({
        method: 'PUT',
        url: '/api/admin/settings',
        headers: { cookie: admin.cookie },
        payload: { ...settings, socials: { facebook: ' https://www.facebook.com/klnda ', whatsapp: 'https://wa.me/237690000000', instagram: '' } },
      })
      expect(saved.statusCode).toBe(200)
      expect(saved.json().socials).toMatchObject({ facebook: 'https://www.facebook.com/klnda', whatsapp: 'https://wa.me/237690000000', instagram: null })

      const published = await app.inject({ method: 'GET', url: '/api/settings/public' })
      expect(published.json().socials).toMatchObject({ facebook: 'https://www.facebook.com/klnda', instagram: null })
    })

    // The footer puts each link in an href that every visitor clicks.
    it.each([
      ['a script', { facebook: 'javascript:alert(1)' }],
      ['plain http', { facebook: 'http://facebook.com/klnda' }],
      ['a lookalike domain', { facebook: 'https://facebook.com.evil.example/x' }],
      ['another network', { instagram: 'https://facebook.com/klnda' }],
      ['an unknown network', { myspace: 'https://myspace.com/klnda' }],
    ])('refuses %s and saves nothing', async (_label, socials) => {
      const { app } = buildTestApp()
      const admin = await createAdminSession(app)
      const settings = await currentSettings(app, admin.cookie)

      const response = await app.inject({ method: 'PUT', url: '/api/admin/settings', headers: { cookie: admin.cookie }, payload: { ...settings, socials } })

      expect(response.statusCode).toBe(400)
      const after = await currentSettings(app, admin.cookie)
      expect(after.socials).toEqual(settings.socials)
      // A link refused by its content names its network, so the form marks the right field.
      if (!('myspace' in socials)) expect(response.json().error).toMatchObject({ code: 'INVALID_SOCIAL_LINK', field: `socials.${Object.keys(socials)[0]}` })
    })

    it('leaves the links unchanged when a save does not send them', async () => {
      const { app } = buildTestApp()
      const admin = await createAdminSession(app)
      const settings = await currentSettings(app, admin.cookie)
      await app.inject({ method: 'PUT', url: '/api/admin/settings', headers: { cookie: admin.cookie }, payload: { ...settings, socials: { tiktok: 'https://www.tiktok.com/@klnda' } } })

      const { socials: _omitted, ...withoutSocials } = settings
      const response = await app.inject({ method: 'PUT', url: '/api/admin/settings', headers: { cookie: admin.cookie }, payload: withoutSocials })

      expect(response.statusCode).toBe(200)
      expect(response.json().socials.tiktok).toBe('https://www.tiktok.com/@klnda')
    })

    // The database refuses a non-https link even from a write that bypassed the API.
    it('is constrained to https:// in the database', async () => {
      await expect(testDb().query(`UPDATE platform_settings SET social_x = 'javascript:alert(1)' WHERE id = 1`)).rejects.toThrow()
    })
  })

  describe('audit trail (§13.3)', () => {
    it('records the field-level diff and a journal entry', async () => {
      const { app } = buildTestApp()
      const admin = await createAdminSession(app)
      const settings = await currentSettings(app, admin.cookie)

      await app.inject({
        method: 'PUT',
        url: '/api/admin/settings',
        headers: { cookie: admin.cookie },
        payload: { ...settings, priceMonthlyXaf: 20000 },
      })

      const history = await testDb().query<{ diff: Record<string, { from: unknown; to: unknown }> }>(
        'SELECT diff FROM platform_settings_history WHERE changed_by = $1 ORDER BY created_at DESC LIMIT 1',
        [admin.id],
      )
      expect(history.rows[0]?.diff).toMatchObject({ price_monthly_xaf: { to: 20000 } })

      const log = await testDb().query<{ action: string; target_type: string; metadata: { fields: string[] } }>(
        'SELECT action, target_type, metadata FROM moderation_log WHERE actor_user_id = $1 ORDER BY created_at DESC LIMIT 1',
        [admin.id],
      )
      expect(log.rows[0]?.action).toBe('settings_update')
      expect(log.rows[0]?.target_type).toBe('settings')
      expect(log.rows[0]?.metadata.fields).toContain('price_monthly_xaf')
    })

    // Filling the trail with no-op entries would bury the real ones.
    it('journals nothing when a save changed nothing', async () => {
      const { app } = buildTestApp()
      const admin = await createAdminSession(app)
      const settings = await currentSettings(app, admin.cookie)

      await app.inject({ method: 'PUT', url: '/api/admin/settings', headers: { cookie: admin.cookie }, payload: settings })

      const history = await testDb().query<{ n: string }>(
        'SELECT count(*)::int AS n FROM platform_settings_history WHERE changed_by = $1',
        [admin.id],
      )
      expect(Number(history.rows[0]?.n)).toBe(0)
    })
  })
})

// The site shows its test-payments banner from this (lib/paymentsMode.ts).
describe('GET /api/settings/public — payments mode', () => {
  it.each(['live', 'test'] as const)('tells the site payments are %s', async (paymentsMode) => {
    const { app } = buildTestApp({ paymentsMode })

    const response = await app.inject({ method: 'GET', url: '/api/settings/public' })

    expect(response.json().paymentsMode).toBe(paymentsMode)
  })
})

// And the subscription itself carries it, so the banner never depends on the settings loading.
describe('GET /api/pro/subscription — payments mode', () => {
  it('carries the payments mode with the subscription', async () => {
    const { app } = buildTestApp({ paymentsMode: 'test' })
    const { ownerEmail } = await createTestBusiness()
    const { cookie } = await createOwnerSession(app, ownerEmail)

    const response = await app.inject({ method: 'GET', url: '/api/pro/subscription', headers: { cookie } })

    expect(response.json().paymentsMode).toBe('test')
  })
})

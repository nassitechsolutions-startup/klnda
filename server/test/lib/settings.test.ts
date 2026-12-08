import { describe, expect, it } from 'vitest'
import { adminSettingsFrom, publicSettingsFrom, settingsDiff, type SettingsRow } from '../../src/lib/settings.js'

const ROW: SettingsRow = {
  price_monthly_xaf: 12000,
  price_yearly_xaf: 120000,
  yearly_discount_pct: 17,
  trial_length: 14,
  trial_unit: 'days',
  contact_phone: '+237 6 55 41 20 08',
  contact_email: 'bonjour@klnda.cm',
  contact_address: 'Rue Njo-Njo, Bonapriso, Douala',
  platform_status: 'normal',
  maintenance_message: 'Brouillon que personne ne doit lire.',
  maintenance_eta: "aujourd'hui 22:00",
  social_facebook: 'https://www.facebook.com/klnda',
  social_instagram: null,
  social_tiktok: null,
  social_linkedin: null,
  social_youtube: null,
  social_x: null,
  social_whatsapp: 'https://wa.me/237690000000',
}

const SOCIALS = {
  facebook: 'https://www.facebook.com/klnda',
  instagram: null,
  tiktok: null,
  linkedin: null,
  youtube: null,
  x: null,
  whatsapp: 'https://wa.me/237690000000',
}

describe('publicSettingsFrom', () => {
  it('exposes the prices, trial and contact details a visitor needs', () => {
    const published = publicSettingsFrom(ROW)

    expect(published.pricing).toEqual({ monthlyXaf: 12000, yearlyXaf: 120000, yearlyDiscountPct: 17 })
    expect(published.trial).toEqual({ length: 14, unit: 'days' })
    expect(published.contact).toEqual({
      phone: '+237 6 55 41 20 08',
      email: 'bonjour@klnda.cm',
      address: 'Rue Njo-Njo, Bonapriso, Douala',
    })
    expect(published.platformStatus).toBe('normal')
  })

  // An admin drafts the maintenance copy in the Général tab while the site is still up. A draft
  // explanation of an outage, and its planned time, is not something the world should read in
  // advance.
  it('withholds the maintenance copy while the platform is normal', () => {
    const published = publicSettingsFrom(ROW)

    expect(published.maintenanceMessage).toBeNull()
    expect(published.maintenanceEta).toBeNull()
  })

  it('publishes the maintenance copy once maintenance is on', () => {
    const published = publicSettingsFrom({ ...ROW, platform_status: 'maintenance' })

    expect(published.maintenanceMessage).toBe('Brouillon que personne ne doit lire.')
    expect(published.maintenanceEta).toBe("aujourd'hui 22:00")
  })

  // §5.7 keeps the superadmin code as a hash that is never exposed by the API (§6.5). The row
  // type does not even carry it, and this asserts the published object grows no such field.
  it('never leaks a secret or an audit column', () => {
    const published = JSON.stringify(publicSettingsFrom({ ...ROW, platform_status: 'maintenance' }))

    expect(published).not.toMatch(/superadmin/i)
    expect(published).not.toMatch(/updated_by|updatedBy/)
  })
})

describe('adminSettingsFrom', () => {
  // The editing view is the one place the draft has to be readable, otherwise an admin could not
  // see what they typed last time.
  it('carries the maintenance draft even while the platform is normal', () => {
    const editing = adminSettingsFrom(ROW)

    expect(editing.platformStatus).toBe('normal')
    expect(editing.maintenanceMessage).toBe('Brouillon que personne ne doit lire.')
    expect(editing.maintenanceEta).toBe("aujourd'hui 22:00")
  })

  it('maps every editable column', () => {
    expect(adminSettingsFrom(ROW)).toEqual({
      priceMonthlyXaf: 12000,
      priceYearlyXaf: 120000,
      yearlyDiscountPct: 17,
      trialLength: 14,
      trialUnit: 'days',
      contactPhone: '+237 6 55 41 20 08',
      contactEmail: 'bonjour@klnda.cm',
      contactAddress: 'Rue Njo-Njo, Bonapriso, Douala',
      platformStatus: 'normal',
      maintenanceMessage: 'Brouillon que personne ne doit lire.',
      maintenanceEta: "aujourd'hui 22:00",
      socials: SOCIALS,
    })
  })
})

describe('social links', () => {
  // The footer shows only the networks that are set.
  it('publishes every network, null where none is set', () => {
    expect(publicSettingsFrom(ROW).socials).toEqual(SOCIALS)
  })

  it('records a changed link in the diff', () => {
    expect(settingsDiff(ROW, { ...ROW, social_instagram: 'https://instagram.com/klnda' })).toEqual({
      social_instagram: { from: null, to: 'https://instagram.com/klnda' },
    })
  })
})

describe('settingsDiff', () => {
  it('reports nothing when a save changed nothing', () => {
    expect(settingsDiff(ROW, { ...ROW })).toEqual({})
  })

  // The trail answers "what did this admin change", so it lists only what moved rather than
  // restating the whole row on every save.
  it('lists only the fields that moved, with both values', () => {
    const after: SettingsRow = { ...ROW, price_monthly_xaf: 15000, platform_status: 'maintenance' }

    expect(settingsDiff(ROW, after)).toEqual({
      price_monthly_xaf: { from: 12000, to: 15000 },
      platform_status: { from: 'normal', to: 'maintenance' },
    })
  })

  it('records a value cleared to null', () => {
    const after: SettingsRow = { ...ROW, maintenance_eta: null }

    expect(settingsDiff(ROW, after)).toEqual({ maintenance_eta: { from: "aujourd'hui 22:00", to: null } })
  })
})

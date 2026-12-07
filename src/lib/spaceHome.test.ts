import { describe, expect, it } from 'vitest'
import { canEnter, destinationAfterLogin, spaceHome, spaceOf } from './spaceHome'

const client = { role: 'client' }
const pro = { role: 'business_owner', hasBusiness: true }
const newPro = { role: 'business_owner', hasBusiness: false }
const admin = { role: 'admin' }
const superadmin = { role: 'superadmin' }

describe('spaceHome', () => {
  it.each([
    [client, '/mes-rendez-vous'],
    [pro, '/pro'],
    [newPro, '/onboarding-entreprise'],
    [admin, '/admin'],
    [superadmin, '/admin'],
    [{ role: 'unknown' }, '/'],
    [null, '/'],
  ])('sends %j to %s', (user, path) => {
    expect(spaceHome(user)).toBe(path)
  })
})

describe('spaceOf', () => {
  it.each([
    ['/pro', 'pro'],
    ['/pro/demandes?tab=history', 'pro'],
    ['/onboarding-entreprise', 'onboarding'],
    ['/admin/entreprises/abc', 'admin'],
    ['/admin/changement-mot-de-passe', 'admin'],
    ['/mes-rendez-vous', 'client'],
    ['/salon-eclat', null],
    ['/professionnel', null],
    ['/recherche?q=pro', null],
    ['/', null],
  ])('%s belongs to %s', (path, space) => {
    expect(spaceOf(path)).toBe(space)
  })
})

describe('canEnter', () => {
  it('lets each account into its own space only', () => {
    expect(canEnter(client, 'client')).toBe(true)
    expect(canEnter(client, 'pro')).toBe(false)
    expect(canEnter(client, 'admin')).toBe(false)
    expect(canEnter(pro, 'pro')).toBe(true)
    expect(canEnter(pro, 'client')).toBe(false)
    expect(canEnter(admin, 'admin')).toBe(true)
    expect(canEnter(admin, 'pro')).toBe(false)
  })

  it('keeps a business owner without a business out of the espace pro and in the onboarding, and the reverse', () => {
    expect(canEnter(newPro, 'pro')).toBe(false)
    expect(canEnter(newPro, 'onboarding')).toBe(true)
    expect(canEnter(pro, 'onboarding')).toBe(false)
  })
})

describe('destinationAfterLogin', () => {
  // The defect: a client who had tried to open an espace pro page landed on it after logging in.
  it('never sends an account to a page of another kind of account', () => {
    expect(destinationAfterLogin(client, '/pro/demandes')).toBe('/mes-rendez-vous')
    expect(destinationAfterLogin(pro, '/mes-rendez-vous')).toBe('/pro')
    expect(destinationAfterLogin(client, '/admin/entreprises')).toBe('/mes-rendez-vous')
    expect(destinationAfterLogin(newPro, '/pro/services')).toBe('/onboarding-entreprise')
  })

  it('goes back to the page tried when the account may open it', () => {
    expect(destinationAfterLogin(pro, '/pro/demandes')).toBe('/pro/demandes')
    expect(destinationAfterLogin(client, '/salon-eclat')).toBe('/salon-eclat')
    expect(destinationAfterLogin(admin, '/admin/moderation')).toBe('/admin/moderation')
  })

  it("goes home when there was no page to go back to", () => {
    expect(destinationAfterLogin(newPro, undefined)).toBe('/onboarding-entreprise')
    expect(destinationAfterLogin(client, undefined)).toBe('/mes-rendez-vous')
  })
})

describe('review findings', () => {
  const banned = { role: 'business_owner', hasBusiness: false, businessBanned: true }
  const tempAdmin = { role: 'admin', mustChangePassword: true }

  it('sends the owner of a banned business to neither the espace pro nor the onboarding', () => {
    expect(canEnter(banned, 'pro')).toBe(false)
    expect(canEnter(banned, 'onboarding')).toBe(false)
    expect(spaceHome(banned)).toBe('/pro')
  })

  it('sends an admin on a temporary password to the change page, whatever was asked', () => {
    expect(spaceHome(tempAdmin)).toBe('/admin/changement-mot-de-passe')
    expect(destinationAfterLogin(tempAdmin, '/admin/entreprises')).toBe('/admin/changement-mot-de-passe')
  })

  it('recognises a space whatever the case of the address', () => {
    expect(spaceOf('/PRO/demandes')).toBe('pro')
    expect(destinationAfterLogin(client, '/PRO/demandes')).toBe('/mes-rendez-vous')
  })
})

import { describe, expect, it } from 'vitest'
import { checklistSteps, type ChecklistInput } from './checklist'

const NEW_ACCOUNT: ChecklistInput = {
  verification: { status: 'ATTENTE' },
  profile: { logoUrl: null, bannerUrl: null },
  services: [],
  subscription: { plan: 'trial', hasAccess: true },
  guides: {},
}

function doneIds(input: ChecklistInput) {
  return checklistSteps(input)
    .filter((step) => step.done)
    .map((step) => step.id)
}

describe('checklistSteps', () => {
  it('lists the six steps in order, none done for a new account', () => {
    const steps = checklistSteps(NEW_ACCOUNT)
    expect(steps.map((s) => s.id)).toEqual(['verification', 'images', 'services', 'hours', 'share', 'subscription'])
    expect(steps.every((s) => !s.done)).toBe(true)
  })

  // Done because of what is in the account, not because anyone ticked it.
  it('ticks each step from the account itself', () => {
    expect(doneIds({ ...NEW_ACCOUNT, verification: { status: 'VALIDE' } })).toEqual(['verification'])
    expect(doneIds({ ...NEW_ACCOUNT, services: [{ id: 's1' }] })).toEqual(['services'])
    expect(doneIds({ ...NEW_ACCOUNT, subscription: { plan: 'monthly', hasAccess: true } })).toEqual(['subscription'])
    expect(doneIds({ ...NEW_ACCOUNT, guides: { 'pro-hours-reviewed': 'done', 'pro-link-shared': 'done' } })).toEqual(['hours', 'share'])
  })

  it('wants both images, not one', () => {
    expect(doneIds({ ...NEW_ACCOUNT, profile: { logoUrl: 'https://media/logo.png', bannerUrl: null } })).toEqual([])
    expect(doneIds({ ...NEW_ACCOUNT, profile: { logoUrl: 'https://media/logo.png', bannerUrl: 'https://media/b.png' } })).toEqual(['images'])
  })

  // The defect: a paid period that has ended still reads ACTIF until a job notices. The dates
  // decide, so a lapsed paid plan is not a chosen plan.
  it('does not count a paid plan whose period has ended', () => {
    expect(doneIds({ ...NEW_ACCOUNT, subscription: { plan: 'monthly', hasAccess: false } })).toEqual([])
  })

  // A trial, a rejected file or a dismissed (not done) guide is not a finished step.
  it('does not count what only looks finished', () => {
    expect(doneIds({ ...NEW_ACCOUNT, verification: { status: 'REJETE' } })).toEqual([])
    expect(doneIds({ ...NEW_ACCOUNT, subscription: { plan: 'trial', hasAccess: true } })).toEqual([])
    expect(doneIds({ ...NEW_ACCOUNT, guides: { 'pro-hours-reviewed': 'dismissed' } })).toEqual([])
  })

  it('sends each step to the screen where it is done', () => {
    const to = Object.fromEntries(checklistSteps(NEW_ACCOUNT).map((s) => [s.id, s.to]))
    expect(to).toEqual({
      verification: '/pro/profil',
      images: '/pro/profil',
      services: '/pro/services',
      hours: '/pro/horaires',
      share: '/pro/profil',
      subscription: '/pro/abonnement',
    })
  })
})

import { describe, expect, it } from 'vitest'
import { localised } from './notificationText'

describe('localised', () => {
  const payload = { businessName: 'Salon Éclat', slot: 'lundi 8 décembre à 10:00', slotAt: '2026-12-08T09:00:00Z', timeZone: 'Africa/Douala' }

  // Review finding: a client whose account is in French reading the site in English saw a French date.
  it('writes the slot again in the language the site is shown in', () => {
    expect(localised(payload, 'en').slot).toBe('Tuesday 8 December at 10:00')
    expect(localised(payload, 'fr').slot).toMatch(/mardi 8 décembre .*10:00/)
  })

  it('keeps the slot text when there is no instant (an older notification)', () => {
    expect(localised({ slot: 'lundi 10:00' }, 'en').slot).toBe('lundi 10:00')
  })
})

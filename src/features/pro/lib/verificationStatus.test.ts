import { describe, expect, it } from 'vitest'
import type { ProVerificationStatus } from './proApi'
import { showsKycBanner, verificationStateView } from './verificationStatus'

const ALL: ProVerificationStatus[] = ['VALIDE', 'ATTENTE', 'REJETE', 'SUSPENDU']

describe('verificationStateView', () => {
  // The exact per-state action table of klnda-spec.md §9.3. This is where the spec and the mockup
  // disagree — the mockup draws all three buttons on every state — so it is pinned down here.
  it.each([
    ['VALIDE', { canResubmit: false, canViewDocuments: true, canContactSupport: false, showsReason: false }],
    ['ATTENTE', { canResubmit: false, canViewDocuments: true, canContactSupport: false, showsReason: false }],
    ['REJETE', { canResubmit: true, canViewDocuments: true, canContactSupport: true, showsReason: true }],
    ['SUSPENDU', { canResubmit: false, canViewDocuments: false, canContactSupport: true, showsReason: true }],
  ] as const)('offers exactly the %s actions of §9.3', (status, expected) => {
    const view = verificationStateView(status)

    expect({
      canResubmit: view.canResubmit,
      canViewDocuments: view.canViewDocuments,
      canContactSupport: view.canContactSupport,
      showsReason: view.showsReason,
    }).toEqual(expected)
  })

  // Resubmitting is the documented way out of a rejection and of nothing else. A suspension is
  // lifted by an admin (§9.4), so offering it there would promise a route that does not exist.
  it('offers resubmission on a rejection only', () => {
    const resubmittable = ALL.filter((status) => verificationStateView(status).canResubmit)

    expect(resubmittable).toEqual(['REJETE'])
  })

  it('gives every state an icon and a badge style', () => {
    for (const status of ALL) {
      const view = verificationStateView(status)
      expect(view.icon).toBeTruthy()
      expect(view.badgeClassName).toBeTruthy()
      expect(view.iconClassName).toBeTruthy()
    }
  })
})

describe('showsKycBanner', () => {
  // §9.7: in ATTENTE and REJETE the business is absent from search and takes no bookings, which
  // is worth repeating on every pro screen. Once approved or suspended there is nothing pending,
  // so a permanent banner would just be noise.
  it('shows only while the file is unresolved', () => {
    expect(ALL.filter(showsKycBanner)).toEqual(['ATTENTE', 'REJETE'])
  })
})

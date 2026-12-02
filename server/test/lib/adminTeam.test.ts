import { describe, expect, it } from 'vitest'
import { adminAccountView, canRemoveAdmin, generateTemporaryPassword } from '../../src/lib/adminTeam.js'

describe('canRemoveAdmin', () => {
  // §6.5: "Un superadmin ne peut pas être retiré depuis l'UI." Enforced here as well as hidden in
  // the frontend, because a hidden button is not an access control.
  it('refuses a superadmin and allows a plain admin', () => {
    expect(canRemoveAdmin('superadmin')).toBe(false)
    expect(canRemoveAdmin('admin')).toBe(true)
  })
})

describe('adminAccountView', () => {
  it('serialises an account that has signed in', () => {
    expect(
      adminAccountView({
        id: 'a1',
        full_name: 'Marthe Eyenga',
        email: 'marthe@klnda.cm',
        role: 'admin',
        last_login_at: new Date('2026-07-12T08:00:00.000Z'),
        invite_pending: false,
      }),
    ).toEqual({
      id: 'a1',
      fullName: 'Marthe Eyenga',
      email: 'marthe@klnda.cm',
      role: 'admin',
      lastLoginAt: '2026-07-12T08:00:00.000Z',
      invitePending: false,
    })
  })

  // §6.5: a newly created admin shows as "jamais connecté" until their first sign-in, which the
  // frontend renders from this null.
  it('leaves lastLoginAt null for an account that never signed in', () => {
    const view = adminAccountView({
      id: 'a2',
      full_name: 'Serge Fomba',
      email: 'serge@klnda.cm',
      role: 'admin',
      last_login_at: null,
      invite_pending: true,
    })

    expect(view.lastLoginAt).toBeNull()
    expect(view.invitePending).toBe(true)
  })

  // Anything that is not a superadmin is a plain admin, so an unexpected role string cannot
  // accidentally present as elevated.
  it('narrows an unknown role to admin rather than trusting it', () => {
    expect(adminAccountView({ id: 'a3', full_name: 'X', email: 'x@y.cm', role: 'root', last_login_at: null, invite_pending: false }).role).toBe('admin')
    expect(adminAccountView({ id: 'a4', full_name: 'X', email: 'x@y.cm', role: 'superadmin', last_login_at: null, invite_pending: false }).role).toBe(
      'superadmin',
    )
  })

  // Nothing about credentials belongs in a list the back-office renders.
  it('carries no password material', () => {
    const serialised = JSON.stringify(
      adminAccountView({ id: 'a5', full_name: 'X', email: 'x@y.cm', role: 'admin', last_login_at: null, invite_pending: false }),
    )

    expect(serialised).not.toMatch(/password|hash|temp/i)
  })
})

describe('generateTemporaryPassword', () => {
  it('is long enough to be worth e-mailing', () => {
    expect(generateTemporaryPassword().length).toBe(16)
  })

  // These are read wrong when a password is dictated over the phone or copied by eye, and an
  // admin who mistypes their one-time password has no way to retry it.
  it('avoids the characters that are confused for one another', () => {
    const sample = Array.from({ length: 200 }, generateTemporaryPassword).join('')

    expect(sample).not.toMatch(/[0O1lI]/)
  })

  it('does not repeat itself', () => {
    const generated = new Set(Array.from({ length: 100 }, generateTemporaryPassword))

    expect(generated.size).toBe(100)
  })

  it('uses a mix of cases and digits', () => {
    const sample = Array.from({ length: 50 }, generateTemporaryPassword).join('')

    expect(sample).toMatch(/[a-z]/)
    expect(sample).toMatch(/[A-Z]/)
    expect(sample).toMatch(/[2-9]/)
  })
})

/**
 * Which account goes where. One table for every place that decides it: "Mon espace" on the public
 * pages, the page after logging in, and the pages that check who may open them.
 *
 * Before this, the page after login was simply the one the person had been trying to open, never
 * checked against their account: a client could land on the espace pro and read "réservé aux
 * comptes professionnels". And a business owner whose onboarding was never sent was sent to the
 * espace pro, where every request fails because there is no business yet.
 *
 * Navigation only: the API checks the role on every call (ASVS V4/V8), whatever this says.
 */

export interface SpaceUser {
  role: string
  /** Business owners only: whether the onboarding was sent (GET /api/me). */
  hasBusiness?: boolean
  /** Business owners only: their business was banned; neither space can serve them. */
  businessBanned?: boolean
  /** Admins only: a temporary password still to change; only the change page works. */
  mustChangePassword?: boolean
}

/** Where an admin on a temporary password has to go first. */
export const PASSWORD_CHANGE_PATH = '/admin/changement-mot-de-passe'

export type Space = 'client' | 'pro' | 'onboarding' | 'admin'

/** The space a path belongs to; null for the public pages anyone may open. */
export function spaceOf(path: string): Space | null {
  // React Router matches routes whatever the case: so does this.
  const pathname = (path.split(/[?#]/)[0] ?? '').toLowerCase()
  const under = (prefix: string) => pathname === prefix || pathname.startsWith(`${prefix}/`)
  if (under('/pro')) return 'pro'
  if (under('/onboarding-entreprise')) return 'onboarding'
  if (under('/admin')) return 'admin'
  if (under('/mes-rendez-vous')) return 'client'
  return null
}

export function canEnter(user: SpaceUser, space: Space): boolean {
  switch (space) {
    case 'client':
      return user.role === 'client'
    case 'pro':
      return user.role === 'business_owner' && user.hasBusiness !== false && user.businessBanned !== true
    case 'onboarding':
      // Unknown (an older API): neither space bounces the owner to the other, so no redirect loop.
      return user.role === 'business_owner' && user.hasBusiness !== true && user.businessBanned !== true
    case 'admin':
      return user.role === 'admin' || user.role === 'superadmin'
  }
}

/** The home of an account: where "Mon espace" and a plain login lead. */
export function spaceHome(user: SpaceUser | null | undefined): string {
  switch (user?.role) {
    case 'business_owner':
      return user.hasBusiness === false && user.businessBanned !== true ? '/onboarding-entreprise' : '/pro'
    case 'client':
      return '/mes-rendez-vous'
    case 'admin':
    case 'superadmin':
      return user.mustChangePassword ? PASSWORD_CHANGE_PATH : '/admin'
    default:
      return '/'
  }
}

/**
 * After logging in: back to the page the person was trying to open, but only if their account may
 * open it; otherwise their own home.
 */
export function destinationAfterLogin(user: SpaceUser | null | undefined, from: string | undefined): string {
  if (!user) return '/'
  // A temporary password first: nothing else in the back-office answers until it is changed.
  if (user.mustChangePassword && (user.role === 'admin' || user.role === 'superadmin')) return PASSWORD_CHANGE_PATH
  if (from) {
    const space = spaceOf(from)
    if (space === null || canEnter(user, space)) return from
  }
  return spaceHome(user)
}

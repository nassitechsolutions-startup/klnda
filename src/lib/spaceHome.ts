/**
 * Where each kind of account lives: the page a signed-in user is sent to after logging in, and
 * the target of "Mon espace" on the public pages.
 */
export function spaceHome(role: string | undefined): string {
  switch (role) {
    case 'business_owner':
      return '/pro'
    case 'client':
      return '/mes-rendez-vous'
    case 'admin':
    case 'superadmin':
      return '/admin'
    default:
      return '/'
  }
}

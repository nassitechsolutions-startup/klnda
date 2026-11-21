/**
 * First-use guidance: the guided tours and the "getting started" steps a user can mark as finished
 * or dismissed (table `user_guides`).
 *
 * Each key belongs to one audience. A key outside the caller's audience is refused, so a client
 * cannot fill the table with keys that mean nothing for them, and the set of keys stays exactly the
 * set the frontend knows how to show.
 */
export type GuideAudience = 'client' | 'pro' | 'admin'
export type GuideStatus = 'done' | 'dismissed'

export const GUIDE_STATUSES: readonly GuideStatus[] = ['done', 'dismissed']

export const GUIDE_KEYS: Readonly<Record<string, GuideAudience>> = {
  // The tour shown on a client's first visit to "Mes rendez-vous".
  'client-tour': 'client',
  // The tour of the business space, shown on the first visit to its overview.
  'pro-tour': 'pro',
  // The "getting started" checklist as a whole, when the owner closes it.
  'pro-checklist': 'pro',
  // Checklist steps that leave no other trace in the data.
  'pro-hours-reviewed': 'pro',
  'pro-link-shared': 'pro',
  // The tour of the back office, shown on the first visit to its overview.
  'admin-tour': 'admin',
}

export function audienceOf(role: string): GuideAudience | null {
  if (role === 'client') return 'client'
  if (role === 'business_owner') return 'pro'
  if (role === 'admin' || role === 'superadmin') return 'admin'
  return null
}

/** Whether a user with this role may record this key. */
export function canRecordGuide(role: string, key: string): boolean {
  const audience = audienceOf(role)
  return audience !== null && Object.hasOwn(GUIDE_KEYS, key) && GUIDE_KEYS[key] === audience
}

export function isGuideStatus(value: unknown): value is GuideStatus {
  return typeof value === 'string' && (GUIDE_STATUSES as readonly string[]).includes(value)
}

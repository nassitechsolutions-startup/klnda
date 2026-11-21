import { apiFetch } from '@/lib/api'

/**
 * First-use guidance the signed-in user has finished or dismissed (server: /api/me/guides).
 *
 * Kept on the server rather than in localStorage so a tour seen on one device does not play again
 * on the next, and so checklist steps that leave no other trace survive a change of device.
 */
export type GuideStatus = 'done' | 'dismissed'

export type GuideKey = 'client-tour' | 'pro-tour' | 'pro-checklist' | 'pro-hours-reviewed' | 'pro-link-shared' | 'admin-tour'

export type GuideStatuses = Partial<Record<GuideKey, GuideStatus>>

export function getGuides() {
  return apiFetch<{ guides: GuideStatuses }>('/api/me/guides')
}

export function markGuide(key: GuideKey, status: GuideStatus) {
  return apiFetch<null>(`/api/me/guides/${key}`, { method: 'PUT', body: JSON.stringify({ status }) })
}

/**
 * Records a step from a screen that does not hold the guide state, such as copying the booking
 * link. Fire and forget: a failure only means the checklist shows the step as still to do.
 */
export function recordGuide(key: GuideKey) {
  markGuide(key, 'done').catch(() => undefined)
}

import type { ProProfile, ProService, ProSubscriptionView, ProVerification } from '@/features/pro/lib/proApi'
import type { GuideStatuses } from './guidesApi'

/**
 * The "getting started" steps of a business space, in the order an owner should take them.
 *
 * Each step is done because of what is actually in the account — a service exists, a logo was
 * uploaded, the subscription is active — not because the owner ticked it. Only the two steps that
 * leave no other trace (checking the opening hours, sharing the booking link) come from the guide
 * statuses, and those are recorded by the action itself (saving the hours, copying the link).
 */
export type ChecklistStepId = 'verification' | 'images' | 'services' | 'hours' | 'share' | 'subscription'

export interface ChecklistStep {
  id: ChecklistStepId
  done: boolean
  /** Where the owner goes to do it. */
  to: string
}

export interface ChecklistInput {
  verification: Pick<ProVerification, 'status'>
  profile: Pick<ProProfile, 'logoUrl' | 'bannerUrl'>
  services: Pick<ProService, 'id'>[]
  subscription: Pick<ProSubscriptionView, 'plan' | 'hasAccess'>
  guides: GuideStatuses
}

export function checklistSteps({ verification, profile, services, subscription, guides }: ChecklistInput): ChecklistStep[] {
  return [
    { id: 'verification', done: verification.status === 'VALIDE', to: '/pro/profil' },
    { id: 'images', done: Boolean(profile.logoUrl && profile.bannerUrl), to: '/pro/profil' },
    { id: 'services', done: services.length > 0, to: '/pro/services' },
    { id: 'hours', done: guides['pro-hours-reviewed'] === 'done', to: '/pro/horaires' },
    { id: 'share', done: guides['pro-link-shared'] === 'done', to: '/pro/profil' },
    // A paid plan the business has access to now: a status of ACTIF can outlive the period it
    // was paid for until a job notices, so the dates decide (server lib/entitlement.ts).
    { id: 'subscription', done: subscription.hasAccess && subscription.plan !== 'trial', to: '/pro/abonnement' },
  ]
}

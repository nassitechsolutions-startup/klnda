import { describe, expect, it } from 'vitest'
import { notificationLink } from './notificationsApi'

describe('notificationLink', () => {
  it.each([
    ['appt_confirmed_client', '/mes-rendez-vous'],
    ['appt_requested_client', '/mes-rendez-vous'],
    ['appt_cancelled_client', '/mes-rendez-vous'],
    ['appt_requested_business', '/pro/demandes'],
    ['appt_cancelled_business', '/pro/demandes'],
    ['appt_reschedule_requested', '/pro/demandes'],
    ['sub_payment_failed', '/pro/abonnement'],
    ['kyc_rejected', '/pro/vue-ensemble'],
    ['gcal_sync_error', '/pro/profil'],
    ['admin_kyc_submitted', '/admin/entreprises'],
    ['something_new', '/'],
  ])('sends %s to %s', (kind, path) => {
    expect(notificationLink(kind)).toBe(path)
  })
})

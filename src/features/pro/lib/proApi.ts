import { apiFetch, apiFetchBlob, apiUpload } from '@/lib/api'
import type { AppointmentStatus } from '@/lib/appointmentStatus'

export type { AppointmentStatus }

export interface ProAppointment {
  id: string
  publicRef: string
  status: AppointmentStatus
  startsAt: string
  endsAt: string
  requestedAt: string
  decidedAt: string | null
  declineReason: string | null
  proposedStartsAt: string | null
  service: { name: string; durationMinutes: number; priceXaf: number; bufferMinutes: number }
  client: { name: string; phone: string }
}

export function getRequests(tab: 'pending' | 'history') {
  return apiFetch<{ appointments: ProAppointment[] }>(`/api/pro/requests?tab=${tab}`)
}

export interface AvailabilitySlot {
  time: string
  available: boolean
}

export interface AvailabilityDay {
  date: string
  weekday: number
  isClosed: boolean
  closureReason: string | null
  freeCount: number
  slots: AvailabilitySlot[]
}

export function getProAvailability(params: { durationMinutes: number; from: string; days: number }) {
  const query = new URLSearchParams({
    durationMinutes: String(params.durationMinutes),
    from: params.from,
    days: String(params.days),
  })
  return apiFetch<{ timezone: string; days: AvailabilityDay[] }>(`/api/pro/availability?${query}`)
}

export function confirmAppointment(id: string) {
  return apiFetch<{ id: string; status: AppointmentStatus }>(`/api/pro/appointments/${id}/confirm`, { method: 'POST' })
}

export function declineAppointment(id: string, reason: string) {
  return apiFetch<{ id: string; status: AppointmentStatus }>(`/api/pro/appointments/${id}/decline`, {
    method: 'POST',
    body: JSON.stringify({ reason }),
  })
}

export function proposeAppointment(id: string, body: { date: string; time: string }) {
  return apiFetch<{ id: string; status: AppointmentStatus; startsAt: string; endsAt: string }>(`/api/pro/appointments/${id}/propose`, {
    method: 'POST',
    body: JSON.stringify(body),
  })
}

export function markNoShow(id: string) {
  return apiFetch<{ id: string; status: AppointmentStatus }>(`/api/pro/appointments/${id}/no-show`, { method: 'POST' })
}

export function unmarkNoShow(id: string) {
  return apiFetch<{ id: string; status: AppointmentStatus }>(`/api/pro/appointments/${id}/no-show`, { method: 'DELETE' })
}

export interface ProOverview {
  todayConfirmedCount: number
  pendingCount: number
  weekBookingsCount: number
  fillRatePercent: number
}

export function getOverview() {
  return apiFetch<ProOverview>('/api/pro/overview')
}

export interface AgendaDayRow {
  time: string
  appointments: ProAppointment[]
}

export interface DayAgenda {
  view: 'day'
  date: string
  isClosed: boolean
  rows: AgendaDayRow[]
}

export interface WeekAgendaDay {
  date: string
  weekday: number
  isClosed: boolean
}

export interface WeekAgendaCell {
  date: string
  appointments: ProAppointment[]
}

export interface WeekAgendaRow {
  time: string
  cells: WeekAgendaCell[]
}

export interface WeekAgenda {
  view: 'week'
  weekStart: string
  days: WeekAgendaDay[]
  rows: WeekAgendaRow[]
}

export function getDayAgenda(date: string) {
  return apiFetch<DayAgenda>(`/api/pro/agenda?view=day&date=${date}`)
}

export function getWeekAgenda(date: string) {
  return apiFetch<WeekAgenda>(`/api/pro/agenda?view=week&date=${date}`)
}

export type SubscriptionStatus = 'ESSAI' | 'ACTIF' | 'IMPAYE' | 'COUPE' | 'RESILIE' | 'EXPIRE'
export type SubscriptionPlan = 'trial' | 'monthly' | 'yearly'

export interface ProSubscription {
  /** "test" while payments go through SasPay's sandbox (server lib/paymentsMode.ts). */
  paymentsMode?: 'live' | 'test'
  /** The number the payment form starts from (the account's); the payer can change it. */
  defaultMsisdn?: string | null
  status: SubscriptionStatus
  plan: SubscriptionPlan
  amountXaf: number
  trialStartedAt: string | null
  trialEndsAt: string | null
  trialDaysLeft: number | null
  trialLengthDays: number
  currentPeriodStart: string | null
  currentPeriodEnd: string | null
  nextDueOn: string | null
  autoRenew: boolean
  pastDueSince: string | null
  cutOffAt: string | null
  cancelRequestedAt: string | null
  accessEndsAt: string | null
  previousPlan: SubscriptionPlan | null
  prices: { monthlyXaf: number; yearlyXaf: number; yearlyDiscountPct: number }
  /** Paid access right now, from the dates (server lib/entitlement.ts); `status` can lag behind it. */
  hasAccess: boolean
}

/**
 * A business whose file is not validated yet (§10.2): no trial runs and nothing can be paid, so
 * there is no subscription to show, only when the trial will start and how long it will last.
 */
export interface AwaitingValidation {
  awaitingValidation: true
  /** ATTENTE (under review), REJETE (to correct and resubmit), SUSPENDU or BANNI. */
  kycStatus: string
  plan: 'trial'
  hasAccess: false
  trialLengthDays: number
  prices: { monthlyXaf: number; yearlyXaf: number; yearlyDiscountPct: number }
  paymentsMode?: 'live' | 'test'
}

export type ProSubscriptionView = ProSubscription | AwaitingValidation

export function isAwaitingValidation(view: ProSubscriptionView): view is AwaitingValidation {
  return 'awaitingValidation' in view && view.awaitingValidation === true
}

export function getSubscription() {
  return apiFetch<ProSubscriptionView>('/api/pro/subscription')
}

/**
 * The collection a successful activate request started (§10.5).
 *
 * The subscription is deliberately NOT active yet: a Mobile Money debit has to be approved on the
 * subscriber's own handset, so the server answers 202 and the subscription changes only once the
 * signed webhook settles the payment.
 */
export interface PendingPayment {
  id: string
  amountXaf: number
  /** The number the request was pushed to, so the screen can say which handset to look at. */
  msisdn: string
  status: 'PENDING'
  /**
   * Orange Money through SasPay sends no push: the payer approves on this page instead. Null when
   * the request went to the handset. Always https (checked by the server).
   */
  checkoutUrl?: string | null
}

export interface ActivateSubscriptionResult {
  subscription: ProSubscription
  pendingPayment: PendingPayment
}

export function activateSubscription(plan: 'monthly' | 'yearly', msisdn?: string) {
  return apiFetch<ActivateSubscriptionResult>('/api/pro/subscription/activate', {
    method: 'POST',
    body: JSON.stringify(msisdn ? { plan, msisdn } : { plan }),
  })
}

export function cancelSubscription() {
  return apiFetch<ProSubscription>('/api/pro/subscription/cancel', { method: 'POST' })
}

export function reactivateSubscription() {
  return apiFetch<ProSubscription>('/api/pro/subscription/reactivate', { method: 'POST' })
}

export interface ProPayment {
  id: string
  providerRef: string | null
  msisdn: string | null
  amountXaf: number
  periodLabel: string
  status: 'PENDING' | 'PAYE' | 'ECHEC'
  attemptedAt: string
  paidAt: string | null
  failureCode: string | null
  failureMessage: string | null
  hasReceipt: boolean
  /** SasPay on Orange Money: the page to approve a PENDING payment on. Null otherwise. */
  checkoutUrl?: string | null
}

export function getPayments() {
  return apiFetch<{ payments: ProPayment[] }>('/api/pro/payments')
}

export function downloadReceipt(paymentId: string) {
  return apiFetchBlob(`/api/pro/payments/${paymentId}/receipt`)
}

export interface ProService {
  id: string
  name: string
  description: string | null
  durationMinutes: number
  priceXaf: number
  bookingCount: number
}

export interface ServiceInput {
  name: string
  description?: string
  durationMinutes: number
  priceXaf: number
}

export function getServices() {
  return apiFetch<{ services: ProService[] }>('/api/pro/services')
}

export function createService(body: ServiceInput) {
  return apiFetch<{ id: string }>('/api/pro/services', { method: 'POST', body: JSON.stringify(body) })
}

export function updateService(id: string, body: ServiceInput) {
  return apiFetch<{ id: string }>(`/api/pro/services/${id}`, { method: 'PUT', body: JSON.stringify(body) })
}

export function deleteService(id: string) {
  return apiFetch<null>(`/api/pro/services/${id}`, { method: 'DELETE' })
}

export interface ProHours {
  weekday: number
  isClosed: boolean
  opensAt: string | null
  closesAt: string | null
}

export function getHours() {
  return apiFetch<{ hours: ProHours[] }>('/api/pro/hours')
}

export function updateHours(hours: ProHours[]) {
  return apiFetch<{ ok: boolean }>('/api/pro/hours', { method: 'PUT', body: JSON.stringify({ hours }) })
}

export interface ProClosure {
  id: string
  startsOn: string
  endsOn: string
  reason: string | null
}

export interface ClosureInput {
  startsOn: string
  endsOn?: string
  reason?: string
}

export function getClosures() {
  return apiFetch<{ closures: ProClosure[] }>('/api/pro/closures')
}

export function createClosure(body: ClosureInput) {
  return apiFetch<{ id: string; overlappingConfirmedCount: number }>('/api/pro/closures', { method: 'POST', body: JSON.stringify(body) })
}

export function deleteClosure(id: string) {
  return apiFetch<null>(`/api/pro/closures/${id}`, { method: 'DELETE' })
}

// --- Profile (spec §9.1, §16 GET/PUT /api/pro/profile) ------------------------------------------

export interface ProProfile {
  name: string
  categorySlug: string
  /** With the "Autre" category, the kind of business the owner named; null otherwise. */
  categoryOther?: string | null
  address: string
  area: string
  city: string
  phone: string
  email: string
  logoUrl: string | null
  bannerUrl: string | null
  /** Public booking slug; read-only here — changing it would break links already shared (§9.2). */
  slug: string
}

export interface ProProfileInput {
  name: string
  categorySlug: string
  /** Required with the "Autre" category, ignored by the API otherwise. */
  categoryOther: string
  address: string
  area: string
  phone: string
  email: string
}

export function getProfile() {
  return apiFetch<ProProfile>('/api/pro/profile')
}

export function updateProfile(body: ProProfileInput) {
  return apiFetch<ProProfile>('/api/pro/profile', { method: 'PUT', body: JSON.stringify(body) })
}

// Logo and banner go to their own endpoints as multipart rather than inside the JSON body of
// PUT /api/pro/profile: a 4 MB banner base64-encoded into JSON would be ~5.3 MB of request body,
// and the text fields must stay saveable without re-uploading both images every time.
export function uploadLogo(file: File) {
  const form = new FormData()
  form.append('file', file)
  return apiUpload<{ logoUrl: string }>('/api/pro/profile/logo', form)
}

export function uploadBanner(file: File) {
  const form = new FormData()
  form.append('file', file)
  return apiUpload<{ bannerUrl: string }>('/api/pro/profile/banner', form)
}

// --- Booking link (spec §9.2, §16 GET /api/pro/booking-link) ------------------------------------

export interface ProBookingLink {
  /** Absolute public URL, e.g. https://klnda.cm/salon-eclat. */
  url: string
  /**
   * The QR as a `data:image/png;base64,…` URL rather than a link to fetch.
   *
   * A QR for a short slug is a few hundred bytes, so inlining it costs nothing, and it avoids an
   * authenticated image request: the API sits on another origin in development, where an <img>
   * tag cannot carry the session cookie. The same string serves the preview and the download.
   */
  qrPngDataUrl: string
  /** The same URL as a QR grid (level H), one '0'/'1' string per row: the branded card draws it. */
  qrModules?: string[]
  /** The business name printed on the card. */
  businessName?: string
  /** Server-composed share message, already localised (§15 keeps copy out of the client). */
  whatsappText: string
}

export function getBookingLink() {
  return apiFetch<ProBookingLink>('/api/pro/booking-link')
}

// --- KYC verification (spec §9.3, §16 GET /api/pro/verification) --------------------------------

/**
 * The business-facing subset of `businesses.kyc_status`. `BANNI` is absent on purpose: a banned
 * account has no espace pro at all (§9.7), so it can never reach this endpoint.
 */
export type ProVerificationStatus = 'ATTENTE' | 'VALIDE' | 'REJETE' | 'SUSPENDU'

export interface ProVerificationDocument {
  kind: 'RCCM' | 'NIU'
  filename: string
  /** Short-lived signed URL; never a permanent public link (§9.4, ASVS L3 V14). */
  url: string
}

export interface ProVerification {
  status: ProVerificationStatus
  /** Set only on REJETE and SUSPENDU — the motive an admin had to supply (§9.4). */
  reason: string | null
  /** Pre-formatted date for the status line, e.g. "12 juin 2026". */
  statusDate: string | null
  documents: ProVerificationDocument[]
}

export function getVerification() {
  return apiFetch<ProVerification>('/api/pro/verification')
}

export function resubmitVerification() {
  return apiFetch<ProVerification>('/api/pro/verification/resubmit', { method: 'POST' })
}

// --- Google Calendar sync (spec §8.5, §16 /api/pro/calendar) ------------------------------------

/**
 * Three states, all shown in the UI (§8.5).
 *
 * `error` is a warning, never a wall: the rule that a sync outage must never block a booking is
 * called non-negotiable in the spec, so nothing here gates availability on this value.
 */
export type ProCalendarState = 'off' | 'on' | 'error'

export interface ProCalendar {
  state: ProCalendarState
  /** Google account the calendar belongs to. Null while disconnected. */
  accountEmail: string | null
  /** Name of the single linked calendar — one business, one calendar (§18.11). */
  calendarName: string | null
  /** Google consent given, calendar not picked yet: the panel asks which one (§18.11). */
  needsCalendarChoice: boolean
}

/** A calendar the linked account owns, to choose from. */
export interface ProOwnedCalendar {
  id: string
  name: string
  primary: boolean
}

export function getCalendar() {
  return apiFetch<ProCalendar>('/api/pro/calendar')
}

/**
 * Starts the OAuth flow. The server answers with the Google consent URL to send the browser to,
 * rather than redirecting, so the client keeps control of the navigation and the session cookie
 * is never carried into a cross-origin redirect chain.
 */
export function startCalendarConnect() {
  return apiFetch<{ authorizationUrl: string }>('/api/pro/calendar/connect')
}

export function listCalendars() {
  return apiFetch<{ calendars: ProOwnedCalendar[] }>('/api/pro/calendar/calendars')
}

export function chooseCalendar(calendarId: string) {
  return apiFetch<ProCalendar>('/api/pro/calendar', { method: 'PUT', body: JSON.stringify({ calendarId }) })
}

export function disconnectCalendar() {
  return apiFetch<ProCalendar>('/api/pro/calendar', { method: 'DELETE' })
}

/**
 * The appointment half of the §15 notification matrix.
 *
 * One module rather than an `enqueue` call inlined in each of the six routes that change an
 * appointment's state. Every one of those notices needs the same things — the client's number and
 * locale, the business's name and address, a slot rendered in the business's own timezone — and
 * six copies of that query would drift: the one that forgot the address would be the confirmation,
 * which §15 specifically requires it on.
 *
 * Each function is called after the state change has been written, and each is idempotent through
 * its logical key: an event can only produce one notice per channel (§5.8's UNIQUE constraint), so
 * a retried request or a double-clicked button cannot send twice.
 *
 * A failure to queue must never fail the request that caused it. Confirming an appointment is the
 * business's decision and it is already recorded; losing the notice is bad, losing the confirmation
 * is worse. So these log and return rather than throw — the caller stays unaware on purpose.
 */
import type { Queryable } from '../../db.js'
import { enqueue } from './queue.js'

/** Everything the appointment notices need, in one read. */
interface NoticeContext {
  appointment_id: string
  public_ref: string
  starts_at: Date
  proposed_starts_at: Date | null
  decline_reason: string | null
  service_name_snapshot: string
  client_name_snapshot: string
  client_phone_snapshot: string
  client_user_id: string
  client_email: string
  client_locale: string
  business_id: string
  business_name: string
  business_address: string
  business_area: string
  business_city: string
  business_phone: string
  business_timezone: string
  owner_user_id: string
  owner_email: string
  /** The owner's own number when known, else the line the business declared (NOT NULL). */
  owner_phone: string
  owner_locale: string
}

const CONTEXT_SQL = `
  SELECT a.id AS appointment_id, a.public_ref, a.starts_at, a.proposed_starts_at, a.decline_reason,
         a.service_name_snapshot, a.client_name_snapshot, a.client_phone_snapshot,
         a.client_user_id, c.email AS client_email, c.locale AS client_locale,
         b.id AS business_id, b.legal_name AS business_name, b.address AS business_address,
         b.area AS business_area, b.city AS business_city, b.phone_e164 AS business_phone,
         b.timezone AS business_timezone,
         b.owner_user_id, o.email AS owner_email, o.locale AS owner_locale,
         COALESCE(o.phone_e164, b.phone_e164) AS owner_phone
    FROM appointments a
    JOIN users c ON c.id = a.client_user_id
    JOIN businesses b ON b.id = a.business_id
    JOIN users o ON o.id = b.owner_user_id
   WHERE a.id = $1`

async function loadContext(db: Queryable, appointmentId: string): Promise<NoticeContext | null> {
  const result = await db.query<NoticeContext>(CONTEXT_SQL, [appointmentId])
  return result.rows[0] ?? null
}

function localeOf(raw: string): 'fr' | 'en' {
  return raw === 'en' ? 'en' : 'fr'
}

/**
 * A slot as a person reads it, in the business's own timezone.
 *
 * The timezone matters: `starts_at` is stored as an instant, and rendering it in the server's zone
 * would tell a client in Douala that their 9am appointment is at 8am. §12 keeps availability in the
 * business's local day for the same reason.
 */
function formatSlot(at: Date, timezone: string, locale: 'fr' | 'en'): string {
  return new Intl.DateTimeFormat(locale === 'en' ? 'en-GB' : 'fr-FR', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: timezone,
  }).format(at)
}

/** The full postal line, as §15 requires on the confirmation. */
function fullAddress(context: NoticeContext): string {
  return [context.business_address, context.business_area, context.business_city].filter(Boolean).join(', ')
}

interface Logger {
  warn: (details: Record<string, unknown>, message: string) => void
}

/**
 * Queues one notice, swallowing any failure.
 *
 * See the module header: the state change is already committed, so a queue error must not turn a
 * successful confirmation into a 500. The appointment id is logged, never the client's number.
 */
async function safeEnqueue(
  db: Queryable,
  logger: Logger | undefined,
  templateKey: Parameters<typeof enqueue>[1]['templateKey'],
  request: Omit<Parameters<typeof enqueue>[1], 'templateKey'>,
): Promise<void> {
  try {
    await enqueue(db, { templateKey, ...request })
  } catch (err) {
    logger?.warn(
      { templateKey, logicalKey: request.logicalKey, error: err instanceof Error ? err.message : String(err) },
      'Could not queue an appointment notice',
    )
  }
}

/**
 * §15: a new request notifies both sides.
 *
 * The business gets the actionable one — who, what, when — because it has a decision to make. The
 * client gets an acknowledgement, which exists so the silence while they wait is explained rather
 * than worrying.
 */
export async function notifyAppointmentRequested(db: Queryable, appointmentId: string, logger?: Logger): Promise<void> {
  const context = await loadContext(db, appointmentId)
  if (!context) return

  const businessLocale = localeOf(context.owner_locale)
  const clientLocale = localeOf(context.client_locale)

  await safeEnqueue(db, logger, 'appt_requested_business', {
    logicalKey: `appt:${appointmentId}:requested_business`,
    recipientUserId: context.owner_user_id,
    addresses: { whatsapp: context.owner_phone, sms: context.owner_phone, email: context.owner_email },
    locale: businessLocale,
    appointmentId,
    businessId: context.business_id,
    payload: {
      clientName: context.client_name_snapshot,
      clientPhone: context.client_phone_snapshot,
      serviceName: context.service_name_snapshot,
      slot: formatSlot(context.starts_at, context.business_timezone, businessLocale),
      publicRef: context.public_ref,
    },
    inAppExtra: { slotAt: context.starts_at.toISOString(), timeZone: context.business_timezone },
  })

  await safeEnqueue(db, logger, 'appt_requested_client', {
    logicalKey: `appt:${appointmentId}:requested_client`,
    recipientUserId: context.client_user_id,
    addresses: { whatsapp: context.client_phone_snapshot, sms: context.client_phone_snapshot },
    locale: clientLocale,
    appointmentId,
    businessId: context.business_id,
    payload: {
      clientName: context.client_name_snapshot,
      businessName: context.business_name,
      serviceName: context.service_name_snapshot,
      slot: formatSlot(context.starts_at, context.business_timezone, clientLocale),
      publicRef: context.public_ref,
    },
    inAppExtra: { slotAt: context.starts_at.toISOString(), timeZone: context.business_timezone },
  })
}

/** §15: `→ CONFIRME`, and explicitly **with the business's address** — the client is travelling. */
export async function notifyAppointmentConfirmed(db: Queryable, appointmentId: string, logger?: Logger): Promise<void> {
  const context = await loadContext(db, appointmentId)
  if (!context) return
  const locale = localeOf(context.client_locale)

  await safeEnqueue(db, logger, 'appt_confirmed_client', {
    logicalKey: `appt:${appointmentId}:confirmed_client`,
    recipientUserId: context.client_user_id,
    addresses: { whatsapp: context.client_phone_snapshot, sms: context.client_phone_snapshot },
    locale,
    appointmentId,
    businessId: context.business_id,
    payload: {
      clientName: context.client_name_snapshot,
      businessName: context.business_name,
      businessAddress: fullAddress(context),
      businessPhone: context.business_phone,
      serviceName: context.service_name_snapshot,
      slot: formatSlot(context.starts_at, context.business_timezone, locale),
      publicRef: context.public_ref,
    },
    inAppExtra: { slotAt: context.starts_at.toISOString(), timeZone: context.business_timezone },
  })
}

/**
 * §15: `→ MODIFIE` — the new slot plus a request to accept it.
 *
 * The proposed instant is read from `proposed_starts_at` rather than `starts_at`: §7 moves both,
 * but the column that means "this is what the business is asking you to agree to" is the one the
 * message must quote.
 */
export async function notifyAppointmentProposed(db: Queryable, appointmentId: string, logger?: Logger): Promise<void> {
  const context = await loadContext(db, appointmentId)
  if (!context) return
  const locale = localeOf(context.client_locale)
  const proposed = context.proposed_starts_at ?? context.starts_at

  await safeEnqueue(db, logger, 'appt_proposed_client', {
    logicalKey: `appt:${appointmentId}:proposed_client`,
    recipientUserId: context.client_user_id,
    addresses: { whatsapp: context.client_phone_snapshot, sms: context.client_phone_snapshot },
    locale,
    appointmentId,
    businessId: context.business_id,
    payload: {
      clientName: context.client_name_snapshot,
      businessName: context.business_name,
      serviceName: context.service_name_snapshot,
      proposedSlot: formatSlot(proposed, context.business_timezone, locale),
      publicRef: context.public_ref,
    },
    inAppExtra: { proposedSlotAt: proposed.toISOString(), timeZone: context.business_timezone },
  })
}

/** §15: `→ REFUSE`, carrying **the reason the business typed** — §7.4 makes it mandatory. */
export async function notifyAppointmentDeclined(db: Queryable, appointmentId: string, logger?: Logger): Promise<void> {
  const context = await loadContext(db, appointmentId)
  if (!context) return
  const locale = localeOf(context.client_locale)

  await safeEnqueue(db, logger, 'appt_declined_client', {
    logicalKey: `appt:${appointmentId}:declined_client`,
    recipientUserId: context.client_user_id,
    addresses: { whatsapp: context.client_phone_snapshot, sms: context.client_phone_snapshot },
    locale,
    appointmentId,
    businessId: context.business_id,
    payload: {
      clientName: context.client_name_snapshot,
      businessName: context.business_name,
      serviceName: context.service_name_snapshot,
      slot: formatSlot(context.starts_at, context.business_timezone, locale),
      declineReason: context.decline_reason ?? '',
      publicRef: context.public_ref,
    },
    inAppExtra: { slotAt: context.starts_at.toISOString(), timeZone: context.business_timezone },
  })
}

/** §15: the client cancelled — the business learns its slot is free again. */
export async function notifyAppointmentCancelledByClient(db: Queryable, appointmentId: string, logger?: Logger): Promise<void> {
  const context = await loadContext(db, appointmentId)
  if (!context) return
  const locale = localeOf(context.owner_locale)

  await safeEnqueue(db, logger, 'appt_cancelled_business', {
    logicalKey: `appt:${appointmentId}:cancelled_business`,
    recipientUserId: context.owner_user_id,
    addresses: { whatsapp: context.owner_phone, sms: context.owner_phone, email: context.owner_email },
    locale,
    appointmentId,
    businessId: context.business_id,
    payload: {
      clientName: context.client_name_snapshot,
      serviceName: context.service_name_snapshot,
      slot: formatSlot(context.starts_at, context.business_timezone, locale),
      publicRef: context.public_ref,
    },
    inAppExtra: { slotAt: context.starts_at.toISOString(), timeZone: context.business_timezone },
  })
}

/**
 * §15: the client asked to move the appointment.
 *
 * §15 describes this notice as carrying "ancien/nouveau créneau souhaité", but the endpoint it
 * fires from accepts no new slot — POST /api/appointments/:id/reschedule records that a change was
 * asked for and nothing else, leaving the business to propose a slot through the normal flow. So
 * the notice quotes the booking as it stands, which is what identifies it, and says a change was
 * requested. Adding a desired slot means adding it to the endpoint first; inventing one here would
 * tell the business a time the client never named.
 */
export async function notifyAppointmentRescheduleRequested(db: Queryable, appointmentId: string, logger?: Logger): Promise<void> {
  const context = await loadContext(db, appointmentId)
  if (!context) return
  const locale = localeOf(context.owner_locale)

  await safeEnqueue(db, logger, 'appt_reschedule_requested', {
    logicalKey: `appt:${appointmentId}:reschedule_requested`,
    recipientUserId: context.owner_user_id,
    addresses: { whatsapp: context.owner_phone, sms: context.owner_phone, email: context.owner_email },
    locale,
    appointmentId,
    businessId: context.business_id,
    payload: {
      clientName: context.client_name_snapshot,
      serviceName: context.service_name_snapshot,
      currentSlot: formatSlot(context.starts_at, context.business_timezone, locale),
      publicRef: context.public_ref,
    },
    inAppExtra: { currentSlotAt: context.starts_at.toISOString(), timeZone: context.business_timezone },
  })
}

/**
 * §15: the appointment was cancelled by the business or an admin — the client is told, with the
 * reason when there is one.
 *
 * The trigger is §9.6 #1: banning a business cancels every upcoming appointment it holds, and
 * those clients are expecting to turn up. Called once per cancelled appointment, and idempotent
 * per appointment, so re-running a ban that partially failed cannot send twice.
 */
export async function notifyAppointmentCancelledByBusiness(
  db: Queryable,
  appointmentId: string,
  reason: string,
  logger?: Logger,
): Promise<void> {
  const context = await loadContext(db, appointmentId)
  if (!context) return
  const locale = localeOf(context.client_locale)

  await safeEnqueue(db, logger, 'appt_cancelled_client', {
    logicalKey: `appt:${appointmentId}:cancelled_client`,
    recipientUserId: context.client_user_id,
    addresses: { whatsapp: context.client_phone_snapshot, sms: context.client_phone_snapshot },
    locale,
    appointmentId,
    businessId: context.business_id,
    payload: {
      clientName: context.client_name_snapshot,
      businessName: context.business_name,
      serviceName: context.service_name_snapshot,
      slot: formatSlot(context.starts_at, context.business_timezone, locale),
      reason,
      publicRef: context.public_ref,
    },
    inAppExtra: { slotAt: context.starts_at.toISOString(), timeZone: context.business_timezone },
  })
}

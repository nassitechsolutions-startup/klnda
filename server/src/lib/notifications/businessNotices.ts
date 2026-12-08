/**
 * The business-facing half of the §15 notification matrix: KYC, moderation and subscription.
 *
 * Every notice here is addressed to a business rather than a client, which is why they share one
 * module: they all need the same lookup — the owner's e-mail and locale, the business's name — and
 * they all go out as e-mail or SMS-plus-e-mail rather than WhatsApp.
 *
 * Like the appointment notices, a queue failure never fails the request that triggered it. An
 * admin who validated a dossier has made a decision that is already recorded; losing the e-mail is
 * bad, losing the validation is worse.
 */
import { notifyAdmins } from './inApp.js'
import type { Queryable } from '../../db.js'
import { enqueue } from './queue.js'

interface BusinessContext {
  business_id: string
  business_name: string
  public_ref: string
  slug: string
  owner_user_id: string
  owner_email: string
  /** The owner's own number when known, else the line the business declared (NOT NULL). */
  owner_phone: string
  owner_locale: string
}

const CONTEXT_SQL = `
  SELECT b.id AS business_id, b.legal_name AS business_name, b.public_ref, b.slug,
         b.owner_user_id, u.email AS owner_email, u.locale AS owner_locale,
         COALESCE(u.phone_e164, b.phone_e164) AS owner_phone
    FROM businesses b
    JOIN users u ON u.id = b.owner_user_id
   WHERE b.id = $1`

async function loadContext(db: Queryable, businessId: string): Promise<BusinessContext | null> {
  const result = await db.query<BusinessContext>(CONTEXT_SQL, [businessId])
  return result.rows[0] ?? null
}

function localeOf(raw: string): 'fr' | 'en' {
  return raw === 'en' ? 'en' : 'fr'
}

interface Logger {
  warn: (details: Record<string, unknown>, message: string) => void
}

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
      'Could not queue a business notice',
    )
  }
}

/**
 * §15/§9.0: the acknowledgement for a submitted dossier.
 *
 * §9.0's own confirmation screen promises "réponse sous 48 heures ouvrées", and this is the message
 * that makes that promise somewhere the owner can find it again after closing the tab.
 *
 * Keyed on the submission number, not the business: §9.3 lets a rejected dossier be resubmitted,
 * and each submission deserves its own acknowledgement rather than being silently deduplicated
 * against the first one.
 */
export async function notifyKycSubmitted(db: Queryable, businessId: string, submissionNo: number, logger?: Logger): Promise<void> {
  const context = await loadContext(db, businessId)
  if (!context) return

  await safeEnqueue(db, logger, 'kyc_submitted', {
    logicalKey: `biz:${businessId}:kyc_submitted:${submissionNo}`,
    recipientUserId: context.owner_user_id,
    addresses: { email: context.owner_email },
    locale: localeOf(context.owner_locale),
    businessId,
    payload: { businessName: context.business_name, publicRef: context.public_ref },
  })
}

/**
 * The back-office's bell: a file waits for review. Called only where a file is actually sent (the
 * onboarding submit, a resubmission), never from a page that is merely opened.
 */
export async function notifyAdminsOfSubmission(db: Queryable, businessId: string, submissionNo: number, logger?: Logger): Promise<void> {
  const context = await loadContext(db, businessId)
  if (!context) return
  await notifyAdmins(db, {
    kind: 'admin_kyc_submitted',
    logicalKey: `biz:${businessId}:kyc_submitted:${submissionNo}`,
    payload: { businessName: context.business_name, publicRef: context.public_ref },
  }).catch((err: unknown) => logger?.warn({ error: err instanceof Error ? err.message : String(err) }, 'admin in-app notification not recorded'))
}

/** §15: validation — the trial has started and the page can be published (§10.2). */
export async function notifyKycApproved(db: Queryable, businessId: string, logger?: Logger): Promise<void> {
  const context = await loadContext(db, businessId)
  if (!context) return

  await safeEnqueue(db, logger, 'kyc_approved', {
    logicalKey: `biz:${businessId}:kyc_approved`,
    recipientUserId: context.owner_user_id,
    addresses: { email: context.owner_email },
    locale: localeOf(context.owner_locale),
    businessId,
    payload: { businessName: context.business_name, publicRef: context.public_ref, bookingSlug: context.slug },
  })
}

/**
 * §15: rejection, carrying **the reason** — §9.4 makes it mandatory precisely so the owner knows
 * what to fix before resubmitting.
 *
 * Keyed on the submission number so a second rejection after a resubmission is its own message.
 */
export async function notifyKycRejected(
  db: Queryable,
  businessId: string,
  reason: string,
  submissionNo: number,
  logger?: Logger,
): Promise<void> {
  const context = await loadContext(db, businessId)
  if (!context) return

  await safeEnqueue(db, logger, 'kyc_rejected', {
    logicalKey: `biz:${businessId}:kyc_rejected:${submissionNo}`,
    recipientUserId: context.owner_user_id,
    addresses: { email: context.owner_email },
    locale: localeOf(context.owner_locale),
    businessId,
    payload: { businessName: context.business_name, reason, publicRef: context.public_ref },
  })
}

/**
 * §15: suspension, with the reason and the duration (§9.4 requires both).
 *
 * `until` is null for "jusqu'à révision", which the template has to render differently from a dated
 * suspension — hence an explicit empty string rather than the word "null" reaching a message.
 */
export async function notifyBusinessSuspended(
  db: Queryable,
  businessId: string,
  reason: string,
  until: Date | null,
  logger?: Logger,
): Promise<void> {
  const context = await loadContext(db, businessId)
  if (!context) return
  const locale = localeOf(context.owner_locale)

  await safeEnqueue(db, logger, 'biz_suspended', {
    // Not keyed on the date: a business suspended, restored and suspended again must be told
    // twice, and `suspended_until` can be null.
    logicalKey: `biz:${businessId}:suspended:${Date.now()}`,
    recipientUserId: context.owner_user_id,
    addresses: { email: context.owner_email },
    locale,
    businessId,
    payload: {
      businessName: context.business_name,
      reason,
      until: until ? new Intl.DateTimeFormat(locale === 'en' ? 'en-GB' : 'fr-FR', { dateStyle: 'long' }).format(until) : '',
    },
  })
}

/** §15: a ban is final, and §9.5 shows the account as deleted afterwards. */
export async function notifyBusinessBanned(db: Queryable, businessId: string, reason: string, logger?: Logger): Promise<void> {
  const context = await loadContext(db, businessId)
  if (!context) return

  await safeEnqueue(db, logger, 'biz_banned', {
    logicalKey: `biz:${businessId}:banned`,
    recipientUserId: context.owner_user_id,
    addresses: { email: context.owner_email },
    locale: localeOf(context.owner_locale),
    businessId,
    payload: { businessName: context.business_name, reason },
  })
}

/**
 * §15: a failed collection — SMS *and* e-mail, because it costs the business money to miss it.
 *
 * Keyed on the payment, so the two settlers of §10.5 (the webhook and the reconciliation job)
 * cannot both send one for the same failure.
 */
export async function notifyPaymentFailed(
  db: Queryable,
  businessId: string,
  paymentId: string,
  details: { amountXaf: number; failureCode: string | null },
  logger?: Logger,
): Promise<void> {
  const context = await loadContext(db, businessId)
  if (!context) return

  await safeEnqueue(db, logger, 'sub_payment_failed', {
    logicalKey: `payment:${paymentId}:failed`,
    recipientUserId: context.owner_user_id,
    addresses: { whatsapp: context.owner_phone, sms: context.owner_phone, email: context.owner_email },
    locale: localeOf(context.owner_locale),
    businessId,
    payload: {
      businessName: context.business_name,
      amountXaf: details.amountXaf,
      failureCode: details.failureCode ?? '',
    },
  })
}

/**
 * §15: the receipt for a successful payment, e-mail only — it carries a PDF.
 *
 * The link rather than the file: §10.5's receipt is served by an authenticated endpoint, so the
 * owner signs in to fetch it instead of a document with their business's details travelling
 * through a mail provider.
 */
export async function notifyPaymentReceipt(
  db: Queryable,
  businessId: string,
  paymentId: string,
  details: { amountXaf: number; periodLabel: string },
  logger?: Logger,
): Promise<void> {
  const context = await loadContext(db, businessId)
  if (!context) return

  await safeEnqueue(db, logger, 'sub_receipt', {
    logicalKey: `payment:${paymentId}:receipt`,
    recipientUserId: context.owner_user_id,
    addresses: { email: context.owner_email },
    locale: localeOf(context.owner_locale),
    businessId,
    payload: {
      businessName: context.business_name,
      amountXaf: details.amountXaf,
      periodLabel: details.periodLabel,
      receiptPath: `/api/pro/payments/${paymentId}/receipt`,
    },
  })
}

/**
 * §8.5 / §15 gcal_sync_error: the Google Calendar sync stopped (the owner revoked access, or Google
 * refused the stored token). Bookings are unaffected; the owner is asked to reconnect. Keyed on the
 * moment the sync broke, so one breakage sends one e-mail however many attempts fail after it.
 */
export async function notifyCalendarSyncError(db: Queryable, businessId: string, brokeAt: Date, logger?: Logger): Promise<void> {
  const context = await loadContext(db, businessId)
  if (!context) return
  await safeEnqueue(db, logger, 'gcal_sync_error', {
    logicalKey: `biz:${businessId}:gcal-error:${brokeAt.getTime()}`,
    recipientUserId: context.owner_user_id,
    addresses: { email: context.owner_email },
    locale: localeOf(context.owner_locale),
    businessId,
    payload: { businessName: context.business_name },
  })
}

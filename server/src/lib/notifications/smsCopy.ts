/**
 * SMS wording for the §15 matrix.
 *
 * MboaSMS has no template concept — the body is sent inline — so unlike WhatsApp and e-mail, this
 * copy cannot live in a provider dashboard. Before this module the worker fell back to printing
 * the template key, so an SMS arrived reading `appt_reminder_h2`.
 *
 * Composed at delivery from the stored payload rather than at enqueue time, for two reasons: the
 * wording stays in one file instead of being scattered across ten call sites, and changing it does
 * not require draining a queue of rows that already carry the old text.
 *
 * This is the one place in the server where user-facing copy is allowed to be French — the
 * project's English-only rule exempts UI text, and these are messages a client reads.
 *
 * Kept short on purpose. An SMS segment is 160 characters (70 once an accent forces UCS-2), and
 * each extra segment is billed, so these are written to fit rather than trimmed later.
 */
import type { TemplateKey } from './matrix.js'

export type SmsLocale = 'fr' | 'en'

/** The payload as it comes back out of jsonb: every value stringified by the worker. */
type Vars = Record<string, string>

function v(vars: Vars, key: string, fallback = ''): string {
  const value = vars[key]
  return value && value.trim().length > 0 ? value.trim() : fallback
}

/**
 * Formats an amount the way the rest of the product does: whole XAF, thin space as separator.
 *
 * Returns an empty string for a missing amount rather than "NaN FCFA" — a message that says
 * nothing about the sum is better than one that says something wrong about it.
 */
function amount(vars: Vars): string {
  const raw = Number(v(vars, 'amountXaf'))
  return Number.isFinite(raw) && raw > 0 ? `${raw.toLocaleString('fr-FR').replace(/ | /g, ' ')} FCFA` : ''
}

type Composer = (vars: Vars) => string

const FR: Partial<Record<TemplateKey, Composer>> = {
  appt_requested_business: (x) =>
    `klnda — nouvelle demande de ${v(x, 'clientName', 'un client')} : ${v(x, 'serviceName')} ${v(x, 'slot')}. Répondez depuis votre espace pro.`,
  appt_requested_client: (x) =>
    `klnda — demande envoyée à ${v(x, 'businessName')} pour ${v(x, 'slot')}. Réponse en général sous 2 h ouvrées.`,
  appt_confirmed_client: (x) =>
    `klnda — rendez-vous confirmé chez ${v(x, 'businessName')} ${v(x, 'slot')} (${v(x, 'serviceName')}). Adresse : ${v(x, 'businessAddress')}.`,
  appt_proposed_client: (x) =>
    `klnda — ${v(x, 'businessName')} vous propose ${v(x, 'proposedSlot')}. Acceptez ou refusez depuis « Mes rendez-vous ».`,
  appt_declined_client: (x) =>
    `klnda — ${v(x, 'businessName')} n'a pas pu retenir ${v(x, 'slot')}. Motif : ${v(x, 'declineReason', 'non précisé')}.`,
  appt_cancelled_business: (x) => `klnda — ${v(x, 'clientName')} a annulé ${v(x, 'slot')} (${v(x, 'serviceName')}). Le créneau est libre.`,
  appt_cancelled_client: (x) =>
    `klnda — votre rendez-vous chez ${v(x, 'businessName')} ${v(x, 'slot')} est annulé. ${v(x, 'reason')}`.trim(),
  appt_reschedule_requested: (x) =>
    `klnda — ${v(x, 'clientName')} demande à déplacer son rendez-vous du ${v(x, 'currentSlot')}. Proposez un créneau depuis votre espace pro.`,
  appt_reminder_24h: (x) => `klnda — rappel : ${v(x, 'serviceName')} chez ${v(x, 'businessName')} ${v(x, 'slot')}. ${v(x, 'businessAddress')}`.trim(),
  appt_reminder_h2: (x) => `klnda — dans 2 h : ${v(x, 'serviceName')} chez ${v(x, 'businessName')} ${v(x, 'slot')}.`,
  sub_trial_ending: (x) => {
    const days = v(x, 'daysBefore')
    return `klnda — votre essai gratuit se termine dans ${days} jour${days === '1' ? '' : 's'}. Activez un abonnement depuis votre espace pro.`
  },
  sub_payment_failed: (x) => {
    const sum = amount(x)
    return `klnda — le prélèvement Mobile Money${sum ? ` de ${sum}` : ''} a échoué. Réessayez depuis votre espace pro.`
  },
  sub_past_due_reminder: (x) => {
    const sum = amount(x)
    return `klnda — abonnement impayé${sum ? ` (${sum})` : ''}. Sans paiement sous 7 jours, l'accès est coupé. Réglez depuis votre espace pro.`
  },
  sub_access_cut: () => `klnda — accès coupé pour impayé. Votre espace pro est en lecture seule jusqu'au paiement.`,
}

const EN: Partial<Record<TemplateKey, Composer>> = {
  appt_requested_business: (x) =>
    `klnda — new request from ${v(x, 'clientName', 'a client')}: ${v(x, 'serviceName')} ${v(x, 'slot')}. Reply from your pro workspace.`,
  appt_requested_client: (x) => `klnda — request sent to ${v(x, 'businessName')} for ${v(x, 'slot')}. Usually answered within 2 working hours.`,
  appt_confirmed_client: (x) =>
    `klnda — appointment confirmed at ${v(x, 'businessName')} ${v(x, 'slot')} (${v(x, 'serviceName')}). Address: ${v(x, 'businessAddress')}.`,
  appt_proposed_client: (x) => `klnda — ${v(x, 'businessName')} suggests ${v(x, 'proposedSlot')}. Accept or decline from "My appointments".`,
  appt_declined_client: (x) => `klnda — ${v(x, 'businessName')} could not take ${v(x, 'slot')}. Reason: ${v(x, 'declineReason', 'not given')}.`,
  appt_cancelled_business: (x) => `klnda — ${v(x, 'clientName')} cancelled ${v(x, 'slot')} (${v(x, 'serviceName')}). The slot is free again.`,
  appt_cancelled_client: (x) => `klnda — your appointment at ${v(x, 'businessName')} ${v(x, 'slot')} is cancelled. ${v(x, 'reason')}`.trim(),
  appt_reschedule_requested: (x) =>
    `klnda — ${v(x, 'clientName')} asks to move their ${v(x, 'currentSlot')} appointment. Suggest a slot from your pro workspace.`,
  appt_reminder_24h: (x) => `klnda — reminder: ${v(x, 'serviceName')} at ${v(x, 'businessName')} ${v(x, 'slot')}. ${v(x, 'businessAddress')}`.trim(),
  appt_reminder_h2: (x) => `klnda — in 2 hours: ${v(x, 'serviceName')} at ${v(x, 'businessName')} ${v(x, 'slot')}.`,
  sub_trial_ending: (x) => {
    const days = v(x, 'daysBefore')
    return `klnda — your free trial ends in ${days} day${days === '1' ? '' : 's'}. Activate a subscription from your pro workspace.`
  },
  sub_payment_failed: (x) => {
    const sum = amount(x)
    return `klnda — the Mobile Money charge${sum ? ` of ${sum}` : ''} failed. Try again from your pro workspace.`
  },
  sub_past_due_reminder: (x) => {
    const sum = amount(x)
    return `klnda — subscription unpaid${sum ? ` (${sum})` : ''}. Without payment within 7 days, access is cut. Pay from your pro workspace.`
  },
  sub_access_cut: () => `klnda — access cut for non-payment. Your pro workspace is read-only until payment.`,
}

/**
 * The variables each message cannot be written without.
 *
 * A composer given an empty payload still produces a sentence — "klnda — dans 2 h : chez ." — and
 * sending that to a client is worse than the visible bug of sending the template key, because it
 * looks like the product is broken rather than like the message failed. So a notice missing one of
 * these falls through to the caller's own fallback instead of being delivered half-written.
 *
 * Only genuinely load-bearing variables are listed. The address on a reminder is useful but its
 * absence still leaves a usable message, so it is not required.
 */
const REQUIRED: Partial<Record<TemplateKey, readonly string[]>> = {
  appt_requested_business: ['serviceName', 'slot'],
  appt_requested_client: ['businessName', 'slot'],
  appt_confirmed_client: ['businessName', 'slot'],
  appt_proposed_client: ['businessName', 'proposedSlot'],
  appt_declined_client: ['businessName', 'slot'],
  appt_cancelled_business: ['slot'],
  appt_cancelled_client: ['businessName', 'slot'],
  appt_reschedule_requested: ['clientName', 'currentSlot'],
  appt_reminder_24h: ['businessName', 'slot'],
  appt_reminder_h2: ['businessName', 'slot'],
  sub_trial_ending: ['daysBefore'],
}

/**
 * The SMS body for a template, or null when there is none to give.
 *
 * Null in three cases, all of which leave the caller free to fall back: the template has no SMS
 * wording at all (the e-mail-only notices — an admin password or a KYC decision does not belong in
 * an SMS), a required variable is missing, or the composed text came out empty.
 */
export function smsCopyFor(templateKey: string, locale: SmsLocale, vars: Vars): string | null {
  const table = locale === 'en' ? EN : FR
  const composer = table[templateKey as TemplateKey]
  if (!composer) return null

  const required = REQUIRED[templateKey as TemplateKey] ?? []
  if (required.some((name) => v(vars, name) === '')) return null

  const text = composer(vars).replace(/\s+/g, ' ').trim()
  return text.length > 0 ? text : null
}

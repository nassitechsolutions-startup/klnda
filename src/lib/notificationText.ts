/**
 * A notification's fields as the reader should see them. The slots arrive as text in the language
 * stored on the account when the event happened, and also as an instant with the business's zone:
 * when those are there, the slot is written again in the language the site is shown in.
 */
export function localised(payload: Record<string, string | number>, language: string): Record<string, string | number> {
  const zone = typeof payload.timeZone === 'string' ? payload.timeZone : undefined
  if (!zone) return payload
  const out = { ...payload }
  for (const [text, instant] of [['slot', 'slotAt'], ['proposedSlot', 'proposedSlotAt'], ['currentSlot', 'currentSlotAt']] as const) {
    const at = payload[instant]
    if (typeof at === 'string') out[text] = formatSlot(at, zone, language)
  }
  return out
}

export function formatSlot(iso: string, timeZone: string, language: string): string {
  try {
    return new Intl.DateTimeFormat(language === 'en' ? 'en-GB' : 'fr-FR', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      hour: '2-digit',
      minute: '2-digit',
      timeZone,
    }).format(new Date(iso))
  } catch {
    return iso
  }
}

/**
 * A Cameroon mobile number as a business enters it: 9 digits starting with 6, written with any
 * spacing or punctuation, with or without the +237 prefix. Returns the 9 digits, or null.
 *
 * Unlike the client phone step (§6.3, country code and number as two fields), the onboarding form
 * has one "Téléphone" field whose placeholder shows the full number ("+237 6 99 12 34 56"), so
 * both the bare 9 digits and the prefixed number collapse to one value.
 *
 * The site checks the same rule before submitting (src/features/onboarding/lib/validation.ts),
 * so the person is told at the field rather than after sending; both tests read one case table
 * (test/fixtures/cm-business-phone.json).
 */
export function normalizeCmPhone(raw: string): string | null {
  let digits = raw.replace(/\D/g, '')
  if (digits.startsWith('237') && digits.length === 12) digits = digits.slice(3)
  return digits.length === 9 && digits.startsWith('6') ? digits : null
}

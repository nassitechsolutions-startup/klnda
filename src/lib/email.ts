// Shared across features (auth, business onboarding, …) so the rule and its regex stay in one
// place — see docs/klnda-spec.md §6.1 for the client-facing wording this backs.
export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i

export type EmailError = 'required' | 'invalid'
export function validateEmail(value: string): EmailError | undefined {
  const trimmed = value.trim()
  if (!trimmed) return 'required'
  if (!EMAIL_RE.test(trimmed)) return 'invalid'
  return undefined
}

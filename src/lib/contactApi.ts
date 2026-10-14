// POST /api/contact-messages (klnda-spec.md §13.3 "Nous écrire") — the one write any visitor can
// perform without an account, which is why the server also applies a per-IP ceiling and answers
// CONTACT_RATE_LIMITED rather than silently accepting the flood.
import { apiFetch } from './api'

export interface ContactMessageDraft {
  name: string
  email: string
  body: string
}

/** Resolves with the stored message id. The server deliberately echoes nothing else back. */
export async function sendContactMessage(draft: ContactMessageDraft): Promise<string> {
  const response = await apiFetch<{ id: string }>('/api/contact-messages', {
    method: 'POST',
    body: JSON.stringify({ name: draft.name.trim(), email: draft.email.trim(), body: draft.body.trim() }),
  })
  return response.id
}

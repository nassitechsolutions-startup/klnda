import { apiFetch } from '@/lib/api'

// STUB: no real object storage yet — the file travels as a base64 data URL and the server keeps
// it exactly as-is (klnda-spec.md §9.0's 5 MB per-document limit already bounds this).
export function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result as string)
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(file)
  })
}

export interface OnboardingSubmitInput {
  name: string
  categorySlug: string
  /** Required with the "Autre" category: the kind of business, in the owner's words. */
  categoryOther?: string
  phone: string
  address: string
  area: string
  city: string
  email: string
  logo?: { dataUrl: string; mimeType: string } | null
  rccm: { dataUrl: string; mimeType: string }
  niu: { dataUrl: string; mimeType: string }
  rccmNumber: string
  niuNumber: string
}

export function submitOnboarding(body: OnboardingSubmitInput) {
  return apiFetch<{ id: string; slug: string; publicRef: string }>('/api/pro/onboarding/submit', {
    method: 'POST',
    body: JSON.stringify(body),
  })
}

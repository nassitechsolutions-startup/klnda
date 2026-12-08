import { apiFetch } from '@/lib/api'

export type KycStatus = 'ATTENTE' | 'VALIDE' | 'REJETE' | 'SUSPENDU' | 'BANNI'

export interface AdminBusinessListItem {
  id: string
  publicRef: string
  legalName: string
  city: string
  kycStatus: KycStatus
  registeredAt: string
  /** `other`: with the "Autre" category, the kind of business the owner named. */
  category: { nameFr: string; nameEn: string; other?: string | null }
  /** Shares its RCCM or NIU with a banned or suspended business. */
  registryAlert: boolean
  /** The images the business uploaded (public URLs), null until it does. */
  logoUrl?: string | null
  bannerUrl?: string | null
}

/** Another business that declared the same RCCM or NIU. */
export interface AdminRegistryMatch {
  id: string
  publicRef: string
  legalName: string
  kycStatus: KycStatus
  shared: ('RCCM' | 'NIU')[]
  /** Banned or suspended: worth a second look before validating. */
  alert: boolean
}

export interface AdminBusinessListResponse {
  businesses: AdminBusinessListItem[]
  counts: Record<'all' | KycStatus, number>
}

export interface AdminBusinessDocument {
  kind: 'RCCM' | 'NIU'
  fileUrl: string
  mimeType: string
  sizeBytes: number
  submissionNo: number
  uploadedAt: string
}

export interface AdminBusinessDetail extends AdminBusinessListItem {
  address: string
  area: string
  ownerFullName: string
  phone: string
  email: string
  rccm: string | null
  niu: string | null
  createdAt: string
  kycReviewedAt: string | null
  kycReason: string | null
  suspendedUntil: string | null
  documents: AdminBusinessDocument[]
  registryMatches: AdminRegistryMatch[]
}

export function getBusinesses(params: { status?: KycStatus | 'all'; q?: string } = {}) {
  const search = new URLSearchParams()
  if (params.status && params.status !== 'all') search.set('status', params.status)
  if (params.q) search.set('q', params.q)
  const query = search.toString()
  return apiFetch<AdminBusinessListResponse>(`/api/admin/businesses${query ? `?${query}` : ''}`)
}

export function getBusinessDetail(id: string) {
  return apiFetch<AdminBusinessDetail>(`/api/admin/businesses/${id}`)
}

export function validateBusiness(id: string) {
  return apiFetch<{ id: string; kycStatus: KycStatus }>(`/api/admin/businesses/${id}/validate`, { method: 'POST' })
}

export function rejectBusiness(id: string, reason: string) {
  return apiFetch<{ id: string; kycStatus: KycStatus }>(`/api/admin/businesses/${id}/reject`, {
    method: 'POST',
    body: JSON.stringify({ reason }),
  })
}

export type SuspendDuration = '7' | '30' | 'inf'

export function suspendBusiness(id: string, reason: string, duration: SuspendDuration) {
  return apiFetch<{ id: string; kycStatus: KycStatus }>(`/api/admin/businesses/${id}/suspend`, {
    method: 'POST',
    body: JSON.stringify({ reason, duration }),
  })
}

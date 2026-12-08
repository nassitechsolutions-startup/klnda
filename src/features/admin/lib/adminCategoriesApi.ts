import { apiFetch, apiUpload } from '@/lib/api'
import type { CATEGORY_ICONS } from '@/lib/categoryIcons'

export type CategoryIconName = (typeof CATEGORY_ICONS)[number]

/** A category as the back-office sees it (server routes/adminCategories.ts). */
export interface AdminCategory {
  id: number
  slug: string
  nameFr: string
  nameEn: string
  icon: string
  position: number
  isActive: boolean
  imageUrl: string | null
  /** Every business in it, visible or not: a category in use can be hidden, not deleted. */
  businessCount: number
  /** The ones a visitor can find, which the landing page shows. */
  visibleCount: number
}

export function listCategories() {
  return apiFetch<{ categories: AdminCategory[] }>('/api/admin/categories')
}

export function createCategory(body: { nameFr: string; nameEn: string; icon: CategoryIconName }) {
  return apiFetch<AdminCategory>('/api/admin/categories', { method: 'POST', body: JSON.stringify(body) })
}

export function updateCategory(id: number, body: Partial<{ nameFr: string; nameEn: string; icon: CategoryIconName; isActive: boolean }>) {
  return apiFetch<AdminCategory>(`/api/admin/categories/${id}`, { method: 'PATCH', body: JSON.stringify(body) })
}

export function moveCategory(id: number, direction: 'up' | 'down') {
  return apiFetch<{ categories: AdminCategory[] }>(`/api/admin/categories/${id}/move`, { method: 'POST', body: JSON.stringify({ direction }) })
}

export function uploadCategoryImage(id: number, file: File) {
  const form = new FormData()
  form.append('file', file)
  return apiUpload<AdminCategory>(`/api/admin/categories/${id}/image`, form)
}

export function removeCategoryImage(id: number) {
  return apiFetch<AdminCategory>(`/api/admin/categories/${id}/image`, { method: 'DELETE' })
}

export function deleteCategory(id: number) {
  return apiFetch<void>(`/api/admin/categories/${id}`, { method: 'DELETE' })
}

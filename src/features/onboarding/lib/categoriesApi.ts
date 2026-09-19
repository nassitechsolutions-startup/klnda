import { apiFetch } from '@/lib/api'

export interface BusinessCategory {
  id: number
  slug: string
  nameFr: string
  nameEn: string
  icon: string
}

export function getCategories() {
  return apiFetch<{ categories: BusinessCategory[] }>('/api/businesses/categories')
}

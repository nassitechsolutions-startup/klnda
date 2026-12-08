// GET /api/businesses/categories — the real catalog from business_categories, active rows only,
// in the admin's own `position` order.
//
// Shared rather than owned by one feature: the onboarding wizard's category picker and the search
// filters must offer the same list, and the onboarding submit endpoint validates the chosen slug
// against `is_active = true`. A hardcoded copy in either place would let a professional pick a
// category the server then refuses, or hide one that was added.
import { isIconName, type IconName } from '@/components/iconRegistry'
import { apiFetch } from './api'

export interface BusinessCategory {
  id: number
  slug: string
  nameFr: string
  nameEn: string
  icon: string
  /** The photo an admin set for the landing page's card; absent from an older API. */
  imageUrl?: string | null
  /** Businesses a visitor can find in it (the search's own rule); absent from an older API. */
  businessCount?: number
}

/** With `counts`, each category carries how many businesses a visitor can find (the landing page). */
/** The category whose businesses name their own kind of business (server lib/categories.ts). */
export const OTHER_CATEGORY_SLUG = 'autre'

/** The same rule as the API's: 2 to 60 characters once spaces are collapsed. */
export function isValidCategoryOther(text: string): boolean {
  const value = text.replace(/s+/g, ' ').trim()
  return value.length >= 2 && value.length <= 60
}

export function getCategories(options: { counts?: boolean } = {}) {
  return apiFetch<{ categories: BusinessCategory[] }>(options.counts ? '/api/businesses/categories?counts=1' : '/api/businesses/categories')
}

/** The label for the active locale — the row carries both, the caller picks one. */
export function categoryLabel(category: BusinessCategory, locale: 'fr' | 'en'): string {
  return locale === 'en' ? category.nameEn : category.nameFr
}

/**
 * The category's icon, or a neutral fallback.
 *
 * `icon` is a Lucide name stored in the database, so a category added there can name an icon the
 * frontend does not import. That is a missing glyph, not a reason to crash the filter bar.
 */
export function categoryIcon(category: BusinessCategory): IconName {
  return isIconName(category.icon) ? category.icon : 'layout-grid'
}

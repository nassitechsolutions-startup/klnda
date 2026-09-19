// City names aren't translated — same list in both languages. Categories used to be a hardcoded
// copy of this same file's shape too, until the onboarding form started reading the real catalog
// from GET /api/businesses/categories (categoriesApi.ts) instead.
export const BUSINESS_CITIES = ['Douala', 'Yaoundé', 'Bafoussam', 'Bamenda', 'Garoua', 'Kribi'] as const

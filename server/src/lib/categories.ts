/**
 * The business categories the platform starts with (the onboarding mockup's list, spec §7).
 *
 * Reference data, not demo data: production needs them as much as development does, so the
 * production bootstrap (scripts/bootstrap.ts) and the dev seed both insert this one list.
 */
export const CATEGORIES = [
  { slug: 'coiffure-tresses', nameFr: 'Coiffure & tresses', nameEn: 'Hair & braids', icon: 'scissors', position: 0 },
  { slug: 'beaute-soins', nameFr: 'Beauté & soins', nameEn: 'Beauty & skincare', icon: 'sparkles', position: 1 },
  { slug: 'ongles', nameFr: 'Ongles', nameEn: 'Nails', icon: 'hand', position: 2 },
  { slug: 'coiffure-homme', nameFr: 'Coiffure homme', nameEn: 'Barbershop', icon: 'venetian-mask', position: 3 },
  { slug: 'bien-etre-spa', nameFr: 'Bien-être & spa', nameEn: 'Wellness & spa', icon: 'flower', position: 4 },
  { slug: 'sante-dentaire', nameFr: 'Santé & dentaire', nameEn: 'Health & dental', icon: 'stethoscope', position: 5 },
  { slug: 'autre', nameFr: 'Autre', nameEn: 'Other', icon: 'layout-grid', position: 6 },
] as const

/**
 * The icons a category may carry: the ones the site's icon registry has and that read as a kind of
 * business. The site holds the same list (src/lib/categoryIcons.ts) and a test keeps the two equal.
 */
export const CATEGORY_ICONS = [
  'scissors',
  'sparkles',
  'hand',
  'venetian-mask',
  'flower',
  'stethoscope',
  'eye',
  'droplets',
  'waves',
  'flask-conical',
  'heart',
  'smile',
  'dumbbell',
  'baby',
  'palette',
  'gem',
  'shirt',
  'car',
  'camera',
  'paw-print',
  'utensils',
  'graduation-cap',
  'music',
  'wrench',
  'store',
  'layout-grid',
] as const
export type CategoryIcon = (typeof CATEGORY_ICONS)[number]

export function isCategoryIcon(value: string): value is CategoryIcon {
  return (CATEGORY_ICONS as readonly string[]).includes(value)
}

/**
 * A URL-safe slug from a French name: "Bien-être & spa" → "bien-etre-spa". Used in the search's
 * ?categorie= parameter, so it is made once and never changed, even when the name is.
 */
export function slugify(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/&/g, ' ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
    .replace(/-+$/g, '')
}

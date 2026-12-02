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

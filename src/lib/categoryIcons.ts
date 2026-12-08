import type { IconName } from '@/components/iconRegistry'

/**
 * The icons an admin can give a category: the API's own list (server lib/categories.ts), checked
 * there. A test keeps the two lists equal (categoryIcons.test.ts).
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
] as const satisfies readonly IconName[]

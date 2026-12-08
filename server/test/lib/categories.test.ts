import { describe, expect, it } from 'vitest'
import { CATEGORIES, CATEGORY_ICONS, isCategoryIcon, slugify } from '../../src/lib/categories.js'

describe('slugify', () => {
  it.each([
    ['Bien-être & spa', 'bien-etre-spa'],
    ['Coiffure & tresses', 'coiffure-tresses'],
    ['  Santé  dentaire ', 'sante-dentaire'],
    ['Ongles !', 'ongles'],
    ['ÉCOLE de Maquillage', 'ecole-de-maquillage'],
  ])('%s → %s', (name, slug) => {
    expect(slugify(name)).toBe(slug)
  })

  it('is empty for a name with nothing to keep, so the caller falls back', () => {
    expect(slugify('!!!')).toBe('')
  })

  it('stays short', () => {
    expect(slugify('a'.repeat(200)).length).toBeLessThanOrEqual(60)
  })
})

describe('CATEGORY_ICONS', () => {
  // A starting category with an icon the admin form cannot show would be uneditable.
  it('contains every icon of the starting categories', () => {
    for (const category of CATEGORIES) expect(isCategoryIcon(category.icon), category.icon).toBe(true)
  })

  it('has no duplicate', () => {
    expect(new Set(CATEGORY_ICONS).size).toBe(CATEGORY_ICONS.length)
  })
})

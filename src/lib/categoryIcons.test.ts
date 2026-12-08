import { describe, expect, it } from 'vitest'
import { CATEGORY_ICONS as SERVER_ICONS } from '../../server/src/lib/categories'
import { isIconName } from '@/components/iconRegistry'
import { CATEGORY_ICONS } from './categoryIcons'

// A rule expressed twice drifts (CONTRIBUTING.md): the form offers what the API accepts.
describe('CATEGORY_ICONS', () => {
  it("is the API's list, in the same order", () => {
    expect([...CATEGORY_ICONS]).toEqual([...SERVER_ICONS])
  })

  it('has a glyph for every icon', () => {
    for (const icon of CATEGORY_ICONS) expect(isIconName(icon), icon).toBe(true)
  })
})

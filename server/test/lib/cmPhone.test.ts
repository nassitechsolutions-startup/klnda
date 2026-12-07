import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { normalizeCmPhone } from '../../src/lib/cmPhone.js'

const cases = JSON.parse(readFileSync(new URL('../fixtures/cm-business-phone.json', import.meta.url), 'utf8')) as { valid: string[]; invalid: string[] }

// A rule expressed twice drifts: the site's check reads the same table (onboarding/lib/validation.test.ts).
describe('normalizeCmPhone', () => {
  it.each(cases.valid)('accepts %j as 9 digits starting with 6', (raw) => {
    expect(normalizeCmPhone(raw)).toMatch(/^6\d{8}$/)
  })

  it.each(cases.invalid)('refuses %j', (raw) => {
    expect(normalizeCmPhone(raw)).toBeNull()
  })
})

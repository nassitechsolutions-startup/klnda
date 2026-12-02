import { describe, expect, it } from 'vitest'
import { requireApiUrlForProduction } from './apiUrl'

describe('requireApiUrlForProduction', () => {
  // The defect: a production build without VITE_API_URL shipped a site calling localhost.
  it('refuses a production build without the API address', () => {
    expect(() => requireApiUrlForProduction('production', undefined)).toThrow(/VITE_API_URL is required/)
    expect(() => requireApiUrlForProduction('production', '')).toThrow(/VITE_API_URL is required/)
  })

  it('refuses a production build pointed at plain HTTP or at something that is not a URL', () => {
    expect(() => requireApiUrlForProduction('production', 'http://localhost:8787')).toThrow(/HTTPS/)
    expect(() => requireApiUrlForProduction('production', 'api.klnda.cm')).toThrow(/not a URL/)
  })

  it('accepts an HTTPS address, and leaves development and tests alone', () => {
    expect(() => requireApiUrlForProduction('production', 'https://api.klnda.cm')).not.toThrow()
    expect(() => requireApiUrlForProduction('development', undefined)).not.toThrow()
    expect(() => requireApiUrlForProduction('test', undefined)).not.toThrow()
  })
})

import { describe, expect, it, vi } from 'vitest'
import { fetchPublishedBuild, isOutdated, shouldReloadAfterChunkError } from './appVersion'

const jsonResponse = (body: unknown, ok = true) => ({ ok, json: async () => body }) as Response

describe('fetchPublishedBuild', () => {
  it('reads the published build, bypassing the browser cache', async () => {
    const fetchFn = vi.fn(async () => jsonResponse({ build: 'abc' }))
    expect(await fetchPublishedBuild(fetchFn as unknown as typeof fetch)).toBe('abc')
    expect(fetchFn).toHaveBeenCalledWith('/version.json', { cache: 'no-store' })
  })

  it('returns null when the file is missing, malformed or unreachable', async () => {
    expect(await fetchPublishedBuild((async () => jsonResponse({}, false)) as unknown as typeof fetch)).toBeNull()
    expect(await fetchPublishedBuild((async () => jsonResponse({ build: 3 })) as unknown as typeof fetch)).toBeNull()
    expect(await fetchPublishedBuild((async () => Promise.reject(new Error('offline'))) as unknown as typeof fetch)).toBeNull()
  })
})

describe('isOutdated', () => {
  it('is true only for a different, known build', () => {
    expect(isOutdated('a', 'b')).toBe(true)
    expect(isOutdated('a', 'a')).toBe(false)
    // A failed check never reloads anything.
    expect(isOutdated('a', null)).toBe(false)
    // The development server is never reloaded.
    expect(isOutdated('dev', 'b')).toBe(false)
  })
})

describe('shouldReloadAfterChunkError', () => {
  it('reloads once, then not again within the window', () => {
    expect(shouldReloadAfterChunkError(null, 1_000_000)).toBe(true)
    expect(shouldReloadAfterChunkError(1_000_000, 1_010_000)).toBe(false)
    expect(shouldReloadAfterChunkError(1_000_000, 1_031_000)).toBe(true)
  })
})

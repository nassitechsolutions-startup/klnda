import { describe, expect, it } from 'vitest'
import { appVersionPlugin, buildId } from './appVersion'

describe('buildId', () => {
  it('is the commit in CI, so the same commit is the same version', () => {
    expect(buildId({ GITHUB_SHA: '3af1121abcdef0123456' })).toBe('3af1121abcde')
  })

  it('is a timestamp outside CI', () => {
    expect(buildId({}, 1_000_000)).toBe(`local-${(1_000_000).toString(36)}`)
  })
})

describe('appVersionPlugin', () => {
  it('publishes the build identity as /version.json', () => {
    const emitted: unknown[] = []
    const plugin = appVersionPlugin('abc123')
    const hook = plugin.generateBundle as unknown as (this: { emitFile: (file: unknown) => void }) => void
    hook.call({ emitFile: (file) => emitted.push(file) })
    expect(emitted).toEqual([{ type: 'asset', fileName: 'version.json', source: '{"build":"abc123"}' }])
  })

  it('only runs for a build, never the development server', () => {
    expect(appVersionPlugin('x').apply).toBe('build')
  })
})

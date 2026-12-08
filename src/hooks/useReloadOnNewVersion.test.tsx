import { act, render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter, useNavigate } from 'react-router-dom'
import { VERSION_CHECK_INTERVAL_MS } from '../lib/appVersion'
import { useReloadOnNewVersion } from './useReloadOnNewVersion'

let navigate: (to: string) => void = () => undefined

function Probe(props: Parameters<typeof useReloadOnNewVersion>[0]) {
  useReloadOnNewVersion(props)
  navigate = useNavigate()
  return null
}

function mount(published: string | null, reload: () => void) {
  const fetchBuild = vi.fn(async () => published)
  render(
    <MemoryRouter initialEntries={['/']}>
      <Probe current="build-1" fetchBuild={fetchBuild} reload={reload} />
    </MemoryRouter>,
  )
  return fetchBuild
}

afterEach(() => {
  vi.useRealTimers()
})

describe('useReloadOnNewVersion', () => {
  it('reloads at the change of page after a newer build was found, not before', async () => {
    vi.useFakeTimers()
    const reload = vi.fn()
    mount('build-2', reload)

    // The first change of page past the throttle checks; nothing reloads mid-screen.
    act(() => vi.advanceTimersByTime(VERSION_CHECK_INTERVAL_MS + 1))
    await act(async () => navigate('/recherche'))
    expect(reload).not.toHaveBeenCalled()

    // The next change of page loads the new code.
    await act(async () => navigate('/faq'))
    expect(reload).toHaveBeenCalledTimes(1)
  })

  it('never reloads when the build is the same', async () => {
    vi.useFakeTimers()
    const reload = vi.fn()
    mount('build-1', reload)

    act(() => vi.advanceTimersByTime(VERSION_CHECK_INTERVAL_MS + 1))
    await act(async () => navigate('/recherche'))
    await act(async () => navigate('/faq'))
    expect(reload).not.toHaveBeenCalled()
  })

  it('never reloads when the check fails', async () => {
    vi.useFakeTimers()
    const reload = vi.fn()
    mount(null, reload)

    act(() => vi.advanceTimersByTime(VERSION_CHECK_INTERVAL_MS + 1))
    await act(async () => navigate('/recherche'))
    await act(async () => navigate('/faq'))
    expect(reload).not.toHaveBeenCalled()
  })

  it('checks at most once a minute', async () => {
    vi.useFakeTimers()
    const fetchBuild = mount('build-1', vi.fn())

    await act(async () => navigate('/a'))
    await act(async () => navigate('/b'))
    expect(fetchBuild).not.toHaveBeenCalled()
    act(() => vi.advanceTimersByTime(VERSION_CHECK_INTERVAL_MS + 1))
    await act(async () => navigate('/c'))
    await act(async () => navigate('/d'))
    expect(fetchBuild).toHaveBeenCalledTimes(1)
  })
})

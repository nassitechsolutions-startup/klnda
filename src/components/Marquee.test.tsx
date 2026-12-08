import { act, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import '../i18n'
import i18n from '../i18n'
import { Marquee } from './Marquee'

function renderStrip() {
  return render(
    <Marquee>
      <a href="/a">Salon A</a>
      <a href="/b">Salon B</a>
    </Marquee>,
  )
}

afterEach(() => {
  vi.useRealTimers()
})

describe('Marquee', () => {
  // What a phone does: hold the strip, swipe, lift the finger. It must drift on within a second.
  it('stays still under a finger and drifts on within a second of letting go', async () => {
    await i18n.changeLanguage('fr')
    vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame', 'performance', 'setTimeout', 'Date'] })
    const { container } = renderStrip()
    const viewport = screen.getByTestId('marquee-viewport')
    // jsdom lays nothing out: give the track a width and the viewport a working scroll position.
    const firstCopy = container.querySelector('[data-testid="marquee-viewport"] > div > div') as HTMLElement
    Object.defineProperty(firstCopy, 'offsetWidth', { value: 1000 })
    let scrollLeft = 0
    Object.defineProperty(viewport, 'scrollLeft', { get: () => scrollLeft, set: (value: number) => (scrollLeft = Math.round(value)) })

    fireEvent.touchStart(viewport)
    act(() => vi.advanceTimersByTime(3000))
    const whileHeld = scrollLeft
    act(() => vi.advanceTimersByTime(1000))
    expect(scrollLeft).toBe(whileHeld)

    fireEvent.touchEnd(viewport)
    act(() => vi.advanceTimersByTime(1500))
    expect(scrollLeft).toBeGreaterThan(whileHeld)
  })

  // A real scroll container is what lets a phone swipe it with the browser's own momentum.
  it('is a horizontally scrollable strip', async () => {
    await i18n.changeLanguage('fr')
    renderStrip()
    expect(screen.getByTestId('marquee-viewport')).toHaveClass('overflow-x-auto')
  })

  // The duplicate that makes the loop seamless must not be read or tabbed to twice.
  it('exposes each item once', async () => {
    await i18n.changeLanguage('fr')
    renderStrip()
    expect(screen.getAllByRole('link', { name: 'Salon A' })).toHaveLength(1)
  })

  it('steps by most of its width with the arrows', async () => {
    await i18n.changeLanguage('fr')
    const user = userEvent.setup()
    renderStrip()
    const viewport = screen.getByTestId('marquee-viewport')
    Object.defineProperty(viewport, 'clientWidth', { value: 500 })
    const scrollBy = vi.fn()
    viewport.scrollBy = scrollBy as unknown as typeof viewport.scrollBy

    await user.click(screen.getByRole('button', { name: 'Suivant' }))
    expect(scrollBy).toHaveBeenLastCalledWith({ left: 400, behavior: 'smooth' })
    await user.click(screen.getByRole('button', { name: 'Précédent' }))
    expect(scrollBy).toHaveBeenLastCalledWith({ left: -400, behavior: 'smooth' })
  })
})

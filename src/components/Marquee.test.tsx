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
  vi.unstubAllGlobals()
})

/** A ResizeObserver that reports at once, so the strip measures itself as a browser would. */
function stubResizeObserver() {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      callback: () => void
      constructor(callback: () => void) {
        this.callback = callback
      }
      observe() {
        this.callback()
      }
      disconnect() {}
    },
  )
}

/** Lays the strip out at the given widths, as jsdom does not; returns the undo. */
function sized(widths: { track: number; viewport: number }) {
  const offsetWidth = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetWidth')
  const clientWidth = Object.getOwnPropertyDescriptor(Element.prototype, 'clientWidth')
  Object.defineProperty(HTMLElement.prototype, 'offsetWidth', { configurable: true, get: () => widths.track })
  Object.defineProperty(Element.prototype, 'clientWidth', { configurable: true, get: () => widths.viewport })
  return () => {
    if (offsetWidth) Object.defineProperty(HTMLElement.prototype, 'offsetWidth', offsetWidth)
    if (clientWidth) Object.defineProperty(Element.prototype, 'clientWidth', clientWidth)
  }
}

describe('Marquee', () => {
  // Seen on the landing page with a single business: the loop's copy sat next to the original.
  it('shows items that fit the width once, still, without arrows', async () => {
    await i18n.changeLanguage('fr')
    stubResizeObserver()
    const restore = sized({ track: 400, viewport: 1200 })
    try {
      renderStrip()
      expect(document.querySelectorAll('a[href="/a"]')).toHaveLength(1)
      expect(screen.queryByRole('button', { name: 'Suivant' })).not.toBeInTheDocument()
    } finally {
      restore()
    }
  })

  it('loops items wider than the strip, with arrows', async () => {
    await i18n.changeLanguage('fr')
    stubResizeObserver()
    const restore = sized({ track: 2000, viewport: 1200 })
    try {
      renderStrip()
      expect(document.querySelectorAll('a[href="/a"]')).toHaveLength(2)
      expect(screen.getByRole('button', { name: 'Suivant' })).toBeInTheDocument()
    } finally {
      restore()
    }
  })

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

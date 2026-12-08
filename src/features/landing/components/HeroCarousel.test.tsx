import { act, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import '../../../i18n'
import i18n from '../../../i18n'
import { HERO_SLIDE_MS } from '../../../lib/carousel'
import { HeroCarousel } from './HeroCarousel'

const SLIDES = [
  { icon: 'scissors', image: '/a.jpg', label: 'Coiffure' },
  { icon: 'sparkles', image: '/b.jpg', label: 'Onglerie' },
  { icon: 'flower', image: '/c.jpg', label: 'Spa' },
]

/** The slide a visitor can currently see: the only one not hidden from assistive tech. */
function shownSlide() {
  return screen.getByRole('group', { hidden: false }).getAttribute('aria-label')
}

afterEach(() => {
  vi.useRealTimers()
})

describe('HeroCarousel', () => {
  it('starts on the first photo', async () => {
    await i18n.changeLanguage('fr')
    render(<HeroCarousel slides={SLIDES} />)
    expect(shownSlide()).toBe('1 / 3: Coiffure')
  })

  it('moves with the arrows, wrapping at both ends', async () => {
    await i18n.changeLanguage('fr')
    const user = userEvent.setup()
    render(<HeroCarousel slides={SLIDES} />)

    await user.click(screen.getByRole('button', { name: 'Précédent' }))
    expect(shownSlide()).toBe('3 / 3: Spa')
    await user.click(screen.getByRole('button', { name: 'Suivant' }))
    expect(shownSlide()).toBe('1 / 3: Coiffure')
  })

  it('follows a finger swipe, and ignores a vertical drag', async () => {
    await i18n.changeLanguage('fr')
    render(<HeroCarousel slides={SLIDES} />)
    const carousel = screen.getByRole('region', { name: 'Photos' })

    fireEvent.pointerDown(carousel, { clientX: 200, clientY: 100 })
    fireEvent.pointerUp(carousel, { clientX: 100, clientY: 110 })
    expect(shownSlide()).toBe('2 / 3: Onglerie')

    // The page scrolling under the finger.
    fireEvent.pointerDown(carousel, { clientX: 200, clientY: 100 })
    fireEvent.pointerUp(carousel, { clientX: 160, clientY: 300 })
    expect(shownSlide()).toBe('2 / 3: Onglerie')

    fireEvent.pointerDown(carousel, { clientX: 100, clientY: 100 })
    fireEvent.pointerUp(carousel, { clientX: 220, clientY: 100 })
    expect(shownSlide()).toBe('1 / 3: Coiffure')
  })

  it('answers the keyboard arrows', async () => {
    await i18n.changeLanguage('fr')
    render(<HeroCarousel slides={SLIDES} />)
    fireEvent.keyDown(screen.getByRole('region', { name: 'Photos' }), { key: 'ArrowRight' })
    expect(shownSlide()).toBe('2 / 3: Onglerie')
  })

  it('still advances on its own', async () => {
    await i18n.changeLanguage('fr')
    vi.useFakeTimers()
    render(<HeroCarousel slides={SLIDES} />)

    act(() => vi.advanceTimersByTime(HERO_SLIDE_MS))
    expect(shownSlide()).toBe('2 / 3: Onglerie')
  })

  // The photo a visitor picked stays a full turn instead of being replaced a moment later.
  it('restarts its timer after a manual change', async () => {
    await i18n.changeLanguage('fr')
    vi.useFakeTimers()
    render(<HeroCarousel slides={SLIDES} />)

    act(() => vi.advanceTimersByTime(HERO_SLIDE_MS - 500))
    fireEvent.click(screen.getByRole('button', { name: 'Précédent' }))
    act(() => vi.advanceTimersByTime(1000))
    expect(shownSlide()).toBe('3 / 3: Spa')
    act(() => vi.advanceTimersByTime(HERO_SLIDE_MS))
    expect(shownSlide()).toBe('1 / 3: Coiffure')
  })

  // A phone fires an emulated mouseenter on tap and never the leave: that used to stop the photos
  // for good after the first touch.
  it('keeps advancing after a finger touched it', async () => {
    await i18n.changeLanguage('fr')
    vi.useFakeTimers()
    render(<HeroCarousel slides={SLIDES} />)
    const carousel = screen.getByRole('region', { name: 'Photos' })

    fireEvent.pointerEnter(carousel, { pointerType: 'touch' })
    fireEvent.mouseEnter(carousel)
    act(() => vi.advanceTimersByTime(HERO_SLIDE_MS))
    expect(shownSlide()).toBe('2 / 3: Onglerie')
  })

  it('pauses while a mouse is over it', async () => {
    await i18n.changeLanguage('fr')
    vi.useFakeTimers()
    render(<HeroCarousel slides={SLIDES} />)
    const carousel = screen.getByRole('region', { name: 'Photos' })

    fireEvent.pointerEnter(carousel, { pointerType: 'mouse' })
    act(() => vi.advanceTimersByTime(HERO_SLIDE_MS * 2))
    expect(shownSlide()).toBe('1 / 3: Coiffure')
    fireEvent.pointerLeave(carousel, { pointerType: 'mouse' })
    act(() => vi.advanceTimersByTime(HERO_SLIDE_MS))
    expect(shownSlide()).toBe('2 / 3: Onglerie')
  })

  it('shows no controls for a single photo', async () => {
    await i18n.changeLanguage('fr')
    render(<HeroCarousel slides={SLIDES.slice(0, 1)} />)
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
  })

  it('labels its controls in English too', async () => {
    await i18n.changeLanguage('en')
    render(<HeroCarousel slides={SLIDES} />)
    expect(screen.getByRole('button', { name: 'Next' })).toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'Photos' })).toBeInTheDocument()
    await i18n.changeLanguage('fr')
  })
})

import { render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import '../../../i18n'
import i18n from '../../../i18n'
import { getLandingData } from '../data'
import { HowItWorks, PhoneStory } from './HowItWorks'
import { orbitShape } from '../lib/orbit'
import { ImmersiveFrame, ImmersiveScene } from './ImmersiveScene'
import { Categories } from './Categories'
import type { BusinessCategory } from '@/lib/categoriesApi'

const { steps } = getLandingData('fr')

function setMedia(matching: (query: string) => boolean) {
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: matching(query), media: query, addEventListener() {}, removeEventListener() {} }))
}

beforeEach(async () => {
  await i18n.changeLanguage('fr')
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('PhoneStory', () => {
  it('follows the scroll through the three steps', () => {
    const { rerender } = render(<PhoneStory steps={steps} progress={0.1} />)
    expect(screen.getByRole('listitem', { current: 'step' })).toHaveTextContent('Recherchez')

    rerender(<PhoneStory steps={steps} progress={0.5} />)
    expect(screen.getByRole('listitem', { current: 'step' })).toHaveTextContent('Choisissez')

    rerender(<PhoneStory steps={steps} progress={0.95} />)
    expect(screen.getByRole('listitem', { current: 'step' })).toHaveTextContent('Confirmez')
  })

  // The phone is a preview of the product, not a real booking.
  it('marks the phone as an example', () => {
    const { container } = render(<PhoneStory steps={steps} progress={0.5} />)
    expect(container).toHaveTextContent('aperçu (exemple)')
  })

  it('types the search in as the step plays', () => {
    const { container, rerender } = render(<PhoneStory steps={steps} progress={0} />)
    expect(container).not.toHaveTextContent('Tresses')
    rerender(<PhoneStory steps={steps} progress={0.33 * 0.4} />)
    expect(container).toHaveTextContent('Tresses')
  })
})

describe('HowItWorks', () => {
  it('pins the phone story when motion is allowed', () => {
    setMedia(() => false)
    const { container } = render(<HowItWorks steps={steps} />)
    expect(container.querySelector('.sticky')).not.toBeNull()
  })

  // Reduced motion: the three cards, nothing pinned, nothing moving.
  it('shows the three plain cards when motion is reduced', () => {
    setMedia((query) => query.includes('reduce'))
    const { container } = render(<HowItWorks steps={steps} />)
    expect(container.querySelector('.sticky')).toBeNull()
    expect(screen.getAllByRole('listitem')).toHaveLength(3)
  })
})

describe('ImmersiveScene', () => {
  const lines = [
    { title: 'Ligne une', body: 'a' },
    { title: 'Ligne deux', body: 'b' },
    { title: 'Ligne trois', body: 'c' },
  ]

  it('shows the line of the current scene and hides the others from assistive tech', () => {
    render(<ImmersiveFrame photos={['/1.jpg', '/2.jpg', '/3.jpg']} lines={lines} progress={0.5} />)
    expect(screen.getByRole('heading', { name: 'Ligne deux' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Ligne une' })).not.toBeInTheDocument()
  })

  it('draws a real image sequence on a canvas when frames are given', () => {
    const { container } = render(<ImmersiveFrame photos={[]} frames={['/f1.webp', '/f2.webp']} lines={lines} progress={0.2} />)
    expect(container.querySelector('canvas')).not.toBeNull()
    expect(container.querySelector('img')).toBeNull()
  })

  // Data saving or reduced motion: the three statements, no photo loaded.
  it('shows the statements plainly when motion is reduced', () => {
    setMedia((query) => query.includes('reduce'))
    const { container } = render(<ImmersiveScene photos={['/1.jpg']} />)
    expect(container.querySelector('img')).toBeNull()
    expect(screen.getByRole('heading', { name: 'Réservé en 2 minutes.' })).toBeInTheDocument()
  })
})

describe('Categories on a computer', () => {
  const categories: BusinessCategory[] = [
    { id: 1, slug: 'coiffure-tresses', nameFr: 'Coiffure & tresses', nameEn: 'Hair & braids', icon: 'scissors', imageUrl: null, businessCount: 2 },
    { id: 2, slug: 'ongles', nameFr: 'Ongles', nameEn: 'Nails', icon: 'hand', imageUrl: null, businessCount: 0 },
  ]

  it('pins the row and keeps every card a link to its search', () => {
    setMedia((query) => query.includes('min-width'))
    const { container } = render(<Categories categories={categories} />)
    expect(container.querySelector('.sticky')).not.toBeNull()
    expect(screen.getByRole('link', { name: /Ongles/ })).toHaveAttribute('href', '/recherche?categorie=ongles')
  })

  // Phones keep the strip they swipe by hand.
  it('keeps the swipeable strip on a phone', () => {
    setMedia(() => false)
    render(<Categories categories={categories} />)
    expect(screen.getByTestId('marquee-viewport')).toBeInTheDocument()
  })
})

describe('scroll hints', () => {
  it('invites to scroll at the start of the scene, then goes', () => {
    const lines = [{ title: 'Ligne une', body: 'a' }, { title: 'Ligne deux', body: 'b' }]
    const { container, rerender } = render(<ImmersiveFrame photos={['/1.jpg', '/2.jpg']} lines={lines} progress={0} />)
    expect(container.querySelector('.scroll-hint-dot')?.closest('span[aria-hidden]')).toHaveClass('opacity-100')
    rerender(<ImmersiveFrame photos={['/1.jpg', '/2.jpg']} lines={lines} progress={0.3} />)
    expect(container.querySelector('.scroll-hint-dot')?.closest('span[aria-hidden]')).toHaveClass('opacity-0')
  })
})

describe('orbitShape', () => {
  // On a 390 × 844 phone the elements must clear the device's sides and stay on screen.
  it('hugs the phone on a small screen, without leaving it', () => {
    const { rx, ry, small } = orbitShape(390, 844)
    const phoneHalfWidth = Math.min(844 * 0.25, 264) / 2
    expect(small).toBe(true)
    expect(rx).toBeGreaterThan(phoneHalfWidth)
    expect(rx).toBeLessThanOrEqual(390 / 2 - 44)
    expect(ry).toBeGreaterThan(Math.min(844 * 0.5, 540) / 2)
  })

  it('takes room to spare on a computer', () => {
    expect(orbitShape(1366, 800)).toEqual({ rx: 265, ry: 220, small: false })
  })
})

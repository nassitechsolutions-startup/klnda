import { act, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import i18n from '../../../i18n'
import type { BusinessProfile } from '../lib/bookingApi'
import { ProfileHeader } from './ProfileHeader'

const business: BusinessProfile = {
  slug: 'salon-eclat',
  name: 'Salon Éclat',
  about: null,
  address: 'Rue de Bonapriso',
  area: 'Bonapriso',
  city: 'Douala',
  phone: '+237600000000',
  email: 'contact@saloneclat.cm',
  logoUrl: null,
  bannerUrl: 'https://media.example/banner.jpg',
  amenities: [],
  timezone: 'Africa/Douala',
  bookable: true,
  category: { slug: 'coiffure', nameFr: 'Coiffure', nameEn: 'Hair', icon: 'scissors' },
  services: [],
}

function setMedia(matching: (query: string) => boolean) {
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: matching(query), media: query, addEventListener() {}, removeEventListener() {} }))
}

/** Puts the top of the page `top` px from the top of the viewport, and lets the hook measure it. */
async function scrollHeaderTo(top: number) {
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ top, height: 300, bottom: top + 300, left: 0, right: 0, width: 0, x: 0, y: top, toJSON() {} } as DOMRect)
  await act(async () => {
    window.dispatchEvent(new Event('scroll'))
    await new Promise((resolve) => requestAnimationFrame(() => resolve(undefined)))
  })
}

beforeEach(async () => {
  await i18n.changeLanguage('fr')
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('ProfileHeader', () => {
  it('shows the business, its address and its local time', () => {
    render(<ProfileHeader business={business} theme="light" onToggleTheme={() => {}} />)
    expect(screen.getByRole('heading', { level: 1, name: 'Salon Éclat' })).toBeInTheDocument()
    expect(screen.getByText('Rue de Bonapriso, Bonapriso')).toBeInTheDocument()
    expect(screen.getByText('Heures de Douala')).toBeInTheDocument()
  })

  // The compact bar repeats the name: assistive technology must hear it once, from the heading.
  it('keeps the compact bar away from assistive technology', () => {
    render(<ProfileHeader business={business} theme="light" onToggleTheme={() => {}} />)
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1)
    expect(screen.getByTestId('compact-bar')).toHaveAttribute('aria-hidden', 'true')
  })

  it('brings in the compact bar once the top of the page has scrolled away, and takes it back', async () => {
    render(<ProfileHeader business={business} theme="light" onToggleTheme={() => {}} />)
    await scrollHeaderTo(0)
    expect(screen.getByTestId('compact-bar')).toHaveAttribute('data-shown', 'false')

    await scrollHeaderTo(-290)
    expect(screen.getByTestId('compact-bar')).toHaveAttribute('data-shown', 'true')

    await scrollHeaderTo(-60)
    expect(screen.getByTestId('compact-bar')).toHaveAttribute('data-shown', 'false')
  })

  // The bar helps people know whose page they are on: it must not depend on motion being allowed.
  it('still brings in the compact bar when motion is reduced, without the parallax', async () => {
    setMedia((query) => query.includes('reduce'))
    const { container } = render(<ProfileHeader business={business} theme="light" onToggleTheme={() => {}} />)
    await scrollHeaderTo(-290)
    expect(screen.getByTestId('compact-bar')).toHaveAttribute('data-shown', 'true')
    expect(container.querySelector('img')).not.toHaveAttribute('style')
    expect(container.querySelector('.profile-pop')).toBeNull()
  })

  it('moves the banner in depth as the page scrolls when motion is allowed', async () => {
    setMedia(() => false)
    const { container } = render(<ProfileHeader business={business} theme="light" onToggleTheme={() => {}} />)
    await scrollHeaderTo(-150)
    expect(container.querySelector('img')?.getAttribute('style')).toContain('translate3d')
  })
})

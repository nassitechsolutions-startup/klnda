import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import '../src/i18n'
import App from './App'
import { PublicSettingsProvider } from './providers/PublicSettingsProvider'
import { ThemeProvider } from './providers/ThemeProvider'
import { DEFAULT_PUBLIC_SETTINGS, jsonResponse, mockApi } from './test/apiMock'

const CATEGORIES = [
  { id: 1, slug: 'coiffure-tresses', nameFr: 'Coiffure & tresses', nameEn: 'Hair & braids', icon: 'scissors' },
]

function aBusiness(overrides: Record<string, unknown> = {}) {
  return {
    id: 'b1',
    slug: 'salon-eclat',
    name: 'Salon Éclat',
    category: { slug: 'coiffure-tresses', nameFr: 'Coiffure & tresses', nameEn: 'Hair & braids' },
    area: 'Akwa',
    city: 'Douala',
    lat: 4.0481,
    lng: 9.7024,
    distanceKm: 1.2,
    nextSlotAt: new Date(Date.now() + 3_600_000).toISOString(),
    services: ['Tresses'],
    imageUrl: null,
    ...overrides,
  }
}

/** The whole app is rendered here, so every call it makes on load has to be answered. */
function stubApi(businesses: unknown[]) {
  const searchQueries: string[] = []
  vi.stubGlobal(
    'fetch',
    mockApi({
      '/api/settings/public': () => jsonResponse(200, DEFAULT_PUBLIC_SETTINGS),
      '/api/businesses/categories': () => jsonResponse(200, { categories: CATEGORIES }),
      '/api/me': () => jsonResponse(401, { error: { code: 'UNAUTHENTICATED' } }),
      '/api/search': (info) => {
        searchQueries.push(info.search)
        return jsonResponse(200, {
          total: businesses.length,
          nextCursor: null,
          appliedFilters: { q: null, city: null, area: null, category: null, availability: 'all', sort: 'proximity' },
          businesses,
        })
      },
    }),
  )
  return searchQueries
}

function renderApp() {
  return render(
    <ThemeProvider>
      <PublicSettingsProvider>
        <MemoryRouter>
          <App />
        </MemoryRouter>
      </PublicSettingsProvider>
    </ThemeProvider>,
  )
}

describe('App', () => {
  beforeEach(() => {
    localStorage.clear()
    stubApi([aBusiness()])
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('renders the landing page hero', () => {
    renderApp()
    expect(screen.getByPlaceholderText('Douala, Bonapriso…')).toBeInTheDocument()
  })

  // The cards used to be a hardcoded list with invented counts ("214 salons"); they are the
  // catalog the admin manages, linked to the search by slug.
  it('shows the categories of the catalog, linked to their search', async () => {
    renderApp()
    // A popular business in that category is a link carrying its name too.
    const links = await screen.findAllByRole('link', { name: /Coiffure & tresses/ })
    expect(links.some((link) => link.getAttribute('href') === '/recherche?categorie=coiffure-tresses')).toBe(true)
    expect(screen.queryByText(/214 salons/)).not.toBeInTheDocument()
  })

  it('dismisses the cookie banner on accept and remembers the choice', async () => {
    const user = userEvent.setup()
    renderApp()

    const acceptButton = screen.getByRole('button', { name: 'Accepter' })
    expect(acceptButton).toBeInTheDocument()
    await user.click(acceptButton)

    expect(screen.queryByRole('button', { name: 'Accepter' })).not.toBeInTheDocument()
    expect(localStorage.getItem('klnda:cookie-consent')).toBe('accepted')
  })

  it('toggles the theme and persists the choice', async () => {
    const user = userEvent.setup()
    renderApp()

    await user.click(screen.getAllByRole('button', { name: 'Theme' })[0])

    expect(document.documentElement.getAttribute('data-theme')).toBe('dark')
    expect(localStorage.getItem('klnda:theme')).toBe('dark')
  })

  it('carries the hero search bar terms into the search request', async () => {
    const user = userEvent.setup()
    const searchQueries = stubApi([aBusiness()])
    renderApp()

    await user.type(screen.getByPlaceholderText('Coiffure, tresses, manucure…'), 'tresses')
    await user.type(screen.getByPlaceholderText('Douala, Bonapriso…'), 'Akwa')
    await user.click(screen.getByRole('button', { name: 'Rechercher' }))

    // The search page is its own chunk now (App.tsx): it loads, then fetches, hence the margin.
    expect(await screen.findByText('1 entreprise trouvée', {}, { timeout: 5000 })).toBeInTheDocument()
    expect(screen.getByText('« tresses »')).toBeInTheDocument()
    expect(screen.getByDisplayValue('Akwa')).toBeInTheDocument()

    // What the landing page typed reached the API as q and city — the point of the navigation.
    await waitFor(() => {
      const last = new URLSearchParams(searchQueries.at(-1) ?? '')
      expect(last.get('q')).toBe('tresses')
      expect(last.get('city')).toBe('Akwa')
    })
  })
})

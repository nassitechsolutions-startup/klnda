import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import '../../i18n'
import { ThemeProvider } from '../../providers/ThemeProvider'
import { jsonResponse, mockApi, type MockRequest } from '../../test/apiMock'
import { SearchPage } from './SearchPage'

const CATEGORIES = [
  { id: 1, slug: 'coiffure-tresses', nameFr: 'Coiffure & tresses', nameEn: 'Hair & braids', icon: 'scissors' },
  { id: 2, slug: 'ongles', nameFr: 'Ongles', nameEn: 'Nails', icon: 'hand' },
  // An icon this frontend does not import, which the database is free to contain.
  { id: 3, slug: 'bien-etre-spa', nameFr: 'Bien-être & spa', nameEn: 'Wellness & spa', icon: 'not-a-lucide-icon' },
]

function aBusiness(overrides: Record<string, unknown> = {}) {
  return {
    id: 'b1',
    slug: 'salon-eclat',
    name: 'Salon Éclat',
    category: { slug: 'coiffure-tresses', nameFr: 'Coiffure & tresses', nameEn: 'Hair & braids' },
    area: 'Bonapriso',
    city: 'Douala',
    lat: 4.0281,
    lng: 9.7024,
    distanceKm: 1.2,
    nextSlotAt: new Date(Date.now() + 3_600_000).toISOString(),
    services: ['Tresses', 'Défrisage'],
    imageUrl: 'https://example.test/eclat.jpg',
    ...overrides,
  }
}

/** Records every /api/search query string so a test can assert what was actually asked. */
let searchQueries: string[] = []

function stubApi(searchHandler: (info: MockRequest) => Response) {
  const fetchMock = mockApi({
    '/api/businesses/categories': () => jsonResponse(200, { categories: CATEGORIES }),
    '/api/search': (info) => {
      searchQueries.push(info.search)
      return searchHandler(info)
    },
  })
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

function onePage(businesses: unknown[], nextCursor: string | null = null) {
  return jsonResponse(200, {
    total: businesses.length,
    nextCursor,
    appliedFilters: { q: null, city: 'Douala', area: null, category: null, availability: 'all', sort: 'proximity' },
    businesses,
  })
}

function renderSearchPage(initialEntry = '/recherche') {
  return render(
    <ThemeProvider>
      <MemoryRouter initialEntries={[initialEntry]}>
        <Routes>
          <Route path="/recherche" element={<SearchPage />} />
        </Routes>
      </MemoryRouter>
    </ThemeProvider>,
  )
}

/** The page debounces its requests, so every assertion on results waits for one to land. */
function lastQuery(): URLSearchParams {
  return new URLSearchParams(searchQueries.at(-1) ?? '')
}

describe('SearchPage', () => {
  beforeEach(() => {
    searchQueries = []
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('renders the businesses the API returned, with its own total', async () => {
    stubApi(() =>
      jsonResponse(200, {
        total: 42,
        nextCursor: null,
        appliedFilters: { q: null, city: 'Douala', area: null, category: null, availability: 'all', sort: 'proximity' },
        businesses: [aBusiness(), aBusiness({ id: 'b2', slug: 'bella-ongles', name: 'Bella Ongles' })],
      }),
    )
    renderSearchPage()

    // 42, not 2: the count is the server's total across all pages, not the rows fetched so far.
    expect(await screen.findByText('42 entreprises trouvées')).toBeInTheDocument()
    expect(screen.getByText('Salon Éclat')).toBeInTheDocument()
    expect(screen.getByText('Bella Ongles')).toBeInTheDocument()
  })

  // §11.1: the chips are the real catalog, so a category added or deactivated in the database
  // changes the filter without a deploy.
  it('builds the category chips from the catalog endpoint', async () => {
    stubApi(() => onePage([aBusiness()]))
    renderSearchPage()

    expect(await screen.findByRole('button', { name: 'Coiffure & tresses' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Ongles' })).toBeInTheDocument()
    // Rendered despite naming an icon the frontend does not import — a missing glyph is not a
    // reason to crash the filter bar.
    expect(screen.getByRole('button', { name: 'Bien-être & spa' })).toBeInTheDocument()
  })

  // The server filters; the page's job is to ask correctly. Asserting on the query string is what
  // catches a wrong parameter name or a label sent where a slug belongs.
  it('sends the category as a slug, not a label', async () => {
    const user = userEvent.setup()
    stubApi(() => onePage([aBusiness()]))
    renderSearchPage()

    await user.click(await screen.findByRole('button', { name: 'Ongles' }))

    await waitFor(() => expect(lastQuery().get('category')).toBe('ongles'))
  })

  // 'all' is the default chip and means no filter, not a category named "all" (§11.1).
  it('omits the category parameter entirely for "Tout"', async () => {
    stubApi(() => onePage([aBusiness()]))
    renderSearchPage()

    await waitFor(() => expect(searchQueries.length).toBeGreaterThan(0))
    expect(lastQuery().has('category')).toBe(false)
  })

  it('translates its own filter vocabulary into the API parameters', async () => {
    const user = userEvent.setup()
    stubApi(() => onePage([aBusiness()]))
    renderSearchPage()

    await waitFor(() => expect(searchQueries.length).toBeGreaterThan(0))
    // 'any' is the page's word; the API's is 'all'. 'prox' is the page's; the API's is 'proximity'.
    expect(lastQuery().get('availability')).toBe('all')
    expect(lastQuery().get('sort')).toBe('proximity')

    await user.click(screen.getByRole('button', { name: /Aujourd/ }))
    await waitFor(() => expect(lastQuery().get('availability')).toBe('today'))
  })

  it('pre-fills the category from a landing-page query param', async () => {
    stubApi(() => onePage([aBusiness()]))
    renderSearchPage('/recherche?categorie=ongles')

    await waitFor(() => expect(lastQuery().get('category')).toBe('ongles'))
    expect(screen.getByRole('button', { name: 'Ongles' }).className).toMatch(/border-rose-500/)
  })

  // The landing page has editorial category tiles that do not all correspond to a row, so a
  // parameter outside the catalog becomes a text query rather than matching nothing.
  it('falls back to a text query for a category outside the catalog', async () => {
    stubApi(() => onePage([aBusiness()]))
    renderSearchPage('/recherche?categorie=Tresses')

    await waitFor(() => expect(lastQuery().get('q')).toBe('Tresses'))
    expect(lastQuery().has('category')).toBe(false)
  })

  it('debounces typing into one request rather than one per keystroke', async () => {
    const user = userEvent.setup()
    stubApi(() => onePage([aBusiness()]))
    renderSearchPage()
    await waitFor(() => expect(searchQueries.length).toBeGreaterThan(0))
    const before = searchQueries.length

    await user.type(screen.getByPlaceholderText('Quel service ? (coiffure, tresses…)'), 'tresses')

    await waitFor(() => expect(lastQuery().get('q')).toBe('tresses'))
    // Seven keystrokes, well under seven extra requests.
    expect(searchQueries.length - before).toBeLessThan(4)
  })

  // Decision of 2026-12-08: the search covers the whole country unless the visitor names a city.
  it('searches the whole of Cameroon by default', async () => {
    stubApi(() => onePage([aBusiness()]))
    renderSearchPage()

    expect(await screen.findByText('Salon Éclat')).toBeInTheDocument()
    expect(lastQuery().has('city')).toBe(false)
    expect(screen.getByLabelText('Ville ou quartier')).toHaveValue('')
    expect(screen.getByPlaceholderText('Tout le Cameroun')).toBeInTheDocument()
  })

  it('offers no widening when the search already covers the whole country', async () => {
    stubApi(() => onePage([]))
    renderSearchPage()

    expect(await screen.findByText('Aucune entreprise ne correspond.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Élargir à tout le Cameroun' })).not.toBeInTheDocument()
  })

  it('filters on a city the visitor names', async () => {
    const user = userEvent.setup()
    stubApi(() => onePage([aBusiness()]))
    renderSearchPage()
    await screen.findByText('Salon Éclat')

    await user.type(screen.getByLabelText('Ville ou quartier'), 'Yaoundé')

    await waitFor(() => expect(lastQuery().get('city')).toBe('Yaoundé'))
  })

  it('shows the empty state when the API returns nothing, and widening drops the city', async () => {
    const user = userEvent.setup()
    stubApi((info) => (info.search.includes('city=') ? onePage([]) : onePage([aBusiness()])))
    renderSearchPage('/recherche?city=Douala')

    expect(await screen.findByText('Aucune entreprise ne correspond.')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Élargir à tout le Cameroun' }))

    // "Élargir à tout le Cameroun" removes the city filter; it does not send "Cameroun" as a city
    // the server would look for in businesses.city.
    await waitFor(() => expect(lastQuery().has('city')).toBe(false))
    expect(await screen.findByText('Salon Éclat')).toBeInTheDocument()
  })

  it('removes an active filter chip when its remove button is clicked', async () => {
    const user = userEvent.setup()
    stubApi(() => onePage([aBusiness()]))
    renderSearchPage()

    await user.click(await screen.findByRole('button', { name: 'Ongles' }))
    await waitFor(() => expect(lastQuery().get('category')).toBe('ongles'))

    await user.click(screen.getByRole('button', { name: 'Retirer le filtre : Ongles' }))
    await waitFor(() => expect(lastQuery().has('category')).toBe(false))
  })

  // Pagination follows the server's cursor, never a local count compared against a total.
  it('appends the next page and stops when the cursor runs out', async () => {
    const user = userEvent.setup()
    stubApi((info) =>
      new URLSearchParams(info.search).get('cursor') === 'c2'
        ? jsonResponse(200, {
            total: 2,
            nextCursor: null,
            appliedFilters: { q: null, city: 'Douala', area: null, category: null, availability: 'all', sort: 'proximity' },
            businesses: [aBusiness({ id: 'b2', slug: 'bella-ongles', name: 'Bella Ongles' })],
          })
        : jsonResponse(200, {
            total: 2,
            nextCursor: 'c2',
            appliedFilters: { q: null, city: 'Douala', area: null, category: null, availability: 'all', sort: 'proximity' },
            businesses: [aBusiness()],
          }),
    )
    renderSearchPage()

    expect(await screen.findByText('Salon Éclat')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /Charger plus/ }))

    // Appended, not replaced.
    expect(await screen.findByText('Bella Ongles')).toBeInTheDocument()
    expect(screen.getByText('Salon Éclat')).toBeInTheDocument()
    expect(await screen.findByText('Fin des résultats')).toBeInTheDocument()
  })

  // A business with no bookable slot in the horizon the server looked at, and no banner or logo
  // yet. Neither is a reason to render an invented date or a broken image.
  it('handles a business with no slot, no image and no distance', async () => {
    stubApi(() => onePage([aBusiness({ nextSlotAt: null, imageUrl: null, distanceKm: null })]))
    renderSearchPage()

    expect(await screen.findByText('Aucun créneau proche')).toBeInTheDocument()
    expect(screen.queryByRole('img', { name: 'Salon Éclat' })).not.toBeInTheDocument()
    expect(screen.queryByText(/km/)).not.toBeInTheDocument()
  })

  // An empty list with no explanation reads as "nothing matches", which is a different statement
  // from "we could not ask".
  it('says the search failed rather than showing an empty result', async () => {
    stubApi(() => jsonResponse(500, { error: { code: 'INTERNAL_ERROR' } }))
    renderSearchPage()

    expect(await screen.findByRole('alert')).toHaveTextContent("La recherche n'a pas abouti")
    expect(screen.queryByText('Aucune entreprise ne correspond.')).not.toBeInTheDocument()
  })

  // The results come from a different call, so they must survive a failed catalog read.
  it('still searches when the category catalog cannot be read', async () => {
    vi.stubGlobal(
      'fetch',
      mockApi({
        '/api/businesses/categories': () => jsonResponse(500, { error: { code: 'INTERNAL_ERROR' } }),
        '/api/search': (info) => {
          searchQueries.push(info.search)
          return onePage([aBusiness()])
        },
      }),
    )
    renderSearchPage()

    expect(await screen.findByText('Salon Éclat')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Tout' })).toBeInTheDocument()
  })
})

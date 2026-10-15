import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter } from 'react-router-dom'
import '../../i18n'
import { PublicSettingsProvider } from '../../providers/PublicSettingsProvider'
import { ThemeProvider } from '../../providers/ThemeProvider'
import { DEFAULT_PUBLIC_SETTINGS, jsonResponse, mockApi } from '../../test/apiMock'
import { BusinessesPage } from './BusinessesPage'

function renderPage() {
  return render(
    <ThemeProvider>
      <PublicSettingsProvider>
        <MemoryRouter initialEntries={['/entreprises']}>
          <BusinessesPage />
        </MemoryRouter>
      </PublicSettingsProvider>
    </ThemeProvider>,
  )
}

function stubSettings(overrides: Partial<typeof DEFAULT_PUBLIC_SETTINGS> = {}) {
  vi.stubGlobal('fetch', mockApi({ '/api/settings/public': () => jsonResponse(200, { ...DEFAULT_PUBLIC_SETTINGS, ...overrides }) }))
}

describe('BusinessesPage', () => {
  beforeEach(() => {
    localStorage.clear()
    stubSettings()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('renders the hero headline and dashboard mock', () => {
    renderPage()
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Votre planning, en pilote automatique.')
    expect(screen.getByText('Aïcha N.')).toBeInTheDocument()
  })

  it('shows the prices the settings row returned, with yearly selected and its saving', async () => {
    stubSettings({ pricing: { monthlyXaf: 12000, yearlyXaf: 120000, yearlyDiscountPct: 17 } })
    renderPage()

    expect(screen.getByRole('radio', { name: /Annuel/ })).toHaveAttribute('aria-checked', 'true')
    expect(await screen.findByText('12 000 FCFA')).toBeInTheDocument()
    expect(screen.getByText('120 000 FCFA')).toBeInTheDocument()
    // Derived from the two prices, not a stored field: twelve months minus the yearly price.
    expect(screen.getByText('Soit 24 000 FCFA économisés')).toBeInTheDocument()
    // The badge is the admin's own free-text percentage (§10.4), never recomputed from the prices.
    expect(screen.getByText('−17%')).toBeInTheDocument()
  })

  // An admin changing the price must change the page, which is the whole reason it is read at
  // load instead of compiled in.
  it('follows a price the admin changed', async () => {
    stubSettings({ pricing: { monthlyXaf: 9500, yearlyXaf: 95000, yearlyDiscountPct: 20 } })
    renderPage()

    expect(await screen.findByText('9 500 FCFA')).toBeInTheDocument()
    expect(screen.getByText('−20%')).toBeInTheDocument()
    expect(screen.getByText('Soit 19 000 FCFA économisés')).toBeInTheDocument()
  })

  // §10.2/§10.4: the trial is a length *and* a unit. Rendering two weeks as "14 jours" would state
  // a different promise from the one the admin wrote.
  it('renders the trial in the unit the admin chose', async () => {
    stubSettings({ trial: { length: 2, unit: 'weeks' } })
    renderPage()

    expect(await screen.findByText('Essai gratuit de 2 semaines')).toBeInTheDocument()
  })

  it('renders a singular trial unit correctly', async () => {
    stubSettings({ trial: { length: 1, unit: 'months' } })
    renderPage()

    expect(await screen.findByText('Essai gratuit de 1 mois')).toBeInTheDocument()
  })

  // A stale price on the page a professional decides from is worse than no price, so a failed read
  // must not fall back to a plausible number.
  it('says the pricing is unavailable rather than inventing one', async () => {
    vi.stubGlobal('fetch', mockApi({ '/api/settings/public': () => jsonResponse(500, { error: { code: 'INTERNAL_ERROR' } }) }))
    renderPage()

    await waitFor(() => expect(screen.getAllByText(/Tarifs indisponibles pour le moment/).length).toBeGreaterThan(0))
    expect(screen.queryByText(/FCFA/)).not.toBeInTheDocument()
  })

  it('switches the selected plan when the monthly card is clicked', async () => {
    const user = userEvent.setup()
    renderPage()

    const monthlyCard = screen.getByRole('radio', { name: /^Mensuel/ })
    expect(monthlyCard).toHaveAttribute('aria-checked', 'false')

    await user.click(monthlyCard)
    expect(monthlyCard).toHaveAttribute('aria-checked', 'true')
    expect(screen.getByRole('radio', { name: /Annuel/ })).toHaveAttribute('aria-checked', 'false')
  })

  it('renders all three "why klnda" argument cards', () => {
    renderPage()
    expect(screen.getByText('Gestion du planning')).toBeInTheDocument()
    expect(screen.getByText('Moins de no-shows')).toBeInTheDocument()
    expect(screen.getByText('Plus de visibilité')).toBeInTheDocument()
  })
})

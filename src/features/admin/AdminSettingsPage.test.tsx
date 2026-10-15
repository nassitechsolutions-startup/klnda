import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import '../../i18n'
import { SessionProvider } from '../../providers/SessionProvider'
import { ThemeProvider } from '../../providers/ThemeProvider'
import { AdminSettingsPage } from './AdminSettingsPage'
import type { AdminSettings } from './lib/adminSettingsApi'

type RequestInfo_ = { method: string; body: unknown }
type RouteHandler = (info: RequestInfo_) => Response

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}

function mockApi(handlers: Record<string, RouteHandler>) {
  return vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(typeof input === 'string' ? input : input.toString())
    const handler = handlers[url.pathname]
    if (!handler) throw new Error(`Unhandled request in test: ${url.pathname}`)
    const body: unknown = init?.body ? JSON.parse(init.body as string) : undefined
    return handler({ method: init?.method ?? 'GET', body })
  })
}

const ADMIN = { id: 'a1', role: 'admin', fullName: 'Arnaud Ngassa', email: 'arnaud@klnda.cm', phoneVerifiedAt: null }

const SETTINGS: AdminSettings = {
  priceMonthlyXaf: 12000,
  priceYearlyXaf: 120000,
  yearlyDiscountPct: 17,
  trialLength: 14,
  trialUnit: 'days',
  contactPhone: '+237 6 55 41 20 08',
  contactEmail: 'bonjour@klnda.cm',
  contactAddress: 'Rue Njo-Njo, Bonapriso, Douala',
  platformStatus: 'normal',
  maintenanceMessage: null,
  maintenanceEta: null,
}

function defaultHandlers(overrides: Record<string, RouteHandler> = {}): Record<string, RouteHandler> {
  return {
    '/api/me': () => jsonResponse(200, ADMIN),
    '/api/admin/settings': (info) =>
      info.method === 'PUT' ? jsonResponse(200, { ...SETTINGS, ...(info.body as object) }) : jsonResponse(200, SETTINGS),
    ...overrides,
  }
}

function renderPage() {
  return render(
    <ThemeProvider>
      <SessionProvider>
        <MemoryRouter initialEntries={['/admin/parametres']}>
          <Routes>
            <Route path="/admin/parametres" element={<AdminSettingsPage />} />
            <Route path="/connexion" element={<p>login screen</p>} />
          </Routes>
        </MemoryRouter>
      </SessionProvider>
    </ThemeProvider>,
  )
}

describe('AdminSettingsPage', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', mockApi(defaultHandlers()))
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('loads the three pricing fields, the trial and the public contact details', async () => {
    renderPage()

    expect(await screen.findByLabelText('Prix mensuel')).toHaveValue('12000')
    expect(screen.getByLabelText('Prix annuel')).toHaveValue('120000')
    expect(screen.getByLabelText('Réduction annuelle')).toHaveValue('17')
    expect(screen.getByLabelText('Durée')).toHaveValue('14')
    expect(screen.getByLabelText('Téléphone')).toHaveValue('+237 6 55 41 20 08')
    expect(screen.getByLabelText('E-mail')).toHaveValue('bonjour@klnda.cm')
  })

  describe('the displayed discount is a free field (§10.4)', () => {
    // The spec is explicit: never recalculate the badge from the prices, never prevent the two
    // from diverging, only show the real gap beside it. All three halves are asserted here.
    it('shows the real saving next to the discount the admin set', async () => {
      renderPage()

      expect(await screen.findByText(/L'annuel économise 24 000 FCFA sur douze mois, soit 17 % — la réduction affichée est de 17 %\./)).toBeInTheDocument()
    })

    it('lets the badge disagree with the arithmetic and reports both figures', async () => {
      const user = userEvent.setup()
      renderPage()
      const discount = await screen.findByLabelText('Réduction annuelle')

      await user.clear(discount)
      await user.type(discount, '40')

      expect(screen.getByText(/soit 17 % — la réduction affichée est de 40 %\./)).toBeInTheDocument()
      expect(discount).toHaveValue('40')
    })

    it('does not rewrite the badge when a price changes', async () => {
      const user = userEvent.setup()
      renderPage()
      const yearly = await screen.findByLabelText('Prix annuel')

      await user.clear(yearly)
      await user.type(yearly, '60000')

      // The real saving moves, the displayed discount does not.
      expect(screen.getByText(/soit 58 % — la réduction affichée est de 17 %\./)).toBeInTheDocument()
      expect(screen.getByLabelText('Réduction annuelle')).toHaveValue('17')
    })
  })

  describe('trial period', () => {
    it('describes the trial in a sentence that follows the fields', async () => {
      const user = userEvent.setup()
      renderPage()
      const length = await screen.findByLabelText('Durée')

      await user.clear(length)
      await user.type(length, '30')

      expect(screen.getByText(/Les nouvelles entreprises disposent de 30 jours d'essai gratuit/)).toBeInTheDocument()
    })

    // The trial_unit enum has three values (§5.1), so all three are offered.
    it('offers the three units of the schema enum', async () => {
      const user = userEvent.setup()
      renderPage()
      await screen.findByLabelText('Durée')

      expect(screen.getByRole('button', { name: 'Jours' })).toHaveAttribute('aria-pressed', 'true')
      await user.click(screen.getByRole('button', { name: 'Mois' }))

      expect(screen.getByRole('button', { name: 'Mois' })).toHaveAttribute('aria-pressed', 'true')
      expect(screen.getByText(/30 mois d'essai gratuit|14 mois d'essai gratuit/)).toBeInTheDocument()
    })
  })

  describe('platform status', () => {
    it('starts on Normal and reports the site as online', async () => {
      renderPage()

      expect(await screen.findByText('Site en ligne')).toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Normal' })).toHaveAttribute('aria-pressed', 'true')
    })

    it('switches to maintenance and previews what a visitor would see', async () => {
      const user = userEvent.setup()
      renderPage()
      await screen.findByText('Site en ligne')

      await user.click(screen.getByRole('button', { name: 'Maintenance' }))

      expect(screen.getByText('Site en maintenance')).toBeInTheDocument()
      expect(screen.getByText('Maintenance en cours')).toBeInTheDocument()
      expect(screen.getByText('Nous revenons très vite.')).toBeInTheDocument()
    })

    // An admin who switches maintenance on without writing anything must not leave visitors with
    // a bare title, so the preview falls back to the §13.4 default — the same string the real
    // page uses.
    it('previews the spec default message until the admin writes one', async () => {
      const user = userEvent.setup()
      renderPage()
      await screen.findByText('Site en ligne')

      const preview = () => within(screen.getByRole('group', { name: 'Aperçu de la page publique' }))
      expect(preview().getByText(/Vos rendez-vous déjà confirmés sont conservés/)).toBeInTheDocument()

      await user.type(screen.getByLabelText('Message affiché aux visiteurs'), 'Migration de la base.')

      expect(preview().getByText('Migration de la base.')).toBeInTheDocument()
      expect(preview().queryByText(/Vos rendez-vous déjà confirmés sont conservés/)).not.toBeInTheDocument()
    })

    it('shows the return time in the preview once set', async () => {
      const user = userEvent.setup()
      renderPage()
      await screen.findByText('Site en ligne')

      await user.type(screen.getByLabelText('Retour prévu'), "aujourd'hui 22:00")

      expect(screen.getByText(/Retour prévu aujourd'hui 22:00/)).toBeInTheDocument()
    })
  })

  describe('saving', () => {
    // Everything here goes live on the public side the moment it is saved (§10.4). A half-typed
    // price must never be what a visitor sees, so edits stay in a draft until Enregistrer.
    it('sends nothing while editing and only on Enregistrer', async () => {
      const user = userEvent.setup()
      const fetchMock = mockApi(defaultHandlers())
      vi.stubGlobal('fetch', fetchMock)
      renderPage()
      const monthly = await screen.findByLabelText('Prix mensuel')

      await user.clear(monthly)
      await user.type(monthly, '15000')
      expect(fetchMock.mock.calls.some((call) => (call[1] as RequestInit | undefined)?.method === 'PUT')).toBe(false)

      await user.click(screen.getByRole('button', { name: 'Enregistrer les paramètres' }))

      expect(await screen.findByText('Paramètres enregistrés.')).toBeInTheDocument()
      const put = fetchMock.mock.calls.find((call) => (call[1] as RequestInit | undefined)?.method === 'PUT')
      expect(put).toBeDefined()
      expect(JSON.parse((put![1] as RequestInit).body as string)).toMatchObject({ priceMonthlyXaf: 15000 })
    })

    it('keeps both buttons inert until something actually changed', async () => {
      renderPage()
      await screen.findByLabelText('Prix mensuel')

      expect(screen.getByRole('button', { name: 'Enregistrer les paramètres' })).toBeDisabled()
      expect(screen.getByRole('button', { name: 'Annuler les modifications' })).toBeDisabled()
      expect(screen.queryByText('Modifications non enregistrées.')).not.toBeInTheDocument()
    })

    it('restores the saved values on Annuler', async () => {
      const user = userEvent.setup()
      renderPage()
      const monthly = await screen.findByLabelText('Prix mensuel')

      await user.clear(monthly)
      await user.type(monthly, '99000')
      expect(screen.getByText('Modifications non enregistrées.')).toBeInTheDocument()

      await user.click(screen.getByRole('button', { name: 'Annuler les modifications' }))

      expect(screen.getByLabelText('Prix mensuel')).toHaveValue('12000')
      expect(screen.queryByText('Modifications non enregistrées.')).not.toBeInTheDocument()
    })

    it('keeps the draft when the save fails', async () => {
      const user = userEvent.setup()
      vi.stubGlobal(
        'fetch',
        mockApi(
          defaultHandlers({
            '/api/admin/settings': (info) =>
              info.method === 'PUT' ? jsonResponse(500, { error: { code: 'INTERNAL_ERROR' } }) : jsonResponse(200, SETTINGS),
          }),
        ),
      )
      renderPage()
      const monthly = await screen.findByLabelText('Prix mensuel')

      await user.clear(monthly)
      await user.type(monthly, '15000')
      await user.click(screen.getByRole('button', { name: 'Enregistrer les paramètres' }))

      // A distinct message from the load error, and the draft survives so the admin does not
      // have to retype what they just entered.
      expect(await screen.findByText('Enregistrement impossible.')).toBeInTheDocument()
      expect(screen.getByLabelText('Prix mensuel')).toHaveValue('15000')
    })
  })

  describe('access control', () => {
    it('sends a signed-out visitor to the login screen', async () => {
      vi.stubGlobal('fetch', mockApi({ '/api/me': () => jsonResponse(401, { error: { code: 'UNAUTHENTICATED' } }) }))
      renderPage()

      expect(await screen.findByText('login screen')).toBeInTheDocument()
    })

    it('refuses a non-admin account', async () => {
      vi.stubGlobal('fetch', mockApi({ '/api/me': () => jsonResponse(200, { ...ADMIN, role: 'business_owner' }) }))
      renderPage()

      expect(await screen.findByText(/réservée aux comptes administrateurs/)).toBeInTheDocument()
    })
  })

  it('shows the error state when the settings cannot be loaded', async () => {
    vi.stubGlobal(
      'fetch',
      mockApi(defaultHandlers({ '/api/admin/settings': () => jsonResponse(500, { error: { code: 'INTERNAL_ERROR' } }) })),
    )
    renderPage()

    await waitFor(() => expect(screen.getByText(/Une erreur est survenue/)).toBeInTheDocument())
  })
})

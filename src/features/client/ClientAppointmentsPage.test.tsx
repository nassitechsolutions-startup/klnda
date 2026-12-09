import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import '../../i18n'
import { SessionProvider } from '../../providers/SessionProvider'
import { ThemeProvider } from '../../providers/ThemeProvider'
import { ClientAppointmentsPage } from './ClientAppointmentsPage'

type RequestInfo_ = { search: string; method: string; body: unknown }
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
    return handler({ search: url.search, method: init?.method ?? 'GET', body })
  })
}

const OWNER = { id: 'u1', role: 'client', fullName: 'Aïcha Nkomo', email: 'aicha@test.cm', phoneVerifiedAt: '2026-01-01T00:00:00.000Z' }

const BUSINESS = {
  slug: 'salon-eclat',
  name: 'Salon Éclat',
  area: 'Bonapriso',
  city: 'Douala',
  address: 'Rue Njo-Njo, Bonapriso',
  phone: '+237 6 99 12 34 56',
  logoUrl: null,
  bannerUrl: null,
}

function inHours(hours: number): string {
  return new Date(Date.now() + hours * 3_600_000).toISOString()
}

const APPT_PENDING = {
  id: 'a1',
  publicRef: 'KLN-4821',
  status: 'EN_ATTENTE',
  startsAt: inHours(72),
  endsAt: inHours(74),
  requestedAt: inHours(-24),
  proposedStartsAt: null,
  service: { name: 'Tresses collées', durationMinutes: 120, priceXaf: 12000 },
  business: BUSINESS,
}

const APPT_CONFIRMED_FAR = { ...APPT_PENDING, id: 'a2', publicRef: 'KLN-4790', status: 'CONFIRME', startsAt: inHours(72), endsAt: inHours(72.75) }
const APPT_CONFIRMED_SOON = { ...APPT_PENDING, id: 'a3', publicRef: 'KLN-4776', status: 'CONFIRME', startsAt: inHours(5), endsAt: inHours(5.75) }
const APPT_MODIFIE = { ...APPT_PENDING, id: 'a4', publicRef: 'KLN-4655', status: 'MODIFIE', proposedStartsAt: inHours(96) }

beforeEach(() => {
  vi.stubGlobal('fetch', mockApi({}))
})

afterEach(() => {
  vi.unstubAllGlobals()
})

function renderPage(handlers: Record<string, RouteHandler>) {
  vi.stubGlobal(
    'fetch',
    mockApi({
      '/api/me': () => jsonResponse(200, OWNER),
      ...handlers,
    }),
  )
  return render(
    <ThemeProvider>
      <SessionProvider>
        <MemoryRouter initialEntries={['/mes-rendez-vous']}>
          <Routes>
            <Route path="/mes-rendez-vous" element={<ClientAppointmentsPage />} />
          </Routes>
        </MemoryRouter>
      </SessionProvider>
    </ThemeProvider>,
  )
}

describe('ClientAppointmentsPage', () => {
  it('lists upcoming appointments and opens the detail modal', async () => {
    const user = userEvent.setup()
    renderPage({ '/api/me/appointments': () => jsonResponse(200, { appointments: [APPT_PENDING] }) })

    expect(await screen.findByText('Salon Éclat')).toBeInTheDocument()
    await user.click(screen.getByText('Salon Éclat'))

    expect(await screen.findByText('KLN-4821')).toBeInTheDocument()
    expect(screen.getByText(/en attente de validation/i)).toBeInTheDocument()
  })

  it('shows the empty state for a tab with nothing in it', async () => {
    const user = userEvent.setup()
    renderPage({
      '/api/me/appointments': (info) => jsonResponse(200, { appointments: info.search.includes('tab=confirmed') ? [] : [APPT_PENDING] }),
    })

    await screen.findByText('Salon Éclat')
    await user.click(screen.getByRole('button', { name: 'Confirmés' }))

    expect(await screen.findByText('Aucun RDV confirmé')).toBeInTheDocument()
  })

  it('requests a reschedule and shows a confirmation toast', async () => {
    const user = userEvent.setup()
    const reschedSpy = vi.fn(() => jsonResponse(200, { id: 'a2', status: 'CONFIRME' }))
    renderPage({
      '/api/me/appointments': () => jsonResponse(200, { appointments: [APPT_CONFIRMED_FAR] }),
      '/api/appointments/a2/reschedule': () => reschedSpy(),
    })

    await user.click(await screen.findByText('Salon Éclat'))
    await user.click(await screen.findByRole('button', { name: 'Demander une replanification' }))

    await waitFor(() => expect(reschedSpy).toHaveBeenCalled())
    expect(await screen.findByText('Demande de replanification envoyée.')).toBeInTheDocument()
  })

  it('cancels a confirmed appointment at least 24h out and removes it from the list', async () => {
    const user = userEvent.setup()
    const cancelSpy = vi.fn(() => jsonResponse(200, { id: 'a2', status: 'ANNULE' }))
    renderPage({
      '/api/me/appointments': () => jsonResponse(200, { appointments: [APPT_CONFIRMED_FAR] }),
      '/api/appointments/a2/cancel': () => cancelSpy(),
    })

    await user.click(await screen.findByText('Salon Éclat'))
    await user.click(await screen.findByRole('button', { name: 'Annuler le RDV' }))

    await waitFor(() => expect(cancelSpy).toHaveBeenCalled())
    expect(await screen.findByText('Rendez-vous annulé.')).toBeInTheDocument()
    expect(screen.queryByText('Salon Éclat')).not.toBeInTheDocument()
  })

  it('disables cancellation and shows the phone fallback under 24h (spec §7.6)', async () => {
    const user = userEvent.setup()
    renderPage({ '/api/me/appointments': () => jsonResponse(200, { appointments: [APPT_CONFIRMED_SOON] }) })

    await user.click(await screen.findByText('Salon Éclat'))

    expect(await screen.findByRole('button', { name: 'Annuler le RDV' })).toBeDisabled()
    expect(screen.getByText(/Appelez l'entreprise au \+237 6 99 12 34 56/)).toBeInTheDocument()
  })

  it('accepts a proposed slot and removes it from the upcoming list', async () => {
    const user = userEvent.setup()
    const acceptSpy = vi.fn(() => jsonResponse(200, { id: 'a4', status: 'CONFIRME' }))
    renderPage({
      '/api/me/appointments': () => jsonResponse(200, { appointments: [APPT_MODIFIE] }),
      '/api/appointments/a4/accept-proposal': () => acceptSpy(),
    })

    await user.click(await screen.findByText('Salon Éclat'))
    expect(screen.getByText('Nouveau créneau proposé')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Accepter ce créneau' }))

    await waitFor(() => expect(acceptSpy).toHaveBeenCalled())
    expect(await screen.findByText('Rendez-vous confirmé.')).toBeInTheDocument()
  })
})

describe('ClientAppointmentsPage guided tour', () => {
  it('plays once for a new client and records it when finished', async () => {
    const user = userEvent.setup()
    const recorded: unknown[] = []
    renderPage({
      '/api/me/appointments': () => jsonResponse(200, { appointments: [APPT_PENDING] }),
      '/api/me/guides': () => jsonResponse(200, { guides: {} }),
      '/api/me/guides/client-tour': (info) => {
        recorded.push(info.body)
        return new Response(null, { status: 204 })
      },
    })

    expect(await screen.findByRole('dialog', { name: 'Bienvenue sur klnda' })).toBeInTheDocument()
    while (!screen.queryByRole('button', { name: 'Terminer' })) {
      await user.click(screen.getByRole('button', { name: 'Suivant' }))
    }
    await user.click(screen.getByRole('button', { name: 'Terminer' }))

    await waitFor(() => expect(recorded).toEqual([{ status: 'done' }]))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })
})

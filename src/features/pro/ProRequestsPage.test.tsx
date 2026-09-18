import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import '../../i18n'
import { SessionProvider } from '../../providers/SessionProvider'
import { ThemeProvider } from '../../providers/ThemeProvider'
import { ProRequestsPage } from './ProRequestsPage'

type RouteHandler = (body: unknown) => Response

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}

function mockApi(handlers: Record<string, RouteHandler>) {
  return vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input.toString()
    const path = new URL(url).pathname
    const handler = handlers[path]
    if (!handler) throw new Error(`Unhandled request in test: ${path}`)
    const body: unknown = init?.body ? JSON.parse(init.body as string) : undefined
    return handler(body)
  })
}

const OWNER = { id: 'u1', role: 'business_owner', fullName: 'Chantal Mballa', email: 'contact@saloneclat.cm', phoneVerifiedAt: null }

const PENDING_REQUEST = {
  id: 'appt-1',
  publicRef: 'KLN-1000',
  status: 'EN_ATTENTE',
  startsAt: '2026-08-15T13:00:00.000Z',
  endsAt: '2026-08-15T15:00:00.000Z',
  requestedAt: new Date().toISOString(),
  decidedAt: null,
  declineReason: null,
  proposedStartsAt: null,
  service: { name: 'Tresses collées', durationMinutes: 120, priceXaf: 12000, bufferMinutes: 10 },
  client: { name: 'Marie Kamdem', phone: '+237677451209' },
}

beforeEach(() => {
  vi.stubGlobal('fetch', mockApi({}))
})

afterEach(() => {
  vi.unstubAllGlobals()
})

function renderPage(handlers: Record<string, RouteHandler>) {
  vi.stubGlobal('fetch', mockApi({ '/api/me': () => jsonResponse(200, OWNER), ...handlers }))
  return render(
    <ThemeProvider>
      <SessionProvider>
        <MemoryRouter initialEntries={['/pro']}>
          <Routes>
            <Route path="/pro" element={<ProRequestsPage />} />
            <Route path="/connexion" element={<div>Écran de connexion</div>} />
          </Routes>
        </MemoryRouter>
      </SessionProvider>
    </ThemeProvider>,
  )
}

describe('ProRequestsPage', () => {
  it('redirects to login when there is no session', async () => {
    vi.stubGlobal('fetch', mockApi({ '/api/me': () => jsonResponse(401, { error: { code: 'UNAUTHENTICATED' } }) }))
    render(
      <ThemeProvider>
        <SessionProvider>
          <MemoryRouter initialEntries={['/pro']}>
            <Routes>
              <Route path="/pro" element={<ProRequestsPage />} />
              <Route path="/connexion" element={<div>Écran de connexion</div>} />
            </Routes>
          </MemoryRouter>
        </SessionProvider>
      </ThemeProvider>,
    )
    expect(await screen.findByText('Écran de connexion')).toBeInTheDocument()
  })

  it('shows an unauthorized message for a client account', async () => {
    vi.stubGlobal(
      'fetch',
      mockApi({ '/api/me': () => jsonResponse(200, { id: 'c1', role: 'client', fullName: 'Aïcha Nkomo', email: 'a@klnda.cm', phoneVerifiedAt: null }) }),
    )
    render(
      <ThemeProvider>
        <SessionProvider>
          <MemoryRouter initialEntries={['/pro']}>
            <Routes>
              <Route path="/pro" element={<ProRequestsPage />} />
            </Routes>
          </MemoryRouter>
        </SessionProvider>
      </ThemeProvider>,
    )
    expect(await screen.findByText('Cette page est réservée aux comptes professionnels.')).toBeInTheDocument()
  })

  it('lists pending requests and confirms one', async () => {
    const user = userEvent.setup()
    const confirmSpy = vi.fn(() => jsonResponse(200, { id: 'appt-1', status: 'CONFIRME' }))
    renderPage({
      '/api/pro/requests': () => jsonResponse(200, { appointments: [PENDING_REQUEST] }),
      '/api/pro/appointments/appt-1/confirm': confirmSpy,
    })

    expect(await screen.findByText('Marie Kamdem')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Confirmer' }))

    await waitFor(() => expect(confirmSpy).toHaveBeenCalled())
    expect(await screen.findByText('Demande confirmée.')).toBeInTheDocument()
    expect(screen.queryByText('Marie Kamdem')).not.toBeInTheDocument()
  })

  it('requires a reason to decline a request', async () => {
    const user = userEvent.setup()
    renderPage({
      '/api/pro/requests': () => jsonResponse(200, { appointments: [PENDING_REQUEST] }),
    })

    await screen.findByText('Marie Kamdem')
    await user.click(screen.getByRole('button', { name: 'Refuser' }))
    await user.click(screen.getByRole('button', { name: 'Refuser', exact: true }))

    expect(await screen.findByText("Le motif est obligatoire — il est envoyé au client.")).toBeInTheDocument()
  })

  it('declines a request with a preset reason', async () => {
    const user = userEvent.setup()
    const declineSpy = vi.fn(() => jsonResponse(200, { id: 'appt-1', status: 'REFUSE' }))
    renderPage({
      '/api/pro/requests': () => jsonResponse(200, { appointments: [PENDING_REQUEST] }),
      '/api/pro/appointments/appt-1/decline': declineSpy,
    })

    await screen.findByText('Marie Kamdem')
    await user.click(screen.getByRole('button', { name: 'Refuser' }))
    await user.click(screen.getByRole('button', { name: 'Créneau déjà pris' }))
    await user.click(screen.getByRole('button', { name: 'Refuser', exact: true }))

    await waitFor(() => expect(declineSpy).toHaveBeenCalledWith({ reason: 'Créneau déjà pris' }))
    expect(await screen.findByText('Demande refusée.')).toBeInTheDocument()
  })

  it('shows the empty state when there are no pending requests', async () => {
    renderPage({ '/api/pro/requests': () => jsonResponse(200, { appointments: [] }) })
    expect(await screen.findByText('Aucune demande en attente')).toBeInTheDocument()
  })
})

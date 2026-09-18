import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import '../../i18n'
import { SessionProvider } from '../../providers/SessionProvider'
import { ThemeProvider } from '../../providers/ThemeProvider'
import { ProServicesPage } from './ProServicesPage'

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

const SERVICE = { id: 'svc-1', name: 'Coupe', description: null, durationMinutes: 30, priceXaf: 5000, bookingCount: 12 }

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
        <MemoryRouter initialEntries={['/pro/services']}>
          <Routes>
            <Route path="/pro/services" element={<ProServicesPage />} />
          </Routes>
        </MemoryRouter>
      </SessionProvider>
    </ThemeProvider>,
  )
}

describe('ProServicesPage', () => {
  it('lists existing services', async () => {
    renderPage({ '/api/pro/services': () => jsonResponse(200, { services: [SERVICE] }) })
    expect(await screen.findByText('Coupe')).toBeInTheDocument()
    expect(screen.getByText('12 réservations')).toBeInTheDocument()
  })

  it('shows the empty state and adds a service', async () => {
    const user = userEvent.setup()
    let listCalls = 0
    const createSpy = vi.fn(() => jsonResponse(201, { id: 'svc-2' }))
    renderPage({
      '/api/pro/services': (body) => {
        listCalls += 1
        if (body) return createSpy() // POST (has a body) creates the service
        return listCalls === 1 ? jsonResponse(200, { services: [] }) : jsonResponse(200, { services: [SERVICE] })
      },
    })

    expect(await screen.findByText('Aucun service créé')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Ajouter un service' }))
    await user.type(screen.getByLabelText('Nom du service'), 'Tresses collées')
    await user.click(screen.getByRole('button', { name: 'Enregistrer' }))

    await waitFor(() => expect(createSpy).toHaveBeenCalled())
    expect(await screen.findByText('Service ajouté.')).toBeInTheDocument()
  })

  it('requires a name to create a service', async () => {
    const user = userEvent.setup()
    renderPage({ '/api/pro/services': () => jsonResponse(200, { services: [SERVICE] }) })

    await screen.findByText('Coupe')
    await user.click(screen.getByRole('button', { name: 'Ajouter un service' }))
    await user.click(screen.getByRole('button', { name: 'Enregistrer' }))

    expect(await screen.findByText('Donnez un nom au service.')).toBeInTheDocument()
  })

  it('deletes a service', async () => {
    const user = userEvent.setup()
    const deleteSpy = vi.fn(() => new Response(null, { status: 204 }))
    renderPage({
      '/api/pro/services': () => jsonResponse(200, { services: [SERVICE] }),
      '/api/pro/services/svc-1': deleteSpy,
    })

    await screen.findByText('Coupe')
    await user.click(screen.getByRole('button', { name: 'Supprimer' }))

    await waitFor(() => expect(deleteSpy).toHaveBeenCalled())
    expect(await screen.findByText('Service supprimé.')).toBeInTheDocument()
    expect(screen.queryByText('Coupe')).not.toBeInTheDocument()
  })
})

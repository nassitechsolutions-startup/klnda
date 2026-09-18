import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import '../../i18n'
import { SessionProvider } from '../../providers/SessionProvider'
import { ThemeProvider } from '../../providers/ThemeProvider'
import { ProSchedulePage } from './ProSchedulePage'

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

const HOURS = [
  { weekday: 0, isClosed: false, opensAt: '08:00', closesAt: '19:00' },
  { weekday: 1, isClosed: false, opensAt: '08:00', closesAt: '19:00' },
  { weekday: 2, isClosed: false, opensAt: '08:00', closesAt: '19:00' },
  { weekday: 3, isClosed: false, opensAt: '08:00', closesAt: '19:00' },
  { weekday: 4, isClosed: false, opensAt: '08:00', closesAt: '20:00' },
  { weekday: 5, isClosed: false, opensAt: '07:30', closesAt: '20:00' },
  { weekday: 6, isClosed: true, opensAt: null, closesAt: null },
]

const CLOSURE = { id: 'hol-1', startsOn: '2026-09-02', endsOn: '2026-09-02', reason: 'Formation coloration' }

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
        <MemoryRouter initialEntries={['/pro/horaires']}>
          <Routes>
            <Route path="/pro/horaires" element={<ProSchedulePage />} />
          </Routes>
        </MemoryRouter>
      </SessionProvider>
    </ThemeProvider>,
  )
}

describe('ProSchedulePage', () => {
  it('lists the weekly hours and the seeded closure', async () => {
    renderPage({
      '/api/pro/hours': () => jsonResponse(200, { hours: HOURS }),
      '/api/pro/closures': () => jsonResponse(200, { closures: [CLOSURE] }),
    })

    expect(await screen.findByText('Lundi')).toBeInTheDocument()
    expect(screen.getByText('Dimanche')).toBeInTheDocument()
    expect(screen.getByText('Formation coloration')).toBeInTheDocument()
  })

  it('closes Monday and saves the change (spec §8.3)', async () => {
    const user = userEvent.setup()
    const putSpy = vi.fn(() => jsonResponse(200, { ok: true }))
    renderPage({
      '/api/pro/hours': (body) => (body ? putSpy() : jsonResponse(200, { hours: HOURS })),
      '/api/pro/closures': () => jsonResponse(200, { closures: [] }),
    })

    await screen.findByText('Lundi')
    const openToggles = screen.getAllByRole('button', { name: 'Ouvert' })
    await user.click(openToggles[0])

    await waitFor(() => expect(putSpy).toHaveBeenCalled())
    expect(await screen.findByText('Horaires mis à jour.')).toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: 'Fermé' })).toHaveLength(2)
  })

  it('shows the closures empty state', async () => {
    renderPage({
      '/api/pro/hours': () => jsonResponse(200, { hours: HOURS }),
      '/api/pro/closures': () => jsonResponse(200, { closures: [] }),
    })

    expect(await screen.findByText('Aucun congé enregistré')).toBeInTheDocument()
  })

  it('requires a start date to add time off', async () => {
    const user = userEvent.setup()
    renderPage({
      '/api/pro/hours': () => jsonResponse(200, { hours: HOURS }),
      '/api/pro/closures': () => jsonResponse(200, { closures: [] }),
    })

    await screen.findByText('Aucun congé enregistré')
    await user.click(screen.getByRole('button', { name: 'Ajouter une date de congé' }))
    await user.click(screen.getByRole('button', { name: 'Enregistrer' }))

    expect(await screen.findByText('Indiquez au moins une date de début.')).toBeInTheDocument()
  })

  it('warns about confirmed appointments already inside the blocked period (spec §8.4)', async () => {
    const user = userEvent.setup()
    let listCalls = 0
    const createSpy = vi.fn(() => jsonResponse(201, { id: 'hol-2', overlappingConfirmedCount: 2 }))
    renderPage({
      '/api/pro/hours': () => jsonResponse(200, { hours: HOURS }),
      '/api/pro/closures': (body) => {
        if (body) return createSpy()
        listCalls += 1
        return listCalls === 1 ? jsonResponse(200, { closures: [] }) : jsonResponse(200, { closures: [CLOSURE] })
      },
    })

    await screen.findByText('Aucun congé enregistré')
    await user.click(screen.getByRole('button', { name: 'Ajouter une date de congé' }))
    fireEvent.change(screen.getByLabelText('Du'), { target: { value: '2026-09-02' } })
    await user.click(screen.getByRole('button', { name: 'Enregistrer' }))

    await waitFor(() => expect(createSpy).toHaveBeenCalled())
    expect(await screen.findByText('2 rendez-vous confirmés existent déjà sur cette période — prévenez vos clients.')).toBeInTheDocument()
  })

  it('deletes a closure', async () => {
    const user = userEvent.setup()
    const deleteSpy = vi.fn(() => new Response(null, { status: 204 }))
    renderPage({
      '/api/pro/hours': () => jsonResponse(200, { hours: HOURS }),
      '/api/pro/closures': () => jsonResponse(200, { closures: [CLOSURE] }),
      '/api/pro/closures/hol-1': deleteSpy,
    })

    await screen.findByText('Formation coloration')
    await user.click(screen.getByRole('button', { name: 'Supprimer' }))

    await waitFor(() => expect(deleteSpy).toHaveBeenCalled())
    expect(await screen.findByText('Congé supprimé.')).toBeInTheDocument()
    expect(screen.queryByText('Formation coloration')).not.toBeInTheDocument()
  })
})

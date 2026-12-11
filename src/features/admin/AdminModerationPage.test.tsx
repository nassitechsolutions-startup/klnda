import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import '../../i18n'
import { SessionProvider } from '../../providers/SessionProvider'
import { ThemeProvider } from '../../providers/ThemeProvider'
import { AdminModerationPage } from './AdminModerationPage'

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

const ADMIN = { id: 'a1', role: 'admin', fullName: 'Arnaud Ngassa', email: 'arnaud@klnda.cm', phoneVerifiedAt: null }

const CLIENT_ACCOUNT = { id: 'c1', accountType: 'client', name: 'Bertrand Owona', contact: '+237690337844', status: 'VALIDE' }
const BUSINESS_ACCOUNT = { id: 'b1', accountType: 'business', name: 'Barber House Bonamoussadi', contact: 'gerant@barberhouse.cm', status: 'SUSPENDU' }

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
      '/api/me': () => jsonResponse(200, ADMIN),
      '/api/admin/accounts/moderation-log': () => jsonResponse(200, { entries: [] }),
      ...handlers,
    }),
  )
  return render(
    <ThemeProvider>
      <SessionProvider>
        <MemoryRouter initialEntries={['/admin/moderation']}>
          <Routes>
            <Route path="/admin/moderation" element={<AdminModerationPage />} />
          </Routes>
        </MemoryRouter>
      </SessionProvider>
    </ThemeProvider>,
  )
}

describe('AdminModerationPage', () => {
  it('shows an unauthorized message for a non-admin session', async () => {
    renderPage({ '/api/me': () => jsonResponse(200, { id: 'c1', role: 'client', fullName: 'Client Test', email: 'c@test.cm', phoneVerifiedAt: null }) })
    expect(await screen.findByText('Cette page est réservée aux comptes administrateurs.')).toBeInTheDocument()
  })

  it('prompts for a search before showing any account (spec §9.5)', async () => {
    renderPage({})
    expect(await screen.findByText('Recherchez un compte pour commencer.')).toBeInTheDocument()
  })

  it('finds a business and a client account and shows their type/status', async () => {
    const user = userEvent.setup()
    renderPage({ '/api/admin/accounts': () => jsonResponse(200, { accounts: [CLIENT_ACCOUNT, BUSINESS_ACCOUNT] }) })

    await user.type(await screen.findByPlaceholderText('Rechercher un compte, un e-mail, un numéro…'), 'ow')

    expect(await screen.findByText('Bertrand Owona')).toBeInTheDocument()
    expect(screen.getByText('Barber House Bonamoussadi')).toBeInTheDocument()
    expect(screen.getByText('Suspendu')).toBeInTheDocument()
    // An active client is "Actif": "Validé" is a business's KYC word.
    expect(screen.getByText('Actif')).toBeInTheDocument()
    expect(screen.queryByText('Validé')).not.toBeInTheDocument()
  })

  it('requires a reason before suspending an account', async () => {
    const user = userEvent.setup()
    const suspendSpy = vi.fn(() => jsonResponse(200, { id: 'c1', status: 'SUSPENDU' }))
    renderPage({
      '/api/admin/accounts': () => jsonResponse(200, { accounts: [CLIENT_ACCOUNT] }),
      '/api/admin/accounts/clients/c1/suspend': suspendSpy,
    })

    await user.type(await screen.findByPlaceholderText('Rechercher un compte, un e-mail, un numéro…'), 'be')
    await user.click(await screen.findByRole('button', { name: /Suspendre/ }))

    const dialog = await screen.findByRole('dialog')
    await user.click(within(dialog).getByRole('button', { name: 'Suspendre' }))
    expect(await screen.findByText('Le motif est obligatoire — il est transmis au compte concerné.')).toBeInTheDocument()
    expect(suspendSpy).not.toHaveBeenCalled()

    await user.type(within(dialog).getByLabelText('Motif de la suspension'), 'Signalé par une entreprise.')
    await user.click(within(dialog).getByRole('button', { name: 'Suspendre' }))

    expect(suspendSpy).toHaveBeenCalledWith(expect.objectContaining({ body: { reason: 'Signalé par une entreprise.', duration: '30' } }))
    expect(await screen.findByText('Compte suspendu.')).toBeInTheDocument()
  })

  it('requires typing BANNIR before a ban goes through, with business-specific effects (spec §9.6)', async () => {
    const user = userEvent.setup()
    const banSpy = vi.fn(() => jsonResponse(200, { id: 'b1', kycStatus: 'BANNI' }))
    renderPage({
      '/api/admin/accounts': () => jsonResponse(200, { accounts: [BUSINESS_ACCOUNT] }),
      '/api/admin/businesses/b1/ban': banSpy,
    })

    await user.type(await screen.findByPlaceholderText('Rechercher un compte, un e-mail, un numéro…'), 'ba')
    await user.click(await screen.findByRole('button', { name: /Bannir/ }))

    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText('La page publique et le lien de réservation renvoient une erreur 404.')).toBeInTheDocument()

    await user.type(within(dialog).getByPlaceholderText('BANNIR'), 'WRONG')
    await user.click(within(dialog).getByRole('button', { name: 'Bannir' }))
    expect(await screen.findByText('Le mot ne correspond pas.')).toBeInTheDocument()
    expect(banSpy).not.toHaveBeenCalled()

    await user.clear(within(dialog).getByPlaceholderText('BANNIR'))
    await user.type(within(dialog).getByPlaceholderText('BANNIR'), 'BANNIR')
    await user.click(within(dialog).getByRole('button', { name: 'Bannir' }))

    expect(banSpy).toHaveBeenCalled()
    expect(await screen.findByText('Compte banni.')).toBeInTheDocument()
  })

  // §9.5 point 4: "levée par un admin".
  it('lifts a suspension from the account row', async () => {
    const user = userEvent.setup()
    const liftSpy = vi.fn(() => jsonResponse(200, { id: 'b1', kycStatus: 'VALIDE' }))
    renderPage({
      '/api/admin/accounts': () => jsonResponse(200, { accounts: [BUSINESS_ACCOUNT] }),
      '/api/admin/businesses/b1/reactivate': liftSpy,
    })

    await user.type(await screen.findByPlaceholderText('Rechercher un compte, un e-mail, un numéro…'), 'ba')
    await user.click(await screen.findByRole('button', { name: 'Lever la suspension' }))

    expect(liftSpy).toHaveBeenCalledWith(expect.objectContaining({ method: 'POST' }))
    expect(await screen.findByText('Suspension levée.')).toBeInTheDocument()
  })

  it('offers no lift on an account that is not suspended', async () => {
    const user = userEvent.setup()
    renderPage({ '/api/admin/accounts': () => jsonResponse(200, { accounts: [CLIENT_ACCOUNT] }) })

    await user.type(await screen.findByPlaceholderText('Rechercher un compte, un e-mail, un numéro…'), 'be')

    expect(await screen.findByText('Bertrand Owona')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Lever la suspension' })).not.toBeInTheDocument()
  })

  // The API refuses to suspend a file that was never validated; the page does not offer it.
  it('offers no suspension on a business still under review', async () => {
    const user = userEvent.setup()
    renderPage({ '/api/admin/accounts': () => jsonResponse(200, { accounts: [{ ...BUSINESS_ACCOUNT, status: 'ATTENTE' }] }) })

    await user.type(await screen.findByPlaceholderText('Rechercher un compte, un e-mail, un numéro…'), 'ba')

    expect(await screen.findByText('Barber House Bonamoussadi')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Suspendre/ })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Bannir/ })).toBeInTheDocument()
  })
})

import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import '../../i18n'
import { ThemeProvider } from '../../providers/ThemeProvider'
import { AdminChangePasswordPage } from './AdminChangePasswordPage'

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

beforeEach(() => {
  vi.stubGlobal('fetch', mockApi({}))
})

afterEach(() => {
  vi.unstubAllGlobals()
})

function renderPage() {
  return render(
    <ThemeProvider>
      <MemoryRouter initialEntries={['/admin/changement-mot-de-passe']}>
        <Routes>
          <Route path="/admin/changement-mot-de-passe" element={<AdminChangePasswordPage />} />
          <Route path="/admin" element={<div>Back-office</div>} />
          <Route path="/connexion" element={<div>Écran de connexion</div>} />
        </Routes>
      </MemoryRouter>
    </ThemeProvider>,
  )
}

async function fillForm(user: ReturnType<typeof userEvent.setup>, { current, password, confirm }: { current: string; password: string; confirm: string }) {
  await user.type(screen.getByLabelText('Mot de passe actuel'), current)
  await user.type(screen.getByLabelText('Nouveau mot de passe'), password)
  await user.type(screen.getByLabelText('Confirmer le nouveau mot de passe'), confirm)
}

describe('AdminChangePasswordPage', () => {
  it('renders the forced-change screen with the submit disabled by default', () => {
    renderPage()
    expect(screen.getByRole('heading', { level: 1, name: 'Changez votre mot de passe.' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Enregistrer et accéder au back-office' })).toBeDisabled()
  })

  it('keeps submit disabled until the new-password rules and the confirmation match', async () => {
    const user = userEvent.setup()
    renderPage()

    await fillForm(user, { current: 'Klnda-7F2K9Q', password: 'short', confirm: 'short' })
    expect(screen.getByRole('button', { name: 'Enregistrer et accéder au back-office' })).toBeDisabled()
  })

  it('shows the API error when the current password is wrong (spec §6.5)', async () => {
    const user = userEvent.setup()
    vi.stubGlobal(
      'fetch',
      mockApi({
        '/api/auth/change-password': () => jsonResponse(400, { error: { code: 'CURRENT_PASSWORD_INCORRECT', field: 'currentPassword' } }),
      }),
    )
    renderPage()

    await fillForm(user, { current: 'wrong-code', password: 'GoodPassw0rd12', confirm: 'GoodPassw0rd12' })
    await user.click(screen.getByRole('button', { name: 'Enregistrer et accéder au back-office' }))

    expect(await screen.findByText('Mot de passe actuel incorrect.')).toBeInTheDocument()
  })

  it('tells an admin whose temporary password expired to use the reset, instead of calling it wrong', async () => {
    const user = userEvent.setup()
    vi.stubGlobal(
      'fetch',
      mockApi({
        '/api/auth/change-password': () => jsonResponse(400, { error: { code: 'TEMP_PASSWORD_EXPIRED', field: 'currentPassword' } }),
      }),
    )
    renderPage()

    await fillForm(user, { current: 'Klnda-7F2K9Q', password: 'GoodPassw0rd12', confirm: 'GoodPassw0rd12' })
    await user.click(screen.getByRole('button', { name: 'Enregistrer et accéder au back-office' }))

    expect(await screen.findByText(/Votre mot de passe temporaire a expiré/)).toBeInTheDocument()
  })

  it('rejects a new password matching the current one, client-side, without calling the API', async () => {
    const user = userEvent.setup()
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    renderPage()

    await fillForm(user, { current: 'Klnda-7F2K9Q', password: 'Klnda-7F2K9Q', confirm: 'Klnda-7F2K9Q' })
    expect(screen.getByRole('button', { name: 'Enregistrer et accéder au back-office' })).toBeDisabled()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('accepts a valid change and reaches the success screen linking to /admin', async () => {
    const user = userEvent.setup()
    vi.stubGlobal('fetch', mockApi({ '/api/auth/change-password': () => jsonResponse(200, { ok: true }) }))
    renderPage()

    await fillForm(user, { current: 'Klnda-7F2K9Q', password: 'GoodPassw0rd12', confirm: 'GoodPassw0rd12' })

    const submit = screen.getByRole('button', { name: 'Enregistrer et accéder au back-office' })
    expect(submit).toBeEnabled()
    await user.click(submit)

    expect(await screen.findByText('Mot de passe enregistré.')).toBeInTheDocument()
    await user.click(screen.getByRole('link', { name: /Ouvrir le back-office/ }))
    expect(await screen.findByText('Back-office')).toBeInTheDocument()
  })

  it('sends the admin back to login if the session died mid-flow', async () => {
    const user = userEvent.setup()
    vi.stubGlobal('fetch', mockApi({ '/api/auth/change-password': () => jsonResponse(401, { error: { code: 'UNAUTHENTICATED' } }) }))
    renderPage()

    await fillForm(user, { current: 'Klnda-7F2K9Q', password: 'GoodPassw0rd12', confirm: 'GoodPassw0rd12' })
    await user.click(screen.getByRole('button', { name: 'Enregistrer et accéder au back-office' }))

    expect(await screen.findByText('Écran de connexion')).toBeInTheDocument()
  })
})

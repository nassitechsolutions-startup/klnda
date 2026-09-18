import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import '../../i18n'
import { ThemeProvider } from '../../providers/ThemeProvider'
import { ForgotPasswordPage } from './ForgotPasswordPage'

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

function renderForgotPasswordPage(initialPath = '/mot-de-passe-oublie') {
  return render(
    <ThemeProvider>
      <MemoryRouter initialEntries={[initialPath]}>
        <Routes>
          <Route path="/mot-de-passe-oublie" element={<ForgotPasswordPage />} />
          <Route path="/connexion" element={<div>Écran de connexion</div>} />
        </Routes>
      </MemoryRouter>
    </ThemeProvider>,
  )
}

describe('ForgotPasswordPage', () => {
  it('renders the email step by default', () => {
    renderForgotPasswordPage()
    expect(screen.getByRole('heading', { level: 1, name: 'Mot de passe oublié ?' })).toBeInTheDocument()
  })

  it('keeps the link disabled and shows an error for an invalid email, without calling the API', async () => {
    const user = userEvent.setup()
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    renderForgotPasswordPage()

    const sendButton = screen.getByRole('button', { name: 'Envoyer le lien' })
    expect(sendButton).toBeDisabled()

    await user.type(screen.getByLabelText('E-mail'), 'not-an-email')
    await user.click(sendButton)

    expect(await screen.findByText("Format d'e-mail invalide — exemple : vous@exemple.cm")).toBeInTheDocument()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('always reaches the same confirmation screen on a valid email (spec §6.4.1)', async () => {
    const user = userEvent.setup()
    vi.stubGlobal(
      'fetch',
      mockApi({ '/api/auth/forgot-password': () => jsonResponse(200, { resendAfterSeconds: 60 }) }),
    )
    renderForgotPasswordPage()

    await user.type(screen.getByLabelText('E-mail'), 'client@exemple.cm')
    await user.click(screen.getByRole('button', { name: 'Envoyer le lien' }))

    expect(await screen.findByRole('heading', { level: 1, name: 'Vérifiez votre boîte.' })).toBeInTheDocument()
    expect(screen.getByText('client@exemple.cm')).toBeInTheDocument()

    const resendButton = screen.getByRole('button', { name: /Renvoyer/ })
    expect(resendButton).toBeDisabled()
    // No dev shortcut without a devResetUrl in the response — there's nothing to jump to.
    expect(screen.queryByRole('button', { name: "J'ai reçu le lien — continuer" })).not.toBeInTheDocument()
  })

  it('shows the dev shortcut to the reset link when the API includes one (non-production only)', async () => {
    const user = userEvent.setup()
    vi.stubGlobal(
      'fetch',
      mockApi({
        '/api/auth/forgot-password': () =>
          jsonResponse(200, { resendAfterSeconds: 60, devResetUrl: 'http://localhost:5173/mot-de-passe-oublie?token=devtoken' }),
      }),
    )
    renderForgotPasswordPage()

    await user.type(screen.getByLabelText('E-mail'), 'client@exemple.cm')
    await user.click(screen.getByRole('button', { name: 'Envoyer le lien' }))

    expect(await screen.findByRole('button', { name: "J'ai reçu le lien — continuer" })).toBeInTheDocument()
  })

  it('reaches the reset step from a /mot-de-passe-oublie?token=... link, gates submit on the rules, then succeeds', async () => {
    const user = userEvent.setup()
    vi.stubGlobal(
      'fetch',
      mockApi({ '/api/auth/reset-password': () => jsonResponse(200, { ok: true }) }),
    )
    renderForgotPasswordPage('/mot-de-passe-oublie?token=abc123')

    expect(await screen.findByRole('heading', { level: 1, name: 'Nouveau mot de passe.' })).toBeInTheDocument()
    const saveButton = screen.getByRole('button', { name: 'Enregistrer le mot de passe' })
    expect(saveButton).toBeDisabled()

    await user.type(screen.getByLabelText('Nouveau mot de passe'), 'short')
    await user.type(screen.getByLabelText('Confirmer le mot de passe'), 'different')
    expect(saveButton).toBeDisabled()

    await user.clear(screen.getByLabelText('Nouveau mot de passe'))
    await user.clear(screen.getByLabelText('Confirmer le mot de passe'))
    await user.type(screen.getByLabelText('Nouveau mot de passe'), 'longenough1')
    await user.type(screen.getByLabelText('Confirmer le mot de passe'), 'longenough1')
    expect(saveButton).toBeEnabled()

    await user.click(saveButton)
    expect(await screen.findByText('Mot de passe modifié.')).toBeInTheDocument()

    await user.click(screen.getByRole('link', { name: 'Se connecter' }))
    expect(await screen.findByText('Écran de connexion')).toBeInTheDocument()
  })

  it('routes an expired or already-used link back to the email step with the spec error (§6.4 point 4)', async () => {
    const user = userEvent.setup()
    vi.stubGlobal(
      'fetch',
      mockApi({ '/api/auth/reset-password': () => jsonResponse(400, { error: { code: 'LINK_EXPIRED' } }) }),
    )
    renderForgotPasswordPage('/mot-de-passe-oublie?token=abc123')

    await screen.findByRole('heading', { level: 1, name: 'Nouveau mot de passe.' })
    await user.type(screen.getByLabelText('Nouveau mot de passe'), 'longenough1')
    await user.type(screen.getByLabelText('Confirmer le mot de passe'), 'longenough1')
    await user.click(screen.getByRole('button', { name: 'Enregistrer le mot de passe' }))

    expect(await screen.findByRole('heading', { level: 1, name: 'Mot de passe oublié ?' })).toBeInTheDocument()
    expect(screen.getByText('Ce lien a expiré. Demandez-en un nouveau.')).toBeInTheDocument()
  })
})

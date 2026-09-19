import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import '../../i18n'
import { SessionProvider } from '../../providers/SessionProvider'
import { ThemeProvider } from '../../providers/ThemeProvider'
import { AuthPage } from './AuthPage'

type RouteHandler = (body: unknown) => Response

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}

// Hand-rolled instead of a library (MSW etc.): 6 endpoints, one call each per test — not enough
// surface to justify a new dependency. Every render mounts a SessionProvider, which calls
// GET /api/me in the background — defaulted here (401, no session) so individual tests only
// need to declare the endpoints they actually care about.
function mockApi(handlers: Record<string, RouteHandler>) {
  const withDefaults: Record<string, RouteHandler> = {
    '/api/me': () => jsonResponse(401, { error: { code: 'UNAUTHENTICATED' } }),
    ...handlers,
  }
  return vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input.toString()
    const path = new URL(url).pathname
    const handler = withDefaults[path]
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

function renderAuthPage(initialScreen: 'login' | 'signup' = 'login', initialPath = '/connexion') {
  return render(
    <ThemeProvider>
      <SessionProvider>
        <MemoryRouter initialEntries={[initialPath]}>
          <Routes>
            <Route path="/connexion" element={<AuthPage initialScreen={initialScreen} />} />
            <Route path="/inscription" element={<AuthPage initialScreen={initialScreen} />} />
            <Route path="/" element={<div>Accueil</div>} />
            <Route path="/onboarding-entreprise" element={<div>Onboarding entreprise</div>} />
          </Routes>
        </MemoryRouter>
      </SessionProvider>
    </ThemeProvider>,
  )
}

describe('AuthPage', () => {
  it('renders the login screen by default', () => {
    renderAuthPage()
    expect(screen.getByRole('heading', { level: 1, name: 'Bon retour.' })).toBeInTheDocument()
  })

  it('switches between login and signup without a page navigation', async () => {
    const user = userEvent.setup()
    renderAuthPage()

    await user.click(screen.getByRole('button', { name: "S'inscrire" }))
    expect(screen.getByRole('heading', { level: 1, name: 'Créez votre compte.' })).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Se connecter' }))
    expect(screen.getByRole('heading', { level: 1, name: 'Bon retour.' })).toBeInTheDocument()
  })

  it('shows validation errors on an empty login submit without calling the API', async () => {
    const user = userEvent.setup()
    const fetchMock = mockApi({})
    vi.stubGlobal('fetch', fetchMock)
    renderAuthPage()

    await user.click(screen.getByRole('button', { name: 'Se connecter' }))

    expect(await screen.findByText('Entrez votre email.')).toBeInTheDocument()
    expect(screen.getByText('Entrez votre mot de passe.')).toBeInTheDocument()
    // Only the SessionProvider's background /api/me check — no login attempt.
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('surfaces the server error for a wrong password (spec §6.1)', async () => {
    const user = userEvent.setup()
    vi.stubGlobal(
      'fetch',
      mockApi({ '/api/auth/login': () => jsonResponse(401, { error: { code: 'INVALID_CREDENTIALS' } }) }),
    )
    renderAuthPage()

    await user.type(screen.getByLabelText('Email'), 'aicha@klnda.cm')
    await user.type(screen.getByLabelText('Mot de passe'), 'wrongpass')
    await user.click(screen.getByRole('button', { name: 'Se connecter' }))

    expect(
      await screen.findByText('Identifiants incorrects. Vérifiez votre email et votre mot de passe.'),
    ).toBeInTheDocument()
  })

  it('blocks the signup submit without accepting the terms, without calling the API', async () => {
    const user = userEvent.setup()
    const fetchMock = mockApi({})
    vi.stubGlobal('fetch', fetchMock)
    renderAuthPage('signup')

    await user.type(screen.getByLabelText('Nom complet'), 'Léa Ngo')
    await user.type(screen.getByLabelText('Email'), 'lea@exemple.cm')
    await user.type(screen.getByLabelText('Mot de passe'), 'password123')
    await user.type(screen.getByLabelText('Confirmer le mot de passe'), 'password123')
    await user.click(screen.getByRole('button', { name: 'Créer mon compte' }))

    expect(await screen.findByText('Vous devez accepter les CGU pour continuer.')).toBeInTheDocument()
    // Only the SessionProvider's background /api/me check — no signup attempt.
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('walks a login without a verified phone through the mandatory phone step and OTP (spec §6.3-6.3.1)', async () => {
    const user = userEvent.setup()
    vi.stubGlobal(
      'fetch',
      mockApi({
        '/api/auth/login': () => jsonResponse(200, { nextStep: 'complete-profile' }),
        '/api/auth/complete-profile': () => jsonResponse(200, { nextStep: 'otp' }),
        '/api/auth/phone/send-code': () => jsonResponse(200, { resendAfterSeconds: 60 }),
        '/api/auth/phone/verify-code': () => jsonResponse(400, { error: { code: 'OTP_INVALID' } }),
      }),
    )
    renderAuthPage()

    await user.type(screen.getByLabelText('Email'), 'client@exemple.cm')
    await user.type(screen.getByLabelText('Mot de passe'), 'password123')
    await user.click(screen.getByRole('button', { name: 'Se connecter' }))

    expect(await screen.findByRole('heading', { level: 1, name: 'Votre numéro, pour vos rappels.' })).toBeInTheDocument()
    expect(
      screen.getByText("Votre compte n'a pas encore de numéro de téléphone. Ajoutez-le pour accéder à votre espace — c'est obligatoire."),
    ).toBeInTheDocument()

    const continueButton = screen.getByRole('button', { name: 'Continuer' })
    expect(continueButton).toBeDisabled()
    await user.type(screen.getByLabelText('Numéro de téléphone'), '699412008')
    expect(continueButton).toBeEnabled()
    await user.click(continueButton)

    expect(await screen.findByRole('heading', { level: 1, name: 'Vérifiez votre numéro.' })).toBeInTheDocument()

    for (const [i, digit] of ['0', '0', '0', '0', '0', '0'].entries()) {
      await user.type(screen.getByLabelText(`Chiffre ${i + 1}`), digit)
    }
    await user.click(screen.getByRole('button', { name: 'Vérifier' }))
    expect(await screen.findByText('Code incorrect. Vérifiez et réessayez.')).toBeInTheDocument()
  })

  it('completes signup through the phone step, OTP, and reaches the success screen', async () => {
    const user = userEvent.setup()
    vi.stubGlobal(
      'fetch',
      mockApi({
        '/api/auth/signup': () => jsonResponse(201, { nextStep: 'complete-profile' }),
        '/api/auth/complete-profile': () => jsonResponse(200, { nextStep: 'otp' }),
        '/api/auth/phone/send-code': () => jsonResponse(200, { resendAfterSeconds: 60 }),
        '/api/auth/phone/verify-code': () => jsonResponse(200, { nextStep: 'done' }),
      }),
    )
    renderAuthPage('signup')

    await user.type(screen.getByLabelText('Nom complet'), 'Léa Ngo')
    await user.type(screen.getByLabelText('Email'), 'lea@exemple.cm')
    await user.type(screen.getByLabelText('Mot de passe'), 'password123')
    await user.type(screen.getByLabelText('Confirmer le mot de passe'), 'password123')
    await user.click(screen.getByRole('checkbox'))
    await user.click(screen.getByRole('button', { name: 'Créer mon compte' }))

    expect(await screen.findByRole('heading', { level: 1, name: 'Votre numéro, pour vos rappels.' })).toBeInTheDocument()
    expect(screen.getByText('Compte créé. Dernière étape avant votre espace.')).toBeInTheDocument()

    await user.type(screen.getByLabelText('Numéro de téléphone'), '699412008')
    await user.click(screen.getByRole('button', { name: 'Continuer' }))

    expect(await screen.findByRole('heading', { level: 1, name: 'Vérifiez votre numéro.' })).toBeInTheDocument()

    for (const [i, digit] of ['1', '2', '3', '4', '5', '6'].entries()) {
      await user.type(screen.getByLabelText(`Chiffre ${i + 1}`), digit)
    }
    await user.click(screen.getByRole('button', { name: 'Vérifier' }))

    expect(await screen.findByText("C'est bon.")).toBeInTheDocument()
  })

  it('sends role=business_owner and redirects to onboarding for a pro signup (?type=pro)', async () => {
    const user = userEvent.setup()
    const signupSpy = vi.fn(() => jsonResponse(201, { nextStep: 'done' }))
    vi.stubGlobal(
      'fetch',
      mockApi({
        '/api/auth/signup': signupSpy,
        '/api/me': () =>
          jsonResponse(200, { id: 'u1', role: 'business_owner', fullName: 'Chantal Mballa', email: 'chantal@saloneclat.cm', phoneVerifiedAt: null }),
      }),
    )
    renderAuthPage('signup', '/inscription?type=pro')

    await user.type(screen.getByLabelText('Nom complet'), 'Chantal Mballa')
    await user.type(screen.getByLabelText('Email'), 'chantal@saloneclat.cm')
    await user.type(screen.getByLabelText('Mot de passe'), 'password123')
    await user.type(screen.getByLabelText('Confirmer le mot de passe'), 'password123')
    await user.click(screen.getByRole('checkbox'))
    await user.click(screen.getByRole('button', { name: 'Créer mon compte' }))

    // The redirect fires after AuthPage's own REDIRECT_DELAY_MS (1200ms) success pause.
    expect(await screen.findByText('Onboarding entreprise', {}, { timeout: 2000 })).toBeInTheDocument()
    expect(signupSpy).toHaveBeenCalledWith(expect.objectContaining({ role: 'business_owner' }))
  })

  it('shows an explicit message for the not-yet-available Google sign-in, without calling the API', async () => {
    const user = userEvent.setup()
    const fetchMock = mockApi({})
    vi.stubGlobal('fetch', fetchMock)
    renderAuthPage()

    await user.click(screen.getByRole('button', { name: 'Continuer avec Google' }))

    expect(await screen.findByText("La connexion avec Google n'est pas encore disponible.")).toBeInTheDocument()
    // Only the SessionProvider's background /api/me check — no Google call.
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })
})

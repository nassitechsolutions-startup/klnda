import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import '../../i18n'
import { SessionProvider } from '../../providers/SessionProvider'
import { ThemeProvider } from '../../providers/ThemeProvider'
import { AuthPage } from './AuthPage'

const navigateAway = vi.hoisted(() => vi.fn())
vi.mock('@/lib/browserNavigation', () => ({ navigateAway }))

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
    // The page asks once which sign-ins exist; Google is off unless a test says otherwise.
    '/api/auth/providers': () => jsonResponse(200, { google: false }),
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

/** Requests other than the ones every render makes in the background (session check, providers). */
function foregroundCalls(fetchMock: ReturnType<typeof mockApi>): string[] {
  return fetchMock.mock.calls
    .map(([input]) => new URL(typeof input === 'string' ? input : input.toString()).pathname)
    .filter((path) => path !== '/api/me' && path !== '/api/auth/providers')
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
            <Route path="/mes-rendez-vous" element={<div>Mes rendez-vous</div>} />
            <Route path="/salon-eclat" element={<div>Page du salon</div>} />
            <Route path="/pro/*" element={<div>Espace pro</div>} />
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
    expect(foregroundCalls(fetchMock)).toEqual([])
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
    expect(foregroundCalls(fetchMock)).toEqual([])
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

  // Codes go out on WhatsApp only (no SMS sender, decision of 2026-12-04). A number without WhatsApp
  // gets a message saying so, not "Une erreur est survenue", and stays on the phone step.
  it('says WhatsApp is needed when the code cannot be delivered', async () => {
    const user = userEvent.setup()
    vi.stubGlobal(
      'fetch',
      mockApi({
        '/api/auth/login': () => jsonResponse(200, { nextStep: 'complete-profile' }),
        '/api/auth/complete-profile': () => jsonResponse(200, { nextStep: 'otp' }),
        '/api/auth/phone/send-code': () => jsonResponse(422, { error: { code: 'OTP_DELIVERY_FAILED' } }),
      }),
    )
    renderAuthPage()

    await user.type(screen.getByLabelText('Email'), 'client@exemple.cm')
    await user.type(screen.getByLabelText('Mot de passe'), 'password123')
    await user.click(screen.getByRole('button', { name: 'Se connecter' }))
    await screen.findByRole('heading', { level: 1, name: 'Votre numéro, pour vos rappels.' })
    await user.type(screen.getByLabelText('Numéro de téléphone'), '699412008')
    await user.click(screen.getByRole('button', { name: 'Continuer' }))

    expect(await screen.findByText(/Vérifiez que ce numéro a WhatsApp/)).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 1, name: 'Votre numéro, pour vos rappels.' })).toBeInTheDocument()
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
    // Signed out until the signup opens the session, as the real API is.
    let signedUp = false
    const signupSpy = vi.fn(() => {
      signedUp = true
      return jsonResponse(201, { nextStep: 'done' })
    })
    vi.stubGlobal(
      'fetch',
      mockApi({
        '/api/auth/signup': signupSpy,
        '/api/me': () =>
          signedUp
            ? jsonResponse(200, { id: 'u1', role: 'business_owner', fullName: 'Chantal Mballa', email: 'chantal@saloneclat.cm', phoneVerifiedAt: null, hasBusiness: false })
            : jsonResponse(401, { error: { code: 'UNAUTHENTICATED' } }),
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

  it('tells a pro signup whose address already has an account to use another address', async () => {
    const user = userEvent.setup()
    vi.stubGlobal('fetch', mockApi({ '/api/auth/signup': () => jsonResponse(409, { error: { code: 'EMAIL_TAKEN', message: 'taken' } }) }))
    renderAuthPage('signup', '/inscription?type=pro')

    await user.type(screen.getByLabelText('Nom complet'), 'Chantal Mballa')
    await user.type(screen.getByLabelText('Email'), 'chantal@saloneclat.cm')
    await user.type(screen.getByLabelText('Mot de passe'), 'password123')
    await user.type(screen.getByLabelText('Confirmer le mot de passe'), 'password123')
    await user.click(screen.getByRole('checkbox'))
    await user.click(screen.getByRole('button', { name: 'Créer mon compte' }))

    expect(
      await screen.findByText("Cette adresse a déjà un compte klnda. Si c'est votre compte entreprise, connectez-vous. Sinon, utilisez une autre adresse e-mail pour inscrire votre entreprise."),
    ).toBeInTheDocument()
  })

  it('shows an explicit message for the not-yet-available Google sign-in, without calling the API', async () => {
    const user = userEvent.setup()
    const fetchMock = mockApi({})
    vi.stubGlobal('fetch', fetchMock)
    renderAuthPage()

    await user.click(screen.getByRole('button', { name: 'Continuer avec Google' }))

    expect(await screen.findByText("La connexion avec Google n'est pas encore disponible.")).toBeInTheDocument()
    // Only the SessionProvider's background /api/me check — no Google call.
    expect(foregroundCalls(fetchMock)).toEqual([])
  })

  describe('Google sign-in (§6.2)', () => {
    const CLIENT = { id: 'u1', role: 'client', fullName: 'Aïcha', email: 'a@gmail.com', phoneVerifiedAt: null }

    beforeEach(() => navigateAway.mockClear())

    it('sends the browser to the API to start Google sign-in when it is available', async () => {
      const user = userEvent.setup()
      vi.stubGlobal('fetch', mockApi({ '/api/auth/providers': () => jsonResponse(200, { google: true }) }))
      renderAuthPage()

      expect(await screen.findByText(/En continuant avec Google, vous acceptez les/)).toBeInTheDocument()
      await user.click(screen.getByRole('button', { name: 'Continuer avec Google' }))

      expect(navigateAway).toHaveBeenCalledTimes(1)
      const url = new URL(navigateAway.mock.calls[0]?.[0] as string)
      expect(url.pathname).toBe('/api/auth/google/start')
      expect(url.searchParams.get('intent')).toBe('client')
    })

    it('starts a pro account from the pro signup', async () => {
      const user = userEvent.setup()
      vi.stubGlobal('fetch', mockApi({ '/api/auth/providers': () => jsonResponse(200, { google: true }) }))
      renderAuthPage('signup', '/inscription?type=pro')

      await screen.findByText(/En continuant avec Google/)
      await user.click(screen.getByRole('button', { name: 'Continuer avec Google' }))

      expect(new URL(navigateAway.mock.calls[0]?.[0] as string).searchParams.get('intent')).toBe('pro')
    })

    it('asks for the phone number after a new Google account, with the Google notice', async () => {
      vi.stubGlobal('fetch', mockApi({ '/api/me': () => jsonResponse(200, CLIENT) }))
      renderAuthPage('login', '/connexion?google=profile')

      expect(await screen.findByText('Compte Google connecté. Il ne manque que votre numéro pour finaliser.')).toBeInTheDocument()
      expect(screen.getByLabelText('Numéro de téléphone')).toBeInTheDocument()
    })

    // Review finding: the signed-in arrival check ran once the session arrived, after the Google
    // effect had cleaned the URL, and replaced the Google notice with the login one.
    it('keeps the Google notice when the session arrives late', async () => {
      let answer: (r: Response) => void = () => undefined
      vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>((resolve) => (answer = resolve))))
      renderAuthPage('login', '/connexion?google=profile')

      expect(await screen.findByText('Compte Google connecté. Il ne manque que votre numéro pour finaliser.')).toBeInTheDocument()
      answer(jsonResponse(200, CLIENT))
      await new Promise((resolve) => setTimeout(resolve, 50))

      expect(screen.getByText('Compte Google connecté. Il ne manque que votre numéro pour finaliser.')).toBeInTheDocument()
      expect(screen.queryByText(/Votre compte n'a pas encore de numéro/)).not.toBeInTheDocument()
    })

    it('goes back to the page that asked for a session once signed in', async () => {
      vi.stubGlobal('fetch', mockApi({ '/api/me': () => jsonResponse(200, { ...CLIENT, phoneVerifiedAt: '2026-01-01T00:00:00Z' }) }))
      renderAuthPage('login', '/connexion?google=done&from=%2Fsalon-eclat')

      expect(await screen.findByText('Page du salon', {}, { timeout: 2500 })).toBeInTheDocument()
    })

    it('never follows a return path to another site', async () => {
      vi.stubGlobal('fetch', mockApi({ '/api/me': () => jsonResponse(200, { ...CLIENT, phoneVerifiedAt: '2026-01-01T00:00:00Z' }) }))
      renderAuthPage('login', '/connexion?google=done&from=%2F%2Fevil.example')

      expect(await screen.findByText('Mes rendez-vous', {}, { timeout: 2500 })).toBeInTheDocument()
    })

    it.each([
      ['email_taken', 'Un compte existe déjà avec cette adresse e-mail. Connectez-vous avec votre mot de passe.'],
      ['client_account', 'Ce compte Google est déjà un compte client. Pour inscrire votre entreprise, utilisez une autre adresse e-mail ou un autre compte Google.'],
      ['email_taken_pro', "Cette adresse a déjà un compte klnda. Si c'est votre compte entreprise, connectez-vous. Sinon, utilisez une autre adresse e-mail pour inscrire votre entreprise."],
      ['cancelled', 'Connexion avec Google annulée.'],
      ['failed', "La connexion avec Google n'a pas abouti. Réessayez."],
      ['something-unexpected', "La connexion avec Google n'a pas abouti. Réessayez."],
    ])('explains the outcome %s', async (outcome, message) => {
      renderAuthPage('login', `/connexion?google=${outcome}`)

      expect(await screen.findByText(message)).toBeInTheDocument()
      expect(screen.getByRole('heading', { level: 1, name: 'Bon retour.' })).toBeInTheDocument()
    })
  })

  describe('where a login leads', () => {
    // The defect: a client who had tried to open an espace pro page was sent there after login.
    it('does not send a client to the espace pro page they had tried to open', async () => {
      const user = userEvent.setup()
      let loggedIn = false
      vi.stubGlobal(
        'fetch',
        mockApi({
          '/api/auth/login': () => {
            loggedIn = true
            return jsonResponse(200, { nextStep: 'done' })
          },
          '/api/me': () =>
            loggedIn
              ? jsonResponse(200, { id: 'u1', role: 'client', fullName: 'Aïcha', email: 'aicha@klnda.cm', phoneVerifiedAt: '2026-12-01T00:00:00Z', hasBusiness: false })
              : jsonResponse(401, { error: { code: 'UNAUTHENTICATED' } }),
        }),
      )
      renderAuthPage('login', { pathname: '/connexion', state: { from: '/pro/demandes' } } as never)

      await user.type(screen.getByLabelText('Email'), 'aicha@klnda.cm')
      await user.type(screen.getByLabelText('Mot de passe'), 'password123')
      await user.click(screen.getByRole('button', { name: 'Se connecter' }))

      expect(await screen.findByText('Mes rendez-vous', {}, { timeout: 2500 })).toBeInTheDocument()
    })

    it('sends someone already signed in straight to their space', async () => {
      vi.stubGlobal(
        'fetch',
        mockApi({
          '/api/me': () => jsonResponse(200, { id: 'u1', role: 'client', fullName: 'Aïcha', email: 'aicha@klnda.cm', phoneVerifiedAt: '2026-12-01T00:00:00Z', hasBusiness: false }),
        }),
      )
      renderAuthPage('login')

      expect(await screen.findByText('Mes rendez-vous')).toBeInTheDocument()
    })
  })
})

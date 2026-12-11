import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import '../../i18n'
import { SessionProvider } from '../../providers/SessionProvider'
import { ThemeProvider } from '../../providers/ThemeProvider'
import { AdminSettingsPage } from './AdminSettingsPage'
import type { AdminAccount, AdminSettings, ContactMessage } from './lib/adminSettingsApi'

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
/** The account /api/me answers with; the team tab's tests sign in as the superadmin who manages it (§2). */
let signedIn: typeof ADMIN = ADMIN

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
  socials: { facebook: 'https://facebook.com/klnda', instagram: null, tiktok: null, linkedin: null, youtube: null, x: null, whatsapp: null },
}

const ADMINS: AdminAccount[] = [
  { id: 'a1', fullName: 'Celestine Abena', email: 'celestine@klnda.cm', role: 'superadmin', lastLoginAt: '2026-07-12T09:30:00.000Z', invitePending: false },
  { id: 'a2', fullName: 'Marthe Eyenga', email: 'marthe@klnda.cm', role: 'admin', lastLoginAt: null, invitePending: false },
]

const MESSAGES: ContactMessage[] = [
  {
    id: 'm1',
    name: 'Aline Mbarga',
    email: 'aline@exemple.cm',
    body: 'Bonjour,\nJe ne retrouve plus mon rendez-vous de jeudi.\nMerci.',
    status: 'new',
    receivedAt: '2026-07-14T08:05:00.000Z',
  },
  {
    id: 'm2',
    name: 'Paul Ntep',
    email: 'paul@exemple.cm',
    body: 'Bonjour,\nComment inscrire mon salon ?\nCordialement.',
    status: 'done',
    receivedAt: '2026-07-10T15:40:00.000Z',
  },
]

function defaultHandlers(overrides: Record<string, RouteHandler> = {}): Record<string, RouteHandler> {
  return {
    '/api/me': () => jsonResponse(200, signedIn),
    '/api/admin/settings': (info) =>
      info.method === 'PUT' ? jsonResponse(200, { ...SETTINGS, ...(info.body as object) }) : jsonResponse(200, SETTINGS),
    '/api/admin/admins': () => jsonResponse(200, { admins: ADMINS }),
    '/api/admin/contact-messages': () => jsonResponse(200, { messages: MESSAGES, unreadCount: 1 }),
    '/api/admin/contact-messages/m1': (info) => jsonResponse(200, { ...MESSAGES[0], status: (info.body as { status: string }).status }),
    '/api/admin/contact-messages/m2': (info) => jsonResponse(200, { ...MESSAGES[1], status: (info.body as { status: string }).status }),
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

  /**
   * The defect this guards. The server's requireAdmin accepts `admin` and `superadmin`
   * (server/src/lib/adminAuth.ts), and so does every other admin page — this one checked for
   * `admin` alone, so the superadmin was refused the platform's own prices and maintenance mode.
   *
   * It mattered more than a missing page: the superadmin is the only account that exists before
   * any admin has been invited, so a fresh deployment had nobody who could set a price.
   */
  it('lets a superadmin in, like every other admin screen and like the server', async () => {
    vi.stubGlobal('fetch', mockApi(defaultHandlers({ '/api/me': () => jsonResponse(200, { ...ADMIN, role: 'superadmin' }) })))
    renderPage()

    expect(await screen.findByLabelText('Prix mensuel')).toHaveValue('12000')
    expect(screen.queryByText(/réservée aux comptes administrateurs/i)).not.toBeInTheDocument()
  })

  it('still refuses an account that is neither', async () => {
    vi.stubGlobal('fetch', mockApi(defaultHandlers({ '/api/me': () => jsonResponse(200, { ...ADMIN, role: 'business_owner' }) })))
    renderPage()

    expect(await screen.findByText(/réservée aux comptes administrateurs/i)).toBeInTheDocument()
  })

  it('loads the three pricing fields, the trial and the public contact details', async () => {
    renderPage()

    expect(await screen.findByLabelText('Prix mensuel')).toHaveValue('12000')
    expect(screen.getByLabelText('Prix annuel')).toHaveValue('120000')
    expect(screen.getByLabelText('Réduction annuelle (calculée)')).toHaveTextContent('−17')
    expect(screen.getByLabelText('Durée')).toHaveValue('14')
    expect(screen.getByLabelText('Téléphone')).toHaveValue('+237 6 55 41 20 08')
    expect(screen.getByLabelText('E-mail')).toHaveValue('bonjour@klnda.cm')
  })

  // Decision of 2026-12-09: the badge is computed from the prices, never typed (migration 0027).
  describe('the yearly discount is computed', () => {
    it('shows the badge worked out from the prices, with the saving behind it', async () => {
      renderPage()

      // 12 × 12 000 = 144 000; 120 000 saves 24 000, 16.7 %, rounded up.
      expect(await screen.findByLabelText('Réduction annuelle (calculée)')).toHaveTextContent('−17')
      expect(screen.getByText(/L'annuel économise 24 000 FCFA sur douze mois, soit 17 %/)).toBeInTheDocument()
    })

    it('offers no field to type it in', async () => {
      renderPage()
      await screen.findByLabelText('Prix annuel')
      expect(screen.queryByRole('textbox', { name: /Réduction annuelle/ })).not.toBeInTheDocument()
    })

    it('follows the prices as they are typed, rounding up', async () => {
      const user = userEvent.setup()
      renderPage()
      const yearly = await screen.findByLabelText('Prix annuel')

      await user.clear(yearly)
      await user.type(yearly, '60000')

      // 84 000 saved over 144 000: 58.3 %, shown 59.
      expect(screen.getByLabelText('Réduction annuelle (calculée)')).toHaveTextContent('−59')
    })

    it('shows no discount when yearly saves nothing', async () => {
      const user = userEvent.setup()
      renderPage()
      const yearly = await screen.findByLabelText('Prix annuel')

      await user.clear(yearly)
      await user.type(yearly, '150000')

      expect(screen.getByText("L'annuel n'économise rien par rapport à douze mois : aucun badge n'est affiché.")).toBeInTheDocument()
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

    it('edits the social links and sends them on Enregistrer', async () => {
      const user = userEvent.setup()
      const fetchMock = mockApi(defaultHandlers())
      vi.stubGlobal('fetch', fetchMock)
      renderPage()
      const whatsapp = await screen.findByLabelText('WhatsApp')
      expect(screen.getByLabelText('Facebook')).toHaveValue('https://facebook.com/klnda')

      await user.type(whatsapp, 'https://wa.me/237690000000')
      await user.clear(screen.getByLabelText('Facebook'))
      await user.click(screen.getByRole('button', { name: 'Enregistrer les paramètres' }))

      expect(await screen.findByText('Paramètres enregistrés.')).toBeInTheDocument()
      const put = fetchMock.mock.calls.find((call) => (call[1] as RequestInit | undefined)?.method === 'PUT')
      expect(JSON.parse((put![1] as RequestInit).body as string).socials).toMatchObject({ whatsapp: 'https://wa.me/237690000000', facebook: '' })
    })

    it('marks the link the server refused, naming its network', async () => {
      const user = userEvent.setup()
      vi.stubGlobal(
        'fetch',
        mockApi(
          defaultHandlers({
            '/api/admin/settings': (info) =>
              info.method === 'PUT' ? jsonResponse(400, { error: { code: 'INVALID_SOCIAL_LINK', field: 'socials.instagram' } }) : jsonResponse(200, SETTINGS),
          }),
        ),
      )
      renderPage()
      const instagram = await screen.findByLabelText('Instagram')

      await user.type(instagram, 'https://facebook.com/klnda')
      await user.click(screen.getByRole('button', { name: 'Enregistrer les paramètres' }))

      expect(await screen.findByText(/doit mener directement à une page Instagram/)).toBeInTheDocument()
      expect(instagram).toHaveAttribute('aria-invalid', 'true')
      // Correcting the link clears the mark.
      await user.type(instagram, 'x')
      expect(screen.queryByText(/doit mener directement à une page Instagram/)).not.toBeInTheDocument()
    })

    it('does not count an emptied link as a change', async () => {
      const user = userEvent.setup()
      renderPage()
      const instagram = await screen.findByLabelText('Instagram')

      await user.type(instagram, 'a')
      await user.clear(instagram)

      expect(screen.getByRole('button', { name: 'Enregistrer les paramètres' })).toBeDisabled()
    })

    it('flags a link that does not start with https://', async () => {
      const user = userEvent.setup()
      renderPage()
      const tiktok = await screen.findByLabelText('TikTok')

      await user.type(tiktok, 'tiktok.com/@klnda')

      expect(tiktok).toHaveAttribute('aria-invalid', 'true')
      expect(screen.getByText('Le lien doit commencer par https://')).toBeInTheDocument()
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

  describe('Équipe Admin tab', () => {
    beforeEach(() => {
      signedIn = { ...ADMIN, role: 'superadmin' }
    })
    afterEach(() => {
      signedIn = ADMIN
    })

    // §2: an ordinary admin sees the team, not the controls to change it. The API refuses those
    // actions anyway; offering them would only lead to an error.
    it('shows an ordinary admin the team without the controls to change it', async () => {
      signedIn = ADMIN
      // A pending invitation, so the re-invite control would have something to show.
      vi.stubGlobal(
        'fetch',
        mockApi(defaultHandlers({ '/api/admin/admins': () => jsonResponse(200, { admins: [ADMINS[0]!, { ...ADMINS[1]!, invitePending: true }] }) })),
      )
      const user = userEvent.setup()
      renderPage()
      await openTeam(user)

      expect(screen.getByText('Marthe Eyenga')).toBeInTheDocument()
      expect(screen.getByText('Seul le superadmin peut ajouter, réinviter ou retirer un admin.')).toBeInTheDocument()
      expect(screen.queryByRole('button', { name: /Retirer/ })).not.toBeInTheDocument()
      expect(screen.queryByLabelText(/Code superadmin/)).not.toBeInTheDocument()
      expect(screen.getByText(/invitation en attente/)).toBeInTheDocument()
      expect(screen.queryByRole('button', { name: /Renvoyer l'invitation/ })).not.toBeInTheDocument()
    })

    async function openTeam(user: ReturnType<typeof userEvent.setup>) {
      await screen.findByLabelText('Prix mensuel')
      await user.click(screen.getByRole('tab', { name: /Équipe Admin/ }))
    }

    it('lists the admins with their role and last sign-in', async () => {
      const user = userEvent.setup()
      renderPage()
      await openTeam(user)

      expect(screen.getByText('Celestine Abena')).toBeInTheDocument()
      expect(screen.getByText('Superadmin')).toBeInTheDocument()
      expect(screen.getByText('Marthe Eyenga')).toBeInTheDocument()
      expect(screen.getByText('2 admins')).toBeInTheDocument()
      // The API's ISO instant, shown readable in the platform's time zone (Douala, UTC+1).
      expect(screen.getByText(/Dernière connexion : dim\. 12 juil\. · 10:30/)).toBeInTheDocument()
      expect(screen.queryByText(/2026-07-12T/)).not.toBeInTheDocument()
    })

    it('counts a single admin in the singular', async () => {
      vi.stubGlobal('fetch', mockApi(defaultHandlers({ '/api/admin/admins': () => jsonResponse(200, { admins: [ADMINS[0]!] }) })))
      const user = userEvent.setup()
      renderPage()
      await openTeam(user)

      expect(screen.getByText('1 admin')).toBeInTheDocument()
    })

    // §6.5: a new admin shows as "jamais connecté" until their first sign-in.
    it('marks an account that has never signed in', async () => {
      const user = userEvent.setup()
      renderPage()
      await openTeam(user)

      expect(screen.getByText(/jamais connecté/)).toBeInTheDocument()
    })

    // §6.5: a superadmin cannot be removed from the UI. The control is absent, not disabled.
    it('offers no remove control for a superadmin', async () => {
      const user = userEvent.setup()
      renderPage()
      await openTeam(user)

      expect(screen.getByRole('button', { name: 'Retirer Marthe Eyenga' })).toBeInTheDocument()
      expect(screen.queryByRole('button', { name: 'Retirer Celestine Abena' })).not.toBeInTheDocument()
    })

    // Asked on 2026-12-08: one click on the bin must not be enough.
    it('asks for confirmation, and cancelling removes nobody', async () => {
      const user = userEvent.setup()
      const fetchMock = mockApi(defaultHandlers({ '/api/admin/admins/a2': () => new Response(null, { status: 204 }) }))
      vi.stubGlobal('fetch', fetchMock)
      renderPage()
      await openTeam(user)

      await user.click(screen.getByRole('button', { name: 'Retirer Marthe Eyenga' }))

      expect(screen.getByRole('dialog', { name: "Retirer Marthe Eyenga de l'équipe ?" })).toBeInTheDocument()
      await user.click(screen.getByRole('button', { name: 'Annuler' }))
      expect(fetchMock.mock.calls.some((call) => (call[1] as RequestInit | undefined)?.method === 'DELETE')).toBe(false)
      expect(screen.getByText('Marthe Eyenga')).toBeInTheDocument()
    })

    it('removes an admin once confirmed, and says the access is revoked immediately', async () => {
      const user = userEvent.setup()
      vi.stubGlobal('fetch', mockApi(defaultHandlers({ '/api/admin/admins/a2': () => new Response(null, { status: 204 }) })))
      renderPage()
      await openTeam(user)

      await user.click(screen.getByRole('button', { name: 'Retirer Marthe Eyenga' }))
      await user.click(screen.getByRole('button', { name: "Retirer l'admin" }))

      expect(await screen.findByText('Admin retiré.')).toBeInTheDocument()
      expect(screen.getByText(/révoqué immédiatement/)).toBeInTheDocument()
      expect(screen.queryByText('Marthe Eyenga')).not.toBeInTheDocument()
    })

    it('creates an admin from a name, an e-mail and the superadmin code', async () => {
      const user = userEvent.setup()
      const fetchMock = mockApi(
        defaultHandlers({
          '/api/admin/admins': (info) =>
            info.method === 'POST'
              ? jsonResponse(200, {
                  admin: { id: 'a3', fullName: 'Serge Fomba', email: 'serge@klnda.cm', role: 'admin', lastLoginAt: null, invitePending: true },
                })
              : jsonResponse(200, { admins: ADMINS }),
        }),
      )
      vi.stubGlobal('fetch', fetchMock)
      renderPage()
      await openTeam(user)

      await user.type(screen.getByLabelText('Nom'), 'Serge Fomba')
      await user.type(screen.getByLabelText('E-mail'), 'serge@klnda.cm')
      await user.type(screen.getByLabelText(/Code superadmin/), 'KLNDA-2026')
      await user.click(screen.getByRole('button', { name: 'Créer le compte admin' }))

      expect(await screen.findByText('Admin créé.')).toBeInTheDocument()
      expect(screen.getByText('Serge Fomba')).toBeInTheDocument()
      const post = fetchMock.mock.calls.find((call) => (call[1] as RequestInit | undefined)?.method === 'POST')
      expect(JSON.parse((post![1] as RequestInit).body as string)).toEqual({
        fullName: 'Serge Fomba',
        email: 'serge@klnda.cm',
        superadminCode: 'KLNDA-2026',
      })
    })

    // The three errors of §6.5, checked in that order.
    it('asks for the name and e-mail before the code', async () => {
      const user = userEvent.setup()
      const fetchMock = mockApi(defaultHandlers())
      vi.stubGlobal('fetch', fetchMock)
      renderPage()
      await openTeam(user)

      await user.click(screen.getByRole('button', { name: 'Créer le compte admin' }))

      expect(await screen.findByRole('alert')).toHaveTextContent("Renseignez le nom et l'e-mail.")
      expect(fetchMock.mock.calls.some((call) => (call[1] as RequestInit | undefined)?.method === 'POST')).toBe(false)
    })

    it('refuses to submit without the superadmin code', async () => {
      const user = userEvent.setup()
      const fetchMock = mockApi(defaultHandlers())
      vi.stubGlobal('fetch', fetchMock)
      renderPage()
      await openTeam(user)

      await user.type(screen.getByLabelText('Nom'), 'Serge Fomba')
      await user.type(screen.getByLabelText('E-mail'), 'serge@klnda.cm')
      await user.click(screen.getByRole('button', { name: 'Créer le compte admin' }))

      expect(await screen.findByRole('alert')).toHaveTextContent('Code superadmin requis.')
      expect(fetchMock.mock.calls.some((call) => (call[1] as RequestInit | undefined)?.method === 'POST')).toBe(false)
    })

    it('reports a wrong code on the code field', async () => {
      const user = userEvent.setup()
      vi.stubGlobal(
        'fetch',
        mockApi(
          defaultHandlers({
            '/api/admin/admins': (info) =>
              info.method === 'POST'
                ? jsonResponse(403, { error: { code: 'SUPERADMIN_CODE_INVALID' } })
                : jsonResponse(200, { admins: ADMINS }),
          }),
        ),
      )
      renderPage()
      await openTeam(user)

      await user.type(screen.getByLabelText('Nom'), 'Serge Fomba')
      await user.type(screen.getByLabelText('E-mail'), 'serge@klnda.cm')
      await user.type(screen.getByLabelText(/Code superadmin/), 'MAUVAIS')
      await user.click(screen.getByRole('button', { name: 'Créer le compte admin' }))

      expect(await screen.findByRole('alert')).toHaveTextContent('Code superadmin incorrect.')
    })

    // The code is a platform secret (§6.5). It must not sit in the field waiting to be
    // resubmitted, nor stay on screen after a successful creation.
    it('clears the code field whatever the outcome', async () => {
      const user = userEvent.setup()
      vi.stubGlobal(
        'fetch',
        mockApi(
          defaultHandlers({
            '/api/admin/admins': (info) =>
              info.method === 'POST'
                ? jsonResponse(403, { error: { code: 'SUPERADMIN_CODE_INVALID' } })
                : jsonResponse(200, { admins: ADMINS }),
          }),
        ),
      )
      renderPage()
      await openTeam(user)

      await user.type(screen.getByLabelText('Nom'), 'Serge Fomba')
      await user.type(screen.getByLabelText('E-mail'), 'serge@klnda.cm')
      const code = screen.getByLabelText(/Code superadmin/)
      await user.type(code, 'MAUVAIS')
      await user.click(screen.getByRole('button', { name: 'Créer le compte admin' }))

      await screen.findByRole('alert')
      expect(code).toHaveValue('')
    })

    it('masks the superadmin code as it is typed', async () => {
      const user = userEvent.setup()
      renderPage()
      await openTeam(user)

      expect(screen.getByLabelText(/Code superadmin/)).toHaveAttribute('type', 'password')
    })

    // A mistyped code is hard to spot behind dots; the eye shows it on demand, and only then.
    it('shows the code on demand, and masks it again once submitted', async () => {
      const user = userEvent.setup()
      vi.stubGlobal(
        'fetch',
        mockApi(
          defaultHandlers({
            '/api/admin/admins': (info) =>
              info.method === 'POST'
                ? jsonResponse(403, { error: { code: 'SUPERADMIN_CODE_INVALID' } })
                : jsonResponse(200, { admins: ADMINS }),
          }),
        ),
      )
      renderPage()
      await openTeam(user)
      const code = screen.getByLabelText(/Code superadmin/)

      await user.click(screen.getByRole('button', { name: 'Afficher le code' }))
      expect(code).toHaveAttribute('type', 'text')
      await user.click(screen.getByRole('button', { name: 'Masquer le code' }))
      expect(code).toHaveAttribute('type', 'password')

      await user.click(screen.getByRole('button', { name: 'Afficher le code' }))
      await user.type(screen.getByLabelText('Nom'), 'Serge Fomba')
      await user.type(screen.getByLabelText('E-mail'), 'serge@klnda.cm')
      await user.type(code, 'MAUVAIS')
      await user.click(screen.getByRole('button', { name: 'Créer le compte admin' }))

      await screen.findByRole('alert')
      expect(code).toHaveAttribute('type', 'password')
    })

    it('says when the code is locked after too many attempts', async () => {
      const user = userEvent.setup()
      vi.stubGlobal(
        'fetch',
        mockApi(
          defaultHandlers({
            '/api/admin/admins': (info) =>
              info.method === 'POST'
                ? jsonResponse(429, { error: { code: 'SUPERADMIN_CODE_RATE_LIMITED', field: 'superadminCode' } })
                : jsonResponse(200, { admins: ADMINS }),
          }),
        ),
      )
      renderPage()
      await openTeam(user)

      await user.type(screen.getByLabelText('Nom'), 'Serge Fomba')
      await user.type(screen.getByLabelText('E-mail'), 'serge@klnda.cm')
      await user.type(screen.getByLabelText(/Code superadmin/), 'KLNDA-2026')
      await user.click(screen.getByRole('button', { name: 'Créer le compte admin' }))

      expect(await screen.findByRole('alert')).toHaveTextContent("Trop d'essais. Réessayez dans 15 minutes.")
    })

    // Before, any failure other than a refused code vanished: the form cleared and nothing said why.
    it('says when the address already has an account', async () => {
      const user = userEvent.setup()
      vi.stubGlobal(
        'fetch',
        mockApi(
          defaultHandlers({
            '/api/admin/admins': (info) =>
              info.method === 'POST'
                ? jsonResponse(409, { error: { code: 'EMAIL_TAKEN', field: 'email' } })
                : jsonResponse(200, { admins: ADMINS }),
          }),
        ),
      )
      renderPage()
      await openTeam(user)

      await user.type(screen.getByLabelText('Nom'), 'Serge Fomba')
      await user.type(screen.getByLabelText('E-mail'), 'marthe@klnda.cm')
      await user.type(screen.getByLabelText(/Code superadmin/), 'KLNDA-2026')
      await user.click(screen.getByRole('button', { name: 'Créer le compte admin' }))

      expect(await screen.findByText('Adresse déjà utilisée.')).toBeInTheDocument()
    })

    describe('resending an invitation', () => {
      const PENDING: AdminAccount[] = [ADMINS[0]!, { ...ADMINS[1]!, invitePending: true }]

      function reinviteHandlers(reinvite: RouteHandler) {
        return defaultHandlers({
          '/api/admin/admins': () => jsonResponse(200, { admins: PENDING }),
          '/api/admin/admins/a2/reinvite': reinvite,
        })
      }

      it('is offered only for an admin whose invitation is pending', async () => {
        const user = userEvent.setup()
        vi.stubGlobal('fetch', mockApi(reinviteHandlers(() => jsonResponse(200, {}))))
        renderPage()
        await openTeam(user)

        expect(screen.getByRole('button', { name: "Renvoyer l'invitation à Marthe Eyenga" })).toBeInTheDocument()
        expect(screen.queryByRole('button', { name: "Renvoyer l'invitation à Celestine Abena" })).not.toBeInTheDocument()
        expect(screen.getByText(/invitation en attente/)).toBeInTheDocument()
      })

      it('sends the superadmin code and confirms the new invitation', async () => {
        const user = userEvent.setup()
        const fetchMock = mockApi(reinviteHandlers(() => jsonResponse(200, { admin: PENDING[1] })))
        vi.stubGlobal('fetch', fetchMock)
        renderPage()
        await openTeam(user)

        await user.click(screen.getByRole('button', { name: "Renvoyer l'invitation à Marthe Eyenga" }))
        expect(screen.getByText(/marthe@klnda\.cm\. L'ancien cessera de fonctionner/)).toBeInTheDocument()
        // The panel sits in the list, above the creation form, so its field comes first.
        const [panelCode] = screen.getAllByLabelText(/Code superadmin/)
        await user.type(panelCode!, 'KLNDA-2026')
        await user.click(screen.getByRole('button', { name: 'Envoyer' }))

        expect(await screen.findByText('Invitation renvoyée.')).toBeInTheDocument()
        const call = fetchMock.mock.calls.find((c) => String(c[0]).endsWith('/api/admin/admins/a2/reinvite'))
        expect(JSON.parse((call![1] as RequestInit).body as string)).toEqual({ superadminCode: 'KLNDA-2026' })
        expect(screen.queryByRole('button', { name: 'Envoyer' })).not.toBeInTheDocument()
      })

      it('refuses to send without the code', async () => {
        const user = userEvent.setup()
        const fetchMock = mockApi(reinviteHandlers(() => jsonResponse(200, { admin: PENDING[1] })))
        vi.stubGlobal('fetch', fetchMock)
        renderPage()
        await openTeam(user)

        await user.click(screen.getByRole('button', { name: "Renvoyer l'invitation à Marthe Eyenga" }))
        await user.click(screen.getByRole('button', { name: 'Envoyer' }))

        expect(await screen.findByRole('alert')).toHaveTextContent('Code superadmin requis.')
        expect(fetchMock.mock.calls.some((c) => String(c[0]).endsWith('/reinvite'))).toBe(false)
      })

      it('shows a wrong code on the field, keeps the panel open and clears the code', async () => {
        const user = userEvent.setup()
        vi.stubGlobal(
          'fetch',
          mockApi(reinviteHandlers(() => jsonResponse(400, { error: { code: 'SUPERADMIN_CODE_INVALID', field: 'superadminCode' } }))),
        )
        renderPage()
        await openTeam(user)

        await user.click(screen.getByRole('button', { name: "Renvoyer l'invitation à Marthe Eyenga" }))
        // The panel sits in the list, above the creation form, so its field comes first.
        const [panelCode] = screen.getAllByLabelText(/Code superadmin/)
        await user.type(panelCode!, 'MAUVAIS')
        await user.click(screen.getByRole('button', { name: 'Envoyer' }))

        expect(await screen.findByRole('alert')).toHaveTextContent('Code superadmin incorrect.')
        expect(panelCode).toHaveValue('')
        expect(panelCode).toHaveAttribute('type', 'password')
      })

      it('says to wait when an invitation just went out', async () => {
        const user = userEvent.setup()
        vi.stubGlobal('fetch', mockApi(reinviteHandlers(() => jsonResponse(429, { error: { code: 'ADMIN_INVITE_TOO_SOON' } }))))
        renderPage()
        await openTeam(user)

        await user.click(screen.getByRole('button', { name: "Renvoyer l'invitation à Marthe Eyenga" }))
        // The panel sits in the list, above the creation form, so its field comes first.
        const [panelCode] = screen.getAllByLabelText(/Code superadmin/)
        await user.type(panelCode!, 'KLNDA-2026')
        await user.click(screen.getByRole('button', { name: 'Envoyer' }))

        expect(await screen.findByText('Invitation déjà envoyée.')).toBeInTheDocument()
      })

      it('removes the offer when the admin activated their account meanwhile', async () => {
        const user = userEvent.setup()
        vi.stubGlobal('fetch', mockApi(reinviteHandlers(() => jsonResponse(409, { error: { code: 'ADMIN_ALREADY_ACTIVE' } }))))
        renderPage()
        await openTeam(user)

        await user.click(screen.getByRole('button', { name: "Renvoyer l'invitation à Marthe Eyenga" }))
        // The panel sits in the list, above the creation form, so its field comes first.
        const [panelCode] = screen.getAllByLabelText(/Code superadmin/)
        await user.type(panelCode!, 'KLNDA-2026')
        await user.click(screen.getByRole('button', { name: 'Envoyer' }))

        expect(await screen.findByText('Compte déjà activé.')).toBeInTheDocument()
        expect(screen.queryByRole('button', { name: "Renvoyer l'invitation à Marthe Eyenga" })).not.toBeInTheDocument()
      })
    })
  })

  describe('Messages Contact tab', () => {
    async function openMessages(user: ReturnType<typeof userEvent.setup>) {
      await screen.findByLabelText('Prix mensuel')
      await user.click(screen.getByRole('tab', { name: /Messages Contact/ }))
    }

    it('badges the unread count on the tab before it is even opened', async () => {
      renderPage()
      await screen.findByLabelText('Prix mensuel')

      expect(screen.getByRole('tab', { name: /Messages Contact/ })).toHaveTextContent('1')
    })

    it('lists the messages with their status and a body preview', async () => {
      const user = userEvent.setup()
      renderPage()
      await openMessages(user)

      expect(screen.getByText('Aline Mbarga')).toBeInTheDocument()
      expect(screen.getByText('Je ne retrouve plus mon rendez-vous de jeudi.')).toBeInTheDocument()
      expect(screen.getByText('Nouveau')).toBeInTheDocument()
      expect(screen.getByText('Traité')).toBeInTheDocument()
      // The API's ISO instant, shown readable in the platform's time zone.
      expect(screen.getByText('mar. 14 juil. · 09:05')).toBeInTheDocument()
      expect(screen.queryByText(/2026-07-14T/)).not.toBeInTheDocument()
    })

    it('filters down to the unread messages', async () => {
      const user = userEvent.setup()
      renderPage()
      await openMessages(user)

      await user.click(screen.getByRole('button', { name: 'Non lus' }))

      expect(screen.getByText('Aline Mbarga')).toBeInTheDocument()
      expect(screen.queryByText('Paul Ntep')).not.toBeInTheDocument()
    })

    // §13.3: opening a message moves it from new to read on its own, with no action from the
    // admin and no confirmation, because they asked to read it rather than to restatus it.
    it('marks a new message as read simply by opening it', async () => {
      const user = userEvent.setup()
      const fetchMock = mockApi(defaultHandlers())
      vi.stubGlobal('fetch', fetchMock)
      renderPage()
      await openMessages(user)

      await user.click(screen.getByText('Aline Mbarga'))

      await waitFor(() => {
        const patch = fetchMock.mock.calls.find((call) => (call[1] as RequestInit | undefined)?.method === 'PATCH')
        expect(patch).toBeDefined()
        expect(JSON.parse((patch![1] as RequestInit).body as string)).toEqual({ status: 'read' })
      })
      expect(screen.queryByText('Message mis à jour.')).not.toBeInTheDocument()
    })

    it('shows the full body and a mailto reply in the detail view', async () => {
      const user = userEvent.setup()
      renderPage()
      await openMessages(user)

      await user.click(screen.getByText('Aline Mbarga'))

      expect(await screen.findByText(/Je ne retrouve plus mon rendez-vous de jeudi\./)).toBeInTheDocument()
      expect(screen.getByRole('link', { name: 'Répondre par e-mail' })).toHaveAttribute('href', 'mailto:aline@exemple.cm')
      expect(screen.getByRole('button', { name: 'Retour aux messages' })).toBeInTheDocument()
    })

    it('marks a message as handled and confirms it', async () => {
      const user = userEvent.setup()
      renderPage()
      await openMessages(user)
      await user.click(screen.getByText('Aline Mbarga'))

      await user.click(await screen.findByRole('button', { name: 'Marquer comme traité' }))

      expect(await screen.findByText('Message mis à jour.')).toBeInTheDocument()
      expect(screen.getByText(/enregistré dans le journal/)).toBeInTheDocument()
    })

    it('goes back to the list', async () => {
      const user = userEvent.setup()
      renderPage()
      await openMessages(user)
      await user.click(screen.getByText('Aline Mbarga'))

      await user.click(await screen.findByRole('button', { name: 'Retour aux messages' }))

      expect(screen.getByRole('button', { name: 'Non lus' })).toBeInTheDocument()
    })

    it('shows the empty state when a filter matches nothing', async () => {
      const user = userEvent.setup()
      vi.stubGlobal(
        'fetch',
        mockApi(defaultHandlers({ '/api/admin/contact-messages': () => jsonResponse(200, { messages: [], unreadCount: 0 }) })),
      )
      renderPage()
      await openMessages(user)

      expect(screen.getByText('Aucun message')).toBeInTheDocument()
      expect(screen.getByText(/page Contact publique/)).toBeInTheDocument()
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

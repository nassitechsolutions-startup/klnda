import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import '../../i18n'
import { PublicSettingsProvider } from '../../providers/PublicSettingsProvider'
import { ThemeProvider } from '../../providers/ThemeProvider'
import { DEFAULT_PUBLIC_SETTINGS, jsonResponse, mockApi } from '../../test/apiMock'
import { StaticPage } from './StaticPage'

function renderRoute(path: string) {
  return render(
    <ThemeProvider>
      <PublicSettingsProvider>
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route path="/contact" element={<StaticPage page="contact" />} />
            <Route path="/faq" element={<StaticPage page="faq" />} />
            <Route path="/aide-entreprises" element={<StaticPage page="help" />} />
            <Route path="/cgu" element={<StaticPage page="cgu" />} />
            <Route path="/confidentialite" element={<StaticPage page="privacy" />} />
            <Route path="/cookies" element={<StaticPage page="cookies" />} />
          </Routes>
        </MemoryRouter>
      </PublicSettingsProvider>
    </ThemeProvider>,
  )
}

// Every page reads the public settings on mount (PublicSettingsProvider). Without a stub, the tests
// that do not stub fetch themselves sent a real request to nowhere; it failed after the test file's
// DOM was torn down, and the late rejection surfaced as "window is not defined", failing CI at
// random. The contact tests below install their own stub, which replaces this one.
beforeEach(() => {
  vi.stubGlobal('fetch', mockApi({ '/api/settings/public': () => jsonResponse(200, DEFAULT_PUBLIC_SETTINGS) }))
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('StaticPage — contact', () => {
  beforeEach(() => {
    localStorage.clear()
  })

  async function fillForm(user: ReturnType<typeof userEvent.setup>) {
    await user.type(screen.getByLabelText('Nom'), 'Marie Ekwalla')
    await user.type(screen.getByLabelText('E-mail'), 'marie@exemple.cm')
    await user.type(screen.getByLabelText('Message'), 'Une question sur ma réservation.')
  }

  it('posts the message and shows the sent confirmation', async () => {
    const fetchMock = mockApi({
      '/api/settings/public': () => jsonResponse(200, DEFAULT_PUBLIC_SETTINGS),
      '/api/contact-messages': () => jsonResponse(201, { id: 'msg-1' }),
    })
    vi.stubGlobal('fetch', fetchMock)
    const user = userEvent.setup()
    renderRoute('/contact')

    const sendButton = screen.getByRole('button', { name: 'Envoyer le message' })
    expect(sendButton).toBeDisabled()

    await fillForm(user)
    expect(sendButton).toBeEnabled()

    await user.click(sendButton)
    await waitFor(() => expect(screen.getByText('Message envoyé.')).toBeInTheDocument())

    // Trimmed, and carrying the three fields the server's own schema requires — nothing else.
    const posted = fetchMock.mock.calls.find((call) => String(call[0]).includes('/api/contact-messages'))
    expect(posted).toBeDefined()
    expect(JSON.parse(String((posted![1] as RequestInit).body))).toEqual({
      name: 'Marie Ekwalla',
      email: 'marie@exemple.cm',
      body: 'Une question sur ma réservation.',
    })

    await user.click(screen.getByRole('button', { name: 'Écrire un autre message' }))
    expect(screen.getByRole('button', { name: 'Envoyer le message' })).toBeDisabled()
  })

  // §10.4/§13.3: the phone, e-mail and address are admin-editable settings, so the page must read
  // them rather than ship a copy that goes stale the moment an admin changes one.
  it('shows the contact details from the settings row', async () => {
    vi.stubGlobal(
      'fetch',
      mockApi({
        '/api/settings/public': () =>
          jsonResponse(200, {
            ...DEFAULT_PUBLIC_SETTINGS,
            contact: { phone: '+237 6 00 00 00 00', email: 'nouveau@klnda.cm', address: 'Avenue de l\'Indépendance, Yaoundé' },
          }),
      }),
    )
    renderRoute('/contact')

    expect(await screen.findByText('+237 6 00 00 00 00')).toBeInTheDocument()
    expect(screen.getByText('nouveau@klnda.cm')).toBeInTheDocument()
  })

  // The per-IP ceiling is a real answer from the server (429 CONTACT_RATE_LIMITED), not a
  // hypothetical: it is the one write anyone on the internet can perform.
  it('explains a refused send and keeps what was typed', async () => {
    vi.stubGlobal(
      'fetch',
      mockApi({
        '/api/settings/public': () => jsonResponse(200, DEFAULT_PUBLIC_SETTINGS),
        '/api/contact-messages': () => jsonResponse(429, { error: { code: 'CONTACT_RATE_LIMITED' } }),
      }),
    )
    const user = userEvent.setup()
    renderRoute('/contact')

    await fillForm(user)
    await user.click(screen.getByRole('button', { name: 'Envoyer le message' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('Trop de messages envoyés depuis cette connexion.')
    // Retyping a message you just wrote because the server said "later" would be the worse bug.
    expect(screen.getByLabelText('Message')).toHaveValue('Une question sur ma réservation.')
  })

  it('reports an invalid address the server rejected', async () => {
    vi.stubGlobal(
      'fetch',
      mockApi({
        '/api/settings/public': () => jsonResponse(200, DEFAULT_PUBLIC_SETTINGS),
        '/api/contact-messages': () => jsonResponse(400, { error: { code: 'EMAIL_INVALID', field: 'email' } }),
      }),
    )
    const user = userEvent.setup()
    renderRoute('/contact')

    await fillForm(user)
    await user.click(screen.getByRole('button', { name: 'Envoyer le message' }))

    expect(await screen.findByRole('alert')).toHaveTextContent("Format d'e-mail invalide")
  })

  // A failed settings read must not be mistaken for "no contact details exist".
  it('says so when the settings read fails', async () => {
    vi.stubGlobal('fetch', mockApi({ '/api/settings/public': () => jsonResponse(500, { error: { code: 'INTERNAL_ERROR' } }) }))
    renderRoute('/contact')

    expect(await screen.findAllByText('Coordonnées indisponibles pour le moment.')).toHaveLength(3)
  })
})

describe('StaticPage — faq', () => {
  it('expands and collapses an answer on click', async () => {
    const user = userEvent.setup()
    renderRoute('/faq')

    const question = screen.getByText('Les créneaux affichés sont-ils réels ?')
    expect(screen.queryByText(/Les disponibilités viennent de l’agenda/)).not.toBeInTheDocument()

    await user.click(question)
    expect(screen.getByText(/Les disponibilités viennent de l’agenda/)).toBeInTheDocument()

    await user.click(question)
    expect(screen.queryByText(/Les disponibilités viennent de l’agenda/)).not.toBeInTheDocument()
  })
})

describe('StaticPage — help', () => {
  it('renders the four onboarding steps and links to contact', () => {
    renderRoute('/aide-entreprises')
    expect(screen.getByText('Créez le compte')).toBeInTheDocument()
    expect(screen.getByText('Partagez le lien')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Nous contacter' })).toHaveAttribute('href', '/contact')
  })
})

describe('StaticPage — legal', () => {
  it('renders the CGU document with its table of contents', () => {
    renderRoute('/cgu')
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Conditions générales d’utilisation')
    expect(screen.getByRole('link', { name: /Droit applicable/ })).toHaveAttribute('href', '#sec7')
  })

  it('renders the privacy document for /confidentialite', () => {
    renderRoute('/confidentialite')
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Politique de confidentialité')
  })

  it('renders the cookies document for /cookies', () => {
    renderRoute('/cookies')
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Politique cookies')
  })
})

describe('StaticPage — tabs', () => {
  it('highlights the current tab and links to the other pages', () => {
    renderRoute('/faq')
    // The tab bar renders first in the DOM, before the footer's own "Contact"/"CGU" links.
    expect(screen.getAllByRole('link', { name: /Contact/ })[0]).toHaveAttribute('href', '/contact')
    expect(screen.getAllByRole('link', { name: /CGU/ })[0]).toHaveAttribute('href', '/cgu')
  })
})

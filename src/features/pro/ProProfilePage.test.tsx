import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import '../../i18n'
import { SessionProvider } from '../../providers/SessionProvider'
import { ThemeProvider } from '../../providers/ThemeProvider'
import type { ProCalendar, ProVerification } from './lib/proApi'
import { ProProfilePage } from './ProProfilePage'

const navigateAway = vi.hoisted(() => vi.fn())
vi.mock('@/lib/browserNavigation', () => ({ navigateAway }))
// jsdom decodes no image and has no canvas: the browser glue is replaced, the geometry stays real.
vi.mock('@/lib/imageProcessing', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/imageProcessing')>()
  return {
    ...actual,
    loadImage: vi.fn(async (file: Blob) => {
      if (!file.type.startsWith('image/')) throw new actual.ImageDecodeError('not an image')
      return { naturalWidth: 4000, naturalHeight: 3000 } as HTMLImageElement
    }),
    renderImage: vi.fn(async () => new Blob(['framed'], { type: 'image/jpeg' })),
  }
})

type RequestInfo_ = { method: string; body: unknown; isFormData: boolean }
type RouteHandler = (info: RequestInfo_) => Response

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}

function mockApi(handlers: Record<string, RouteHandler>) {
  return vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(typeof input === 'string' ? input : input.toString())
    const handler = handlers[url.pathname]
    if (!handler) throw new Error(`Unhandled request in test: ${url.pathname}`)
    const isFormData = init?.body instanceof FormData
    const body: unknown = init?.body && !isFormData ? JSON.parse(init.body as string) : undefined
    return handler({ method: init?.method ?? 'GET', body, isFormData })
  })
}

const OWNER = { id: 'u1', role: 'business_owner', fullName: 'Chantal Mballa', email: 'contact@saloneclat.cm', phoneVerifiedAt: null }

const PROFILE = {
  name: 'Salon Éclat',
  categorySlug: 'coiffure',
  address: '12 rue des Palmiers',
  area: 'Akwa',
  city: 'Douala',
  phone: '+237699000111',
  email: 'contact@saloneclat.cm',
  logoUrl: null,
  bannerUrl: null,
  slug: 'salon-eclat',
}

const QR_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg=='

const BOOKING_LINK = {
  url: 'https://klnda.cm/salon-eclat',
  qrPngDataUrl: QR_DATA_URL,
  whatsappText: 'Réservez chez Salon Éclat : https://klnda.cm/salon-eclat',
}

const VERIFICATION: ProVerification = {
  status: 'VALIDE',
  reason: null,
  statusDate: '2026-06-12T09:00:00.000Z',
  documents: [
    { kind: 'RCCM', filename: 'rccm-salon-eclat.pdf', url: 'https://storage.test/rccm?sig=abc' },
    { kind: 'NIU', filename: 'niu-salon-eclat.pdf', url: 'https://storage.test/niu?sig=def' },
  ],
}

const CALENDAR: ProCalendar = { state: 'off', accountEmail: null, calendarName: null, needsCalendarChoice: false }

const CATEGORIES = {
  categories: [
    { id: 1, slug: 'coiffure', nameFr: 'Coiffure', nameEn: 'Hair', icon: 'scissors' },
    { id: 2, slug: 'onglerie', nameFr: 'Onglerie', nameEn: 'Nails', icon: 'hand' },
  ],
}

function defaultHandlers(overrides: Record<string, RouteHandler> = {}): Record<string, RouteHandler> {
  return {
    '/api/me': () => jsonResponse(200, OWNER),
    '/api/businesses/categories': () => jsonResponse(200, CATEGORIES),
    '/api/pro/profile': (info) => (info.method === 'PUT' ? jsonResponse(200, { ...PROFILE, ...(info.body as object) }) : jsonResponse(200, PROFILE)),
    '/api/pro/booking-link': () => jsonResponse(200, BOOKING_LINK),
    '/api/pro/verification': () => jsonResponse(200, VERIFICATION),
    '/api/pro/calendar': () => jsonResponse(200, CALENDAR),
    ...overrides,
  }
}

function renderPage(path = '/pro/profil') {
  return render(
    <ThemeProvider>
      <SessionProvider>
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route path="/pro/profil" element={<ProProfilePage />} />
            <Route path="/connexion" element={<p>login screen</p>} />
          </Routes>
        </MemoryRouter>
      </SessionProvider>
    </ThemeProvider>,
  )
}

describe('ProProfilePage', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  describe('read mode', () => {
    beforeEach(() => {
      vi.stubGlobal('fetch', mockApi(defaultHandlers()))
    })

    it('shows the six business fields with the category rendered as its label', async () => {
      renderPage()

      expect(await screen.findByText('Salon Éclat')).toBeInTheDocument()
      expect(screen.getByText('12 rue des Palmiers')).toBeInTheDocument()
      expect(screen.getByText('Akwa')).toBeInTheDocument()
      expect(screen.getByText('+237699000111')).toBeInTheDocument()
      expect(screen.getByText('contact@saloneclat.cm')).toBeInTheDocument()
      // The API carries a slug; the user must never see it.
      expect(screen.getByText('Coiffure')).toBeInTheDocument()
      expect(screen.queryByText('coiffure')).not.toBeInTheDocument()
    })

    // The mockup opens in read mode on purpose: these fields are what a client sees on the
    // public page, so a stray keystroke must not be able to change the business's phone number.
    it('is not editable until Modifier is pressed', async () => {
      renderPage()
      await screen.findByText('Salon Éclat')

      expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Modifier' })).toBeInTheDocument()
      expect(screen.queryByRole('button', { name: 'Enregistrer' })).not.toBeInTheDocument()
    })

    it('states that the information is public', async () => {
      renderPage()

      expect(await screen.findByText(/visibles sur votre page publique/)).toBeInTheDocument()
    })
  })

  describe('edit mode', () => {
    beforeEach(() => {
      vi.stubGlobal('fetch', mockApi(defaultHandlers()))
    })

    it('saves the edited fields and returns to read mode', async () => {
      const user = userEvent.setup()
      renderPage()
      await screen.findByText('Salon Éclat')

      await user.click(screen.getByRole('button', { name: 'Modifier' }))
      const nameField = screen.getByRole('textbox', { name: "Nom de l'entreprise" })
      await user.clear(nameField)
      await user.type(nameField, 'Salon Éclat Akwa')
      await user.click(screen.getByRole('button', { name: 'Enregistrer' }))

      expect(await screen.findByText('Profil enregistré.')).toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Modifier' })).toBeInTheDocument()
      expect(screen.getByText('Salon Éclat Akwa')).toBeInTheDocument()
    })

    it('sends only the editable fields, never the slug or the image urls', async () => {
      const user = userEvent.setup()
      const fetchMock = mockApi(defaultHandlers())
      vi.stubGlobal('fetch', fetchMock)
      renderPage()
      await screen.findByText('Salon Éclat')

      await user.click(screen.getByRole('button', { name: 'Modifier' }))
      await user.click(screen.getByRole('button', { name: 'Enregistrer' }))
      await screen.findByText('Profil enregistré.')

      const put = fetchMock.mock.calls.find((call) => (call[1] as RequestInit | undefined)?.method === 'PUT')
      expect(put).toBeDefined()
      const sent = JSON.parse((put![1] as RequestInit).body as string)
      expect(Object.keys(sent).sort()).toEqual(['address', 'area', 'categoryOther', 'categorySlug', 'email', 'name', 'phone'])
    })

    // The public booking link is built from the slug and may already be printed on flyers
    // (spec §9.2), so the screen must not offer a way to change it.
    it('does not expose the booking slug as an editable field', async () => {
      const user = userEvent.setup()
      renderPage()
      await screen.findByText('Salon Éclat')

      await user.click(screen.getByRole('button', { name: 'Modifier' }))

      expect(screen.queryByDisplayValue('salon-eclat')).not.toBeInTheDocument()
    })

    it('abandons the edits on Annuler', async () => {
      const user = userEvent.setup()
      renderPage()
      await screen.findByText('Salon Éclat')

      await user.click(screen.getByRole('button', { name: 'Modifier' }))
      const nameField = screen.getByRole('textbox', { name: "Nom de l'entreprise" })
      await user.clear(nameField)
      await user.type(nameField, 'Autre nom')
      await user.click(screen.getByRole('button', { name: 'Annuler' }))

      expect(screen.getByText('Salon Éclat')).toBeInTheDocument()
      expect(screen.queryByText('Autre nom')).not.toBeInTheDocument()
    })

    it('blocks the save on an empty required field and names the field', async () => {
      const user = userEvent.setup()
      const fetchMock = mockApi(defaultHandlers())
      vi.stubGlobal('fetch', fetchMock)
      renderPage()
      await screen.findByText('Salon Éclat')

      await user.click(screen.getByRole('button', { name: 'Modifier' }))
      await user.clear(screen.getByRole('textbox', { name: 'Adresse' }))
      await user.click(screen.getByRole('button', { name: 'Enregistrer' }))

      expect(await screen.findByRole('alert')).toHaveTextContent('Ce champ est obligatoire.')
      expect(fetchMock.mock.calls.some((call) => (call[1] as RequestInit | undefined)?.method === 'PUT')).toBe(false)
    })

    it('blocks the save on a malformed e-mail', async () => {
      const user = userEvent.setup()
      renderPage()
      await screen.findByText('Salon Éclat')

      await user.click(screen.getByRole('button', { name: 'Modifier' }))
      const emailField = screen.getByRole('textbox', { name: 'Email' })
      await user.clear(emailField)
      await user.type(emailField, 'pas-une-adresse')
      await user.click(screen.getByRole('button', { name: 'Enregistrer' }))

      expect(await screen.findByRole('alert')).toHaveTextContent('Adresse e-mail invalide.')
    })

    it('lets the category be changed through the select', async () => {
      const user = userEvent.setup()
      renderPage()
      await screen.findByText('Salon Éclat')

      await user.click(screen.getByRole('button', { name: 'Modifier' }))
      await user.selectOptions(screen.getByRole('combobox', { name: 'Catégorie' }), 'onglerie')
      await user.click(screen.getByRole('button', { name: 'Enregistrer' }))

      expect(await screen.findByText('Onglerie')).toBeInTheDocument()
    })
  })

  describe('read-only subscription', () => {
    // spec §9.7: every /api/pro write is refused while the subscription is cut. The screen has to
    // explain that rather than show a generic failure.
    it('explains that the space is read-only when the save is refused', async () => {
      const user = userEvent.setup()
      vi.stubGlobal(
        'fetch',
        mockApi(
          defaultHandlers({
            '/api/pro/profile': (info) =>
              info.method === 'PUT' ? jsonResponse(403, { error: { code: 'READ_ONLY' } }) : jsonResponse(200, PROFILE),
          }),
        ),
      )
      renderPage()
      await screen.findByText('Salon Éclat')

      await user.click(screen.getByRole('button', { name: 'Modifier' }))
      await user.click(screen.getByRole('button', { name: 'Enregistrer' }))

      expect(await screen.findByText('Action impossible en lecture seule.')).toBeInTheDocument()
      expect(screen.getByText(/Lecture seule/)).toBeInTheDocument()
    })
  })

  describe('images', () => {
    beforeEach(() => {
      vi.stubGlobal('fetch', mockApi(defaultHandlers()))
    })

    it('says any photo works and is framed to the shape shown', async () => {
      renderPage()

      expect(await screen.findByText(/vous la cadrez au carré/)).toBeInTheDocument()
      expect(screen.getByText(/vous la cadrez en largeur \(16:5\)/)).toBeInTheDocument()
      expect(screen.getByText('1600 × 500 px · 16:5')).toBeInTheDocument()
    })

    // Before: only an exact JPEG/PNG of the right proportions was accepted, which a phone photo
    // never is. Now any photo is taken and framed.
    it('accepts any photo from the phone on the file inputs', async () => {
      renderPage()
      await screen.findByText('Salon Éclat')

      for (const input of document.querySelectorAll('input[type="file"]')) {
        expect(input).toHaveAttribute('accept', 'image/*')
      }
    })

    // The accept attribute filters the file dialog, but it is not a control: a drag-and-drop or
    // a crafted request gets past it. A file that is not an image is refused locally and never
    // reaches the API.
    it('refuses a file that is not an image, and sends nothing', async () => {
      const user = userEvent.setup({ applyAccept: false })
      const fetchMock = mockApi(defaultHandlers())
      vi.stubGlobal('fetch', fetchMock)
      renderPage()
      await screen.findByText('Salon Éclat')

      const [bannerInput] = document.querySelectorAll<HTMLInputElement>('input[type="file"]')
      await user.upload(bannerInput!, new File(['%PDF-1.7'], 'banniere.pdf', { type: 'application/pdf' }))

      expect(await screen.findByText(/Cette image ne peut pas être lue/)).toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Utiliser cette image' })).toBeDisabled()
      expect(fetchMock.mock.calls.some((call) => String(call[0]).includes('/banner'))).toBe(false)
    })

    it('frames a heavy 4:3 phone photo to the banner and sends the framed image', async () => {
      const user = userEvent.setup()
      const fetchMock = mockApi(defaultHandlers())
      vi.stubGlobal('fetch', fetchMock)
      renderPage()
      await screen.findByText('Salon Éclat')

      const phonePhoto = new File([new Uint8Array(6 * 1024 * 1024)], 'IMG_2041.jpg', { type: 'image/jpeg' })
      const [bannerInput] = document.querySelectorAll<HTMLInputElement>('input[type="file"]')
      await user.upload(bannerInput!, phonePhoto)

      expect(await screen.findByRole('dialog', { name: 'Cadrer la bannière' })).toBeInTheDocument()
      await user.click(await screen.findByRole('button', { name: 'Utiliser cette image' }))

      await waitFor(() => expect(fetchMock.mock.calls.some((call) => String(call[0]).includes('/banner'))).toBe(true))
      expect(screen.queryByText(/Fichier trop lourd/)).not.toBeInTheDocument()
    })
  })

  describe('booking link', () => {
    beforeEach(() => {
      vi.stubGlobal('fetch', mockApi(defaultHandlers()))
    })

    it('shows the public link, the QR and the sharing hint', async () => {
      renderPage()

      expect(await screen.findByText('https://klnda.cm/salon-eclat')).toBeInTheDocument()
      expect(screen.getByText(/Partagez ce lien sur WhatsApp/)).toBeInTheDocument()
      expect(screen.getByRole('img', { name: /QR code menant à https:\/\/klnda\.cm\/salon-eclat/ })).toHaveAttribute('src', QR_DATA_URL)
      expect(screen.getByText('QR de réservation')).toBeInTheDocument()
    })

    it('copies the link to the clipboard and confirms it', async () => {
      const user = userEvent.setup()
      renderPage()
      await screen.findByText('https://klnda.cm/salon-eclat')

      await user.click(screen.getByRole('button', { name: 'Copier' }))

      expect(await navigator.clipboard.readText()).toBe('https://klnda.cm/salon-eclat')
      expect(await screen.findByText('Lien copié.')).toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Copié' })).toBeInTheDocument()
    })

    // The clipboard is unavailable over plain HTTP and can be denied outright. Showing "Copié"
    // when nothing was copied is worse than showing nothing: the link is on screen either way.
    it('does not claim success when the clipboard is refused', async () => {
      const user = userEvent.setup()
      renderPage()
      await screen.findByText('https://klnda.cm/salon-eclat')
      vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValue(new Error('denied'))

      await user.click(screen.getByRole('button', { name: 'Copier' }))

      expect(screen.queryByText('Lien copié.')).not.toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Copier' })).toBeInTheDocument()
    })

    // The share text is composed server-side (§15 keeps copy out of the client); the panel only
    // has to encode it into the wa.me URL without mangling it.
    it('builds the WhatsApp share link from the server-composed text', async () => {
      renderPage()
      await screen.findByText('https://klnda.cm/salon-eclat')

      const share = screen.getByRole('link', { name: 'Partager sur WhatsApp' })
      expect(share).toHaveAttribute('href', `https://wa.me/?text=${encodeURIComponent(BOOKING_LINK.whatsappText)}`)
      expect(share).toHaveAttribute('target', '_blank')
      expect(share).toHaveAttribute('rel', 'noreferrer')
    })

    it('offers the QR as a direct download with a filename', async () => {
      renderPage()
      await screen.findByText('https://klnda.cm/salon-eclat')

      const download = screen.getByRole('link', { name: 'Télécharger le QR' })
      expect(download).toHaveAttribute('download', 'klnda-qr-salon-eclat.png')
      expect(download).toHaveAttribute('href', QR_DATA_URL)
    })

    // The link is secondary to the page. A failure there must not replace the profile with an
    // error state.
    it('keeps the rest of the profile usable when the link cannot be loaded', async () => {
      vi.stubGlobal(
        'fetch',
        mockApi(defaultHandlers({ '/api/pro/booking-link': () => jsonResponse(500, { error: { code: 'INTERNAL_ERROR' } }) })),
      )
      renderPage()

      expect(await screen.findByText('Salon Éclat')).toBeInTheDocument()
      expect(screen.queryByText('QR de réservation')).not.toBeInTheDocument()
      expect(screen.queryByText(/Une erreur est survenue/)).not.toBeInTheDocument()
    })
  })

  describe('verification status', () => {
    function withVerification(overrides: Partial<ProVerification>) {
      return mockApi(defaultHandlers({ '/api/pro/verification': () => jsonResponse(200, { ...VERIFICATION, ...overrides }) }))
    }

    it('shows the approved state with its date and no reason block', async () => {
      vi.stubGlobal('fetch', withVerification({ status: 'VALIDE' }))
      renderPage()

      expect(await screen.findByText('Validé')).toBeInTheDocument()
      // The API's ISO instant, shown as a date in the platform's time zone.
      expect(screen.getByText('12 juin 2026')).toBeInTheDocument()
      expect(screen.queryByText(/2026-06-12T/)).not.toBeInTheDocument()
      expect(screen.getByText(/Votre entreprise est vérifiée/)).toBeInTheDocument()
      expect(screen.queryByText('Motif du rejet')).not.toBeInTheDocument()
    })

    it('shows the pending state with the 48-working-hour promise', async () => {
      vi.stubGlobal('fetch', withVerification({ status: 'ATTENTE' }))
      renderPage()

      expect(await screen.findByText('En attente')).toBeInTheDocument()
      expect(screen.getByText(/48 heures ouvrées/)).toBeInTheDocument()
    })

    // §9.3: the rejection motive an admin had to supply is shown to the business, because it is
    // the only thing telling them what to fix before resending.
    it('shows the rejection reason and the three rejection actions', async () => {
      vi.stubGlobal('fetch', withVerification({ status: 'REJETE', reason: 'Le registre de commerce transmis est illisible.' }))
      renderPage()

      expect(await screen.findByText('Rejeté')).toBeInTheDocument()
      expect(screen.getByText('Motif du rejet')).toBeInTheDocument()
      expect(screen.getByText('Le registre de commerce transmis est illisible.')).toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Renvoyer mon dossier' })).toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Voir mes justificatifs' })).toBeInTheDocument()
      expect(screen.getByRole('link', { name: 'Contacter le support' })).toHaveAttribute('href', '/contact')
    })

    // A suspension is lifted by an admin, never by resending the file (§9.4).
    it('offers support only on a suspension', async () => {
      vi.stubGlobal('fetch', withVerification({ status: 'SUSPENDU', reason: 'Signalements répétés.' }))
      renderPage()

      expect(await screen.findByText('Suspendu')).toBeInTheDocument()
      expect(screen.getByRole('link', { name: 'Contacter le support' })).toBeInTheDocument()
      expect(screen.queryByRole('button', { name: 'Renvoyer mon dossier' })).not.toBeInTheDocument()
      expect(screen.queryByRole('button', { name: 'Voir mes justificatifs' })).not.toBeInTheDocument()
    })

    it('does not offer resubmission on an approved file', async () => {
      vi.stubGlobal('fetch', withVerification({ status: 'VALIDE' }))
      renderPage()
      await screen.findByText('Validé')

      expect(screen.queryByRole('button', { name: 'Renvoyer mon dossier' })).not.toBeInTheDocument()
    })

    // §9.3: the resubmission moves the file back to ATTENTE with no admin action.
    it('resubmits and lands back in the pending state', async () => {
      const user = userEvent.setup()
      vi.stubGlobal(
        'fetch',
        mockApi(
          defaultHandlers({
            '/api/pro/verification': () => jsonResponse(200, { ...VERIFICATION, status: 'REJETE', reason: 'Document illisible' }),
            '/api/pro/verification/resubmit': () => jsonResponse(200, { ...VERIFICATION, status: 'ATTENTE', reason: null }),
          }),
        ),
      )
      renderPage()
      await screen.findByText('Rejeté')

      await user.click(screen.getByRole('button', { name: 'Renvoyer mon dossier' }))

      expect(await screen.findByText('Dossier renvoyé — examen en cours.')).toBeInTheDocument()
      expect(screen.getByText('En attente')).toBeInTheDocument()
      expect(screen.queryByText('Motif du rejet')).not.toBeInTheDocument()
    })

    // A dossier rejected over a year ago has had its documents deleted (KYC retention), so there is
    // nothing to resend. The owner is told why and where to go, not shown the generic error.
    it('explains that the documents expired when the resubmission is refused for that', async () => {
      const user = userEvent.setup()
      vi.stubGlobal(
        'fetch',
        mockApi(
          defaultHandlers({
            '/api/pro/verification': () => jsonResponse(200, { ...VERIFICATION, status: 'REJETE', reason: 'Document illisible' }),
            '/api/pro/verification/resubmit': () => jsonResponse(409, { error: { code: 'KYC_DOCUMENTS_EXPIRED' } }),
          }),
        ),
      )
      renderPage()
      await screen.findByText('Rejeté')

      await user.click(screen.getByRole('button', { name: 'Renvoyer mon dossier' }))

      expect(await screen.findByText('Justificatifs supprimés.')).toBeInTheDocument()
      expect(screen.getByText(/Contactez le support pour reprendre votre inscription/)).toBeInTheDocument()
      expect(screen.getByText('Rejeté')).toBeInTheDocument()
    })

    it('reveals the two KYC documents behind their signed links', async () => {
      const user = userEvent.setup()
      vi.stubGlobal('fetch', withVerification({ status: 'VALIDE' }))
      renderPage()
      await screen.findByText('Validé')

      await user.click(screen.getByRole('button', { name: 'Voir mes justificatifs' }))

      const rccm = screen.getByRole('link', { name: /RCCM/ })
      expect(rccm).toHaveAttribute('href', 'https://storage.test/rccm?sig=abc')
      // A signed storage URL must not leak through a Referer header.
      expect(rccm).toHaveAttribute('rel', 'noreferrer')
      expect(screen.getByRole('link', { name: /NIU/ })).toBeInTheDocument()
    })

    it('keeps the profile usable when the verification status cannot be loaded', async () => {
      vi.stubGlobal(
        'fetch',
        mockApi(defaultHandlers({ '/api/pro/verification': () => jsonResponse(500, { error: { code: 'INTERNAL_ERROR' } }) })),
      )
      renderPage()

      expect(await screen.findByText('Salon Éclat')).toBeInTheDocument()
      expect(screen.queryByText('Statut de vérification')).not.toBeInTheDocument()
    })
  })

  describe('Google Calendar sync', () => {
    function withCalendar(overrides: Partial<ProCalendar>, extra: Record<string, RouteHandler> = {}) {
      return mockApi(
        defaultHandlers({
          '/api/pro/calendar': (info) =>
            info.method === 'DELETE' ? jsonResponse(200, CALENDAR) : jsonResponse(200, { ...CALENDAR, ...overrides }),
          ...extra,
        }),
      )
    }

    it('invites the business to connect when no calendar is linked', async () => {
      vi.stubGlobal('fetch', withCalendar({ state: 'off' }))
      renderPage()

      expect(await screen.findByText('Aucun agenda connecté')).toBeInTheDocument()
      expect(screen.getByText(/éviter les doubles réservations/)).toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Connecter Google Calendar' })).toBeInTheDocument()
      expect(screen.queryByRole('button', { name: 'Déconnecter' })).not.toBeInTheDocument()
    })

    it('shows the linked account and the single calendar it reads', async () => {
      vi.stubGlobal(
        'fetch',
        withCalendar({ state: 'on', accountEmail: 'chantal@gmail.com', calendarName: 'Agenda réservations' }),
      )
      renderPage()

      // Once, as the badge: the state headline must not be repeated in the body.
      expect(await screen.findByText('Connecté')).toBeInTheDocument()
      expect(screen.getAllByText('Connecté')).toHaveLength(1)
      expect(screen.getByText('chantal@gmail.com')).toBeInTheDocument()
      expect(screen.getByText('Agenda réservations')).toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Déconnecter' })).toBeInTheDocument()
      expect(screen.queryByRole('button', { name: 'Connecter Google Calendar' })).not.toBeInTheDocument()
    })

    // §8.5 calls this non-negotiable: a sync outage is a warning, never a wall. The panel has to
    // say that bookings continue, and must not disable anything.
    it('warns on a broken sync while stating that bookings continue', async () => {
      vi.stubGlobal(
        'fetch',
        withCalendar({ state: 'error', accountEmail: 'chantal@gmail.com' }),
      )
      renderPage()

      expect(await screen.findByText('Synchronisation interrompue — reconnectez votre compte.')).toBeInTheDocument()
      expect(screen.getAllByText('Synchronisation interrompue — reconnectez votre compte.')).toHaveLength(1)
      expect(screen.getByText(/Vos clients peuvent toujours réserver/)).toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Reconnecter' })).toBeEnabled()
      expect(screen.getByRole('button', { name: 'Déconnecter' })).toBeEnabled()
    })

    // The server hands back the consent URL rather than redirecting, so the session cookie never
    // rides a cross-origin redirect chain.
    it('sends the browser to the Google consent URL the server returns', async () => {
      const user = userEvent.setup()
      navigateAway.mockClear()
      vi.stubGlobal(
        'fetch',
        withCalendar({ state: 'off' }, {
          '/api/pro/calendar/connect': () => jsonResponse(200, { authorizationUrl: 'https://accounts.google.com/o/oauth2/v2/auth?x=1' }),
        }),
      )
      renderPage()
      await screen.findByText('Aucun agenda connecté')

      await user.click(screen.getByRole('button', { name: 'Connecter Google Calendar' }))

      await waitFor(() => expect(navigateAway).toHaveBeenCalledWith('https://accounts.google.com/o/oauth2/v2/auth?x=1'))
    })

    // §18.11: one calendar, chosen by the business, never preselected.
    it('asks which calendar to sync after the Google consent, with nothing preselected', async () => {
      const user = userEvent.setup()
      const chosen = vi.fn((info: RequestInfo_) => jsonResponse(200, { state: 'on', accountEmail: 'chantal@gmail.com', calendarName: 'Salon', needsCalendarChoice: false, body: info.body }))
      vi.stubGlobal(
        'fetch',
        mockApi(
          defaultHandlers({
            '/api/pro/calendar': (info) =>
              info.method === 'PUT' ? chosen(info) : jsonResponse(200, { ...CALENDAR, accountEmail: 'chantal@gmail.com', needsCalendarChoice: true }),
            '/api/pro/calendar/calendars': () =>
              jsonResponse(200, { calendars: [{ id: 'cal-salon', name: 'Salon', primary: false }, { id: 'me', name: 'Personnel', primary: true }] }),
          }),
        ),
      )
      renderPage('/pro/profil?calendar=choose')

      expect(await screen.findByText('Quel agenda synchroniser ?')).toBeInTheDocument()
      const confirm = await screen.findByRole('button', { name: 'Utiliser cet agenda' })
      expect(confirm).toBeDisabled()
      expect(screen.getByRole('radio', { name: /Personnel/ })).not.toBeChecked()

      await user.click(screen.getByRole('radio', { name: 'Salon' }))
      await user.click(confirm)

      await waitFor(() => expect(chosen).toHaveBeenCalledWith(expect.objectContaining({ body: { calendarId: 'cal-salon' } })))
      expect(await screen.findByText('Google Calendar connecté.')).toBeInTheDocument()
      expect(screen.queryByText('Quel agenda synchroniser ?')).not.toBeInTheDocument()
    })

    it('explains a consent where a permission was unticked', async () => {
      vi.stubGlobal('fetch', withCalendar({ state: 'off' }))
      renderPage('/pro/profil?calendar=scopes')

      expect(await screen.findByText('Autorisations incomplètes.')).toBeInTheDocument()
    })

    it('disconnects and falls back to the unlinked state', async () => {
      const user = userEvent.setup()
      vi.stubGlobal('fetch', withCalendar({ state: 'on', accountEmail: 'chantal@gmail.com' }))
      renderPage()
      await screen.findByText('Connecté')

      await user.click(screen.getByRole('button', { name: 'Déconnecter' }))

      expect(await screen.findByText('Google Calendar déconnecté.')).toBeInTheDocument()
      expect(screen.getByText('Aucun agenda connecté')).toBeInTheDocument()
    })

    // §8.5: klnda does not clean up events it already pushed, and the appointments are untouched.
    it('states what survives a disconnection', async () => {
      vi.stubGlobal('fetch', withCalendar({ state: 'on', accountEmail: 'chantal@gmail.com' }))
      renderPage()

      expect(await screen.findByText(/restent dans votre agenda Google/)).toBeInTheDocument()
    })

    it('keeps the profile usable when the sync state cannot be loaded', async () => {
      vi.stubGlobal(
        'fetch',
        mockApi(defaultHandlers({ '/api/pro/calendar': () => jsonResponse(500, { error: { code: 'INTERNAL_ERROR' } }) })),
      )
      renderPage()

      expect(await screen.findByText('Salon Éclat')).toBeInTheDocument()
      expect(screen.queryByText('Synchronisation Google Calendar')).not.toBeInTheDocument()
    })
  })

  describe('access control', () => {
    it('sends a signed-out visitor to the login screen', async () => {
      vi.stubGlobal('fetch', mockApi({ '/api/me': () => jsonResponse(401, { error: { code: 'UNAUTHENTICATED' } }) }))
      renderPage()

      expect(await screen.findByText('login screen')).toBeInTheDocument()
    })

    it('refuses a client account', async () => {
      vi.stubGlobal('fetch', mockApi({ '/api/me': () => jsonResponse(200, { ...OWNER, role: 'client' }) }))
      renderPage()

      expect(await screen.findByText(/réservée aux comptes professionnels/)).toBeInTheDocument()
    })
  })

  it('shows the error state when the profile cannot be loaded', async () => {
    vi.stubGlobal(
      'fetch',
      mockApi(defaultHandlers({ '/api/pro/profile': () => jsonResponse(500, { error: { code: 'INTERNAL_ERROR' } }) })),
    )
    renderPage()

    await waitFor(() => expect(screen.getByText(/Une erreur est survenue/)).toBeInTheDocument())
  })
})

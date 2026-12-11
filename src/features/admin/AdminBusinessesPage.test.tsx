import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import '../../i18n'
import { SessionProvider } from '../../providers/SessionProvider'
import { ThemeProvider } from '../../providers/ThemeProvider'
import { AdminBusinessesPage } from './AdminBusinessesPage'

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

const CATEGORY = { nameFr: 'Coiffure & tresses', nameEn: 'Hair & braids' }

const BUSINESS_ATTENTE = {
  id: 'b1',
  publicRef: 'KL-1187',
  legalName: 'Salon Éclat',
  city: 'Douala',
  kycStatus: 'ATTENTE',
  registeredAt: '2026-08-01T10:00:00Z',
  category: CATEGORY,
  registryAlert: false,
}

const COUNTS = { all: 1, ATTENTE: 1, VALIDE: 0, REJETE: 0, SUSPENDU: 0, BANNI: 0 }

function detailFor(status: string) {
  return {
    ...BUSINESS_ATTENTE,
    kycStatus: status,
    address: 'Rue Njo-Njo',
    area: 'Bonapriso',
    ownerFullName: 'Chantal Mballa',
    phone: '+237699123456',
    email: 'contact@salon-eclat.cm',
    rccm: 'RC/DLA/2024/B/1187',
    niu: 'P042801187K',
    createdAt: '2026-08-01T10:00:00Z',
    kycReviewedAt: null,
    kycReason: status === 'REJETE' ? 'Document illisible' : null,
    suspendedUntil: null,
    registryMatches: [],
    documents: [
      { kind: 'RCCM', fileUrl: 'data:application/pdf;base64,cmNjbQ==', mimeType: 'application/pdf', sizeBytes: 100, submissionNo: 1, uploadedAt: '2026-08-01T10:00:00Z' },
      { kind: 'NIU', fileUrl: 'data:application/pdf;base64,bml1', mimeType: 'application/pdf', sizeBytes: 90, submissionNo: 1, uploadedAt: '2026-08-01T10:00:00Z' },
    ],
  }
}

beforeEach(() => {
  vi.stubGlobal('fetch', mockApi({}))
})

afterEach(() => {
  vi.unstubAllGlobals()
})

function renderPage(initialPath: string, handlers: Record<string, RouteHandler>) {
  vi.stubGlobal(
    'fetch',
    mockApi({
      '/api/me': () => jsonResponse(200, ADMIN),
      '/api/admin/businesses': () => jsonResponse(200, { businesses: [BUSINESS_ATTENTE], counts: COUNTS }),
      ...handlers,
    }),
  )
  return render(
    <ThemeProvider>
      <SessionProvider>
        <MemoryRouter initialEntries={[initialPath]}>
          <Routes>
            <Route path="/admin/entreprises" element={<AdminBusinessesPage />} />
            <Route path="/admin/entreprises/:id" element={<AdminBusinessesPage />} />
          </Routes>
        </MemoryRouter>
      </SessionProvider>
    </ThemeProvider>,
  )
}

describe('AdminBusinessesPage', () => {
  // Ban evasion (spec §9.6): the same RCCM/NIU as a banned business, under a new account.
  it('flags in the queue a file that shares a number with a banned business', async () => {
    renderPage('/admin/entreprises', {
      '/api/admin/businesses': () => jsonResponse(200, { businesses: [{ ...BUSINESS_ATTENTE, registryAlert: true }], counts: COUNTS }),
    })

    expect(await screen.findByText('Numéro déjà banni')).toBeInTheDocument()
  })

  // Reported: the admin saw initials, never the logo and banner the business had uploaded.
  it('shows the business’s logo in the queue, and its logo and banner in the file', async () => {
    const images = { logoUrl: 'https://media.klnda.cm/b/logo.jpg', bannerUrl: 'https://media.klnda.cm/b/banner.jpg' }
    renderPage('/admin/entreprises/b1', {
      '/api/admin/businesses/b1': () => jsonResponse(200, { ...detailFor('ATTENTE'), ...images }),
    })

    await screen.findByText('Raison sociale')
    expect(screen.getAllByRole('img', { name: 'Salon Éclat' })[0]).toHaveAttribute('src', images.logoUrl)
    expect(document.querySelector(`img[src="${images.bannerUrl}"]`)).not.toBeNull()
  })

  it('names the banned business in the file, with a link to it', async () => {
    renderPage('/admin/entreprises/b1', {
      '/api/admin/businesses/b1': () =>
        jsonResponse(200, {
          ...detailFor('ATTENTE'),
          registryAlert: true,
          registryMatches: [{ id: 'b9', publicRef: 'KL-0042', legalName: 'Ancien Salon', kycStatus: 'BANNI', shared: ['RCCM'], alert: true }],
        }),
    })

    const panel = await screen.findByRole('alert')
    expect(panel).toHaveTextContent('RCCM ou NIU déjà utilisé par une entreprise bannie ou suspendue.')
    expect(screen.getByRole('link', { name: 'Ancien Salon' })).toHaveAttribute('href', '/admin/entreprises/b9')
    expect(panel).toHaveTextContent('RCCM identique')
  })

  // §2: a second outlet of the same company shares its numbers. Information, not an alarm.
  it('shows a match with a business in good standing as information only', async () => {
    renderPage('/admin/entreprises/b1', {
      '/api/admin/businesses/b1': () =>
        jsonResponse(200, {
          ...detailFor('ATTENTE'),
          registryMatches: [{ id: 'b8', publicRef: 'KL-0043', legalName: 'Salon Éclat Akwa', kycStatus: 'VALIDE', shared: ['RCCM', 'NIU'], alert: false }],
        }),
    })

    expect(await screen.findByText('Même RCCM ou NIU que d’autres entreprises.')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('shows nothing when no other business shares the numbers', async () => {
    renderPage('/admin/entreprises/b1', { '/api/admin/businesses/b1': () => jsonResponse(200, detailFor('ATTENTE')) })

    expect(await screen.findByText('Chantal Mballa')).toBeInTheDocument()
    expect(screen.queryByText(/RCCM ou NIU/)).not.toBeInTheDocument()
    expect(screen.queryByText('Numéro déjà banni')).not.toBeInTheDocument()
  })

  it('shows an unauthorized message for a non-admin session', async () => {
    renderPage('/admin/entreprises', {
      '/api/me': () => jsonResponse(200, { id: 'c1', role: 'client', fullName: 'Client Test', email: 'c@test.cm', phoneVerifiedAt: null }),
    })
    expect(await screen.findByText('Cette page est réservée aux comptes administrateurs.')).toBeInTheDocument()
  })

  it('lists businesses with per-status counts and opens the detail on click (spec §9.4)', async () => {
    const user = userEvent.setup()
    renderPage('/admin/entreprises', {
      '/api/admin/businesses/b1': () => jsonResponse(200, detailFor('ATTENTE')),
    })

    expect(await screen.findByText('Salon Éclat')).toBeInTheDocument()
    expect(screen.getByText('En attente · 1')).toBeInTheDocument()

    await user.click(screen.getByText('Salon Éclat'))
    expect(await screen.findByText('Chantal Mballa')).toBeInTheDocument()
    expect(screen.getByText('RC/DLA/2024/B/1187')).toBeInTheDocument()
  })

  it('opens the document viewer on a real uploaded file and zooms within 80%-160% (spec §9.4)', async () => {
    const user = userEvent.setup()
    renderPage('/admin/entreprises/b1', {
      '/api/admin/businesses/b1': () => jsonResponse(200, detailFor('ATTENTE')),
    })

    await screen.findByText('Chantal Mballa')
    await user.click(screen.getAllByRole('button', { name: 'Voir le document' })[0]!)

    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByRole('link', { name: 'Ouvrir le document' })).toHaveAttribute('href', 'data:application/pdf;base64,cmNjbQ==')
    expect(within(dialog).getByText('100%')).toBeInTheDocument()

    await user.click(within(dialog).getByRole('button', { name: 'Zoom +' }))
    expect(within(dialog).getByText('120%')).toBeInTheDocument()
  })

  // Reported: on a phone the admin got an error for every document. Phones cannot show a PDF
  // inside a page; it opens in a new tab instead, in the phone's own reader.
  it('on a phone, offers to open a PDF instead of showing it in the page', async () => {
    const user = userEvent.setup()
    renderPage('/admin/entreprises/b1', { '/api/admin/businesses/b1': () => jsonResponse(200, detailFor('ATTENTE')) })

    await screen.findByText('Chantal Mballa')
    await user.click(screen.getAllByRole('button', { name: 'Voir le document' })[0]!)

    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).queryByTitle('RCCM')).not.toBeInTheDocument()
    expect(within(dialog).getByText(/ne s’affichent pas dans la page sur un téléphone/)).toBeInTheDocument()
    const open = within(dialog).getByRole('link', { name: 'Ouvrir le document' })
    expect(open).toHaveAttribute('target', '_blank')
    expect(open).toHaveAttribute('rel', 'noopener noreferrer')
  })

  it('on a computer, shows the PDF in the page', async () => {
    const user = userEvent.setup()
    const original = window.matchMedia
    window.matchMedia = ((query: string) => ({ ...original(query), matches: query.includes('min-width: 1024px') })) as typeof window.matchMedia
    try {
      renderPage('/admin/entreprises/b1', { '/api/admin/businesses/b1': () => jsonResponse(200, detailFor('ATTENTE')) })
      await screen.findByText('Chantal Mballa')
      await user.click(screen.getAllByRole('button', { name: 'Voir le document' })[0]!)

      expect(within(await screen.findByRole('dialog')).getByTitle('RCCM')).toHaveAttribute('src', 'data:application/pdf;base64,cmNjbQ==')
    } finally {
      window.matchMedia = original
    }
  })

  // The links are signed for five minutes: a document opened later must not be an expired link.
  it('asks for a fresh link each time a document is opened', async () => {
    const user = userEvent.setup()
    let calls = 0
    renderPage('/admin/entreprises/b1', {
      '/api/admin/businesses/b1': () => {
        calls += 1
        const detail = detailFor('ATTENTE')
        return jsonResponse(200, { ...detail, documents: detail.documents.map((d) => ({ ...d, fileUrl: `${d.fileUrl}#fresh-${calls}` })) })
      },
    })

    await screen.findByText('Chantal Mballa')
    await user.click(screen.getAllByRole('button', { name: 'Voir le document' })[0]!)

    const open = within(await screen.findByRole('dialog')).getByRole('link', { name: 'Ouvrir le document' })
    expect(open.getAttribute('href')).toMatch(/#fresh-[2-9]$/)
  })

  it('validates a pending business and disables re-validation (spec §9.4/§10.2)', async () => {
    const user = userEvent.setup()
    let status = 'ATTENTE'
    const validateSpy = vi.fn(() => {
      status = 'VALIDE'
      return jsonResponse(200, { id: 'b1', kycStatus: 'VALIDE' })
    })

    renderPage('/admin/entreprises/b1', {
      '/api/admin/businesses/b1': () => jsonResponse(200, detailFor(status)),
      '/api/admin/businesses/b1/validate': validateSpy,
    })

    await user.click(await screen.findByRole('button', { name: 'Valider' }))

    expect(validateSpy).toHaveBeenCalled()
    expect(await screen.findByText('Entreprise validée.')).toBeInTheDocument()
    await waitFor(() => expect(screen.getByRole('button', { name: 'Valider' })).toBeDisabled())
  })

  // Decision of 2026-12-11: only a file under review is rejected; the API refuses the rest.
  it.each(['VALIDE', 'SUSPENDU', 'REJETE'] as const)('offers no rejection for a %s business', async (status) => {
    renderPage('/admin/entreprises/b1', { '/api/admin/businesses/b1': () => jsonResponse(200, detailFor(status)) })

    expect(await screen.findByRole('button', { name: 'Rejeter' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Suspendre' })).toBeEnabled()
  })

  it('requires a reason before rejecting, then submits it (spec §9.4)', async () => {
    const user = userEvent.setup()
    const rejectSpy = vi.fn((info: RequestInfo_) => jsonResponse(200, { id: 'b1', kycStatus: 'REJETE', ...(info.body as object) }))

    renderPage('/admin/entreprises/b1', {
      '/api/admin/businesses/b1': () => jsonResponse(200, detailFor('ATTENTE')),
      '/api/admin/businesses/b1/reject': rejectSpy,
    })

    await user.click(await screen.findByRole('button', { name: 'Rejeter' }))
    const dialog = await screen.findByRole('dialog')
    await user.click(within(dialog).getByRole('button', { name: 'Rejeter' }))

    expect(await screen.findByText('Le motif est obligatoire — il est transmis au compte concerné.')).toBeInTheDocument()
    expect(rejectSpy).not.toHaveBeenCalled()

    await user.click(within(dialog).getByRole('button', { name: 'Document illisible' }))
    await user.click(within(dialog).getByRole('button', { name: 'Rejeter' }))

    expect(rejectSpy).toHaveBeenCalledWith(expect.objectContaining({ body: { reason: 'Document illisible' } }))
    expect(await screen.findByText('Dossier rejeté.')).toBeInTheDocument()
  })
})

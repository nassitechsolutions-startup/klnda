import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import '../../i18n'
import { SessionProvider } from '../../providers/SessionProvider'
import { ThemeProvider } from '../../providers/ThemeProvider'
import { OnboardingPage } from './OnboardingPage'

type RouteHandler = (body: unknown) => Response

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}

const OWNER = { id: 'u1', role: 'business_owner', fullName: 'Chantal Mballa', email: 'contact@saloneclat.cm', phoneVerifiedAt: null }

const CATEGORIES = {
  categories: [
    { id: 1, slug: 'coiffure-tresses', nameFr: 'Coiffure & tresses', nameEn: 'Hair & braids', icon: 'scissors' },
    { id: 2, slug: 'beaute-soins', nameFr: 'Beauté & soins', nameEn: 'Beauty & skincare', icon: 'sparkles' },
  ],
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

function renderPage(handlers: Record<string, RouteHandler> = {}) {
  vi.stubGlobal(
    'fetch',
    mockApi({
      '/api/me': () => jsonResponse(200, OWNER),
      '/api/businesses/categories': () => jsonResponse(200, CATEGORIES),
      ...handlers,
    }),
  )
  return render(
    <ThemeProvider>
      <SessionProvider>
        <MemoryRouter initialEntries={['/onboarding-entreprise']}>
          <Routes>
            <Route path="/onboarding-entreprise" element={<OnboardingPage />} />
          </Routes>
        </MemoryRouter>
      </SessionProvider>
    </ThemeProvider>,
  )
}

async function fillStep1(user: ReturnType<typeof userEvent.setup>) {
  await user.type(await screen.findByLabelText("Nom de l'entreprise"), 'Salon Éclat')
  await screen.findByRole('option', { name: 'Coiffure & tresses' })
  await user.selectOptions(screen.getByLabelText('Catégorie'), 'coiffure-tresses')
  await user.type(screen.getByLabelText('Téléphone'), '+237 6 99 12 34 56')
  await user.type(screen.getByLabelText('Adresse'), 'Rue Njo-Njo')
  await user.type(screen.getByLabelText('Quartier'), 'Bonapriso')
  await user.selectOptions(screen.getByLabelText('Ville'), 'Douala')
  await user.type(screen.getByLabelText('E-mail'), 'contact@saloneclat.cm')
  await user.click(screen.getByRole('button', { name: 'Continuer' }))
}

function makeFile(name: string, type: string, size = 1024) {
  return new File([new Uint8Array(size)], name, { type })
}

describe('OnboardingPage', () => {
  it('renders step 1 with the info card', async () => {
    renderPage()
    expect(await screen.findByRole('heading', { level: 1, name: 'Parlez-nous de votre entreprise.' })).toBeInTheDocument()
  })

  it('blocks moving to step 2 until every required field is filled', async () => {
    const user = userEvent.setup()
    renderPage()

    await screen.findByRole('heading', { level: 1, name: 'Parlez-nous de votre entreprise.' })
    await user.click(screen.getByRole('button', { name: 'Continuer' }))

    expect(await screen.findByText('Indiquez le nom de votre entreprise.')).toBeInTheDocument()
    expect(screen.getByText('Choisissez une catégorie.')).toBeInTheDocument()
  })

  it(
    'walks through info, documents, and the summary before submitting',
    async () => {
      const user = userEvent.setup()
      const submitSpy = vi.fn(() => jsonResponse(201, { id: 'biz-1', slug: 'salon-eclat', publicRef: 'KL-1000' }))
      renderPage({ '/api/pro/onboarding/submit': submitSpy })

      await fillStep1(user)
      expect(await screen.findByRole('heading', { level: 1, name: 'Vos justificatifs.' })).toBeInTheDocument()

      // Continuing without both documents shows the spec error.
      await user.click(screen.getByRole('button', { name: 'Continuer' }))
      expect(await screen.findByText('Déposez le RCCM et le NIU pour continuer.')).toBeInTheDocument()

      const fileInputs = document.querySelectorAll('input[type="file"]')
      await user.upload(fileInputs[0] as HTMLInputElement, makeFile('rccm-salon-eclat.pdf', 'application/pdf'))
      await user.upload(fileInputs[1] as HTMLInputElement, makeFile('niu-salon-eclat.pdf', 'application/pdf'))

      // Continuing without the RCCM/NIU numbers also blocks (spec §9.4's admin fiche needs a
      // real number to compare against the uploaded document, not just the file itself).
      await user.click(screen.getByRole('button', { name: 'Continuer' }))
      expect(await screen.findByText('Indiquez le numéro RCCM.')).toBeInTheDocument()

      await user.type(screen.getByLabelText('Numéro RCCM'), 'RC/DLA/2024/B/1187')
      await user.type(screen.getByLabelText('Numéro NIU'), 'P042801187K')

      await user.click(screen.getByRole('button', { name: 'Continuer' }))
      expect(await screen.findByRole('heading', { level: 1, name: 'Vérifiez, puis envoyez.' })).toBeInTheDocument()
      expect(screen.getByText('Salon Éclat')).toBeInTheDocument()
      expect(screen.getByText('rccm-salon-eclat.pdf · 1 Ko')).toBeInTheDocument()

      await user.click(screen.getByRole('button', { name: 'Envoyer mon dossier' }))
      expect(await screen.findByText('Dossier envoyé.')).toBeInTheDocument()
      expect(submitSpy).toHaveBeenCalled()
    },
    15000,
  )

  it('rejects an unsupported document type', async () => {
    const user = userEvent.setup()
    renderPage()

    await fillStep1(user)
    await screen.findByRole('heading', { level: 1, name: 'Vos justificatifs.' })

    // Named with an accepted extension (so userEvent's own accept-filter lets the pick through —
    // matching how a browser's file picker also filters by extension) but a mismatched MIME
    // type, exercising validateDocumentFile's content-type check rather than the OS-level filter.
    const fileInputs = document.querySelectorAll('input[type="file"]')
    await user.upload(fileInputs[0] as HTMLInputElement, makeFile('rccm.pdf', 'image/png'))

    expect(await screen.findByText('Format non supporté — PDF ou JPG uniquement.')).toBeInTheDocument()
  })
})

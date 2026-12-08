import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import '../../i18n'
import { SessionProvider } from '../../providers/SessionProvider'
import { ThemeProvider } from '../../providers/ThemeProvider'
import { OnboardingPage } from './OnboardingPage'

// jsdom decodes no image: shrinking a photo is replaced by its result, a light JPEG.
vi.mock('@/lib/imageProcessing', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/imageProcessing')>()
  return {
    ...actual,
    shrinkPhoto: vi.fn(async (file: File) => new File([new Uint8Array(400 * 1024)], actual.renameAsJpeg(file.name), { type: 'image/jpeg' })),
    loadImage: vi.fn(async () => ({ naturalWidth: 4000, naturalHeight: 3000 }) as HTMLImageElement),
    renderImage: vi.fn(async () => new Blob(['framed'], { type: 'image/jpeg' })),
  }
})

type RouteHandler = (body: unknown) => Response

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}

const OWNER = { id: 'u1', role: 'business_owner', fullName: 'Chantal Mballa', email: 'contact@saloneclat.cm', phoneVerifiedAt: null }

const CATEGORIES = {
  categories: [
    { id: 1, slug: 'coiffure-tresses', nameFr: 'Coiffure & tresses', nameEn: 'Hair & braids', icon: 'scissors' },
    { id: 2, slug: 'beaute-soins', nameFr: 'Beauté & soins', nameEn: 'Beauty & skincare', icon: 'sparkles' },
    { id: 7, slug: 'autre', nameFr: 'Autre', nameEn: 'Other', icon: 'layout-grid' },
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

  // Decision of 2026-12-08: with "Autre", the owner names their kind of business.
  it('asks for the kind of business only when "Autre" is chosen, and requires it', async () => {
    const user = userEvent.setup()
    renderPage()
    await screen.findByRole('option', { name: 'Autre' })
    expect(screen.queryByLabelText("Votre type d'activité")).not.toBeInTheDocument()

    await user.selectOptions(screen.getByLabelText('Catégorie'), 'autre')
    const other = screen.getByLabelText("Votre type d'activité")
    await user.type(other, 'x')
    await user.click(screen.getByRole('button', { name: 'Continuer' }))

    expect(await screen.findByText("Indiquez votre type d'activité (2 caractères au moins).")).toBeInTheDocument()
    expect(screen.queryByRole('heading', { level: 1, name: 'Vos justificatifs.' })).not.toBeInTheDocument()

    await user.selectOptions(screen.getByLabelText('Catégorie'), 'coiffure-tresses')
    expect(screen.queryByLabelText("Votre type d'activité")).not.toBeInTheDocument()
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

  it('rejects a file that is neither a PDF nor a photo', async () => {
    // applyAccept:false: a file the picker's filter would hide still has to be refused here.
    const user = userEvent.setup({ applyAccept: false })
    renderPage()

    await fillStep1(user)
    await screen.findByRole('heading', { level: 1, name: 'Vos justificatifs.' })

    const fileInputs = document.querySelectorAll('input[type="file"]')
    await user.upload(fileInputs[0] as HTMLInputElement, makeFile('statuts.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'))

    expect(await screen.findByText('Format non supporté — envoyez un PDF ou une photo.')).toBeInTheDocument()
  })

  // A phone photo of a document is 3 to 8 MB, over the 5 MB limit: before, it was refused and the
  // business could not go further. It is now made light and attached.
  it('attaches a heavy phone photo of a document as a light JPEG', async () => {
    const user = userEvent.setup()
    renderPage()

    await fillStep1(user)
    await screen.findByRole('heading', { level: 1, name: 'Vos justificatifs.' })

    const fileInputs = document.querySelectorAll('input[type="file"]')
    await user.upload(fileInputs[0] as HTMLInputElement, new File([new Uint8Array(7 * 1024 * 1024)], 'IMG_2041.HEIC', { type: 'image/heic' }))

    expect(await screen.findByText('IMG_2041.jpg')).toBeInTheDocument()
    expect(screen.queryByText(/trop volumineux/)).not.toBeInTheDocument()
  })


  it('checks the phone format at the field, before anything is sent', async () => {
    const user = userEvent.setup()
    renderPage()

    await user.type(await screen.findByLabelText('Téléphone'), '6 99 12')
    await user.click(screen.getByRole('button', { name: 'Continuer' }))

    expect(await screen.findByText(/Numéro invalide : 9 chiffres commençant par 6/)).toBeInTheDocument()
  })

  // Before: the picked logo was never shown and could not be framed.
  it('frames the picked logo and shows it at once', async () => {
    const user = userEvent.setup()
    renderPage()
    await screen.findByRole('heading', { level: 1, name: 'Parlez-nous de votre entreprise.' })

    const [logoInput] = document.querySelectorAll<HTMLInputElement>('input[type="file"]')
    await user.upload(logoInput!, makeFile('photo-salon.jpg', 'image/jpeg', 5 * 1024 * 1024))
    expect(await screen.findByRole('dialog', { name: 'Cadrer le logo' })).toBeInTheDocument()
    await user.click(await screen.findByRole('button', { name: 'Utiliser cette image' }))

    expect(await screen.findByRole('img', { name: "Logo de l'entreprise" })).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  // Before: a refused submission said "invalid" on the recap, with no clue which field.
  it('sends the person back to the documents when the server refuses one, saying so', async () => {
    const user = userEvent.setup()
    renderPage({ '/api/pro/onboarding/submit': () => jsonResponse(400, { error: { code: 'TOO_LARGE', field: 'rccm' } }) })

    await fillStep1(user)
    await screen.findByRole('heading', { level: 1, name: 'Vos justificatifs.' })
    const fileInputs = document.querySelectorAll('input[type="file"]')
    await user.upload(fileInputs[0] as HTMLInputElement, makeFile('rccm.pdf', 'application/pdf'))
    await user.upload(fileInputs[1] as HTMLInputElement, makeFile('niu.pdf', 'application/pdf'))
    await user.type(screen.getByLabelText('Numéro RCCM'), 'RC/DLA/2024/B/1187')
    await user.type(screen.getByLabelText('Numéro NIU'), 'P042801187K')
    await user.click(screen.getByRole('button', { name: 'Continuer' }))
    await screen.findByRole('heading', { level: 1, name: 'Vérifiez, puis envoyez.' })

    await user.click(screen.getByRole('button', { name: /Soumettre|Envoyer/ }))

    expect(await screen.findByText("Le document RCCM n'a pas été accepté. Remplacez-le, puis réessayez.")).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 1, name: 'Vos justificatifs.' })).toBeInTheDocument()
    // The refused card says so too, not only the banner.
    expect(screen.getByText('Document refusé : remplacez-le par un PDF ou une nouvelle photo.')).toBeInTheDocument()
  })

  // Review finding: some browsers give a HEIC photo no type at all; it is a photo, not "unsupported".
  it('tries to read a photo the browser gave no type', async () => {
    const user = userEvent.setup({ applyAccept: false })
    renderPage()
    await fillStep1(user)
    await screen.findByRole('heading', { level: 1, name: 'Vos justificatifs.' })

    const fileInputs = document.querySelectorAll('input[type="file"]')
    await user.upload(fileInputs[0] as HTMLInputElement, makeFile('IMG_3000.HEIC', ''))

    expect(await screen.findByText('IMG_3000.jpg')).toBeInTheDocument()
    expect(screen.queryByText(/Format non supporté/)).not.toBeInTheDocument()
  })

  // Review finding: the session re-read after sending says the owner now has a business, and the
  // page gate sent them to the espace pro before they could read the confirmation.
  it('keeps the confirmation on screen once the session says the business exists', async () => {
    const user = userEvent.setup()
    let sent = false
    renderPage({
      '/api/me': () => jsonResponse(200, { ...OWNER, hasBusiness: sent }),
      '/api/pro/onboarding/submit': () => {
        sent = true
        return jsonResponse(201, { id: 'biz-1', slug: 'salon-eclat', publicRef: 'KL-1000' })
      },
    })

    await fillStep1(user)
    await screen.findByRole('heading', { level: 1, name: 'Vos justificatifs.' })
    const fileInputs = document.querySelectorAll('input[type="file"]')
    await user.upload(fileInputs[0] as HTMLInputElement, makeFile('rccm.pdf', 'application/pdf'))
    await user.upload(fileInputs[1] as HTMLInputElement, makeFile('niu.pdf', 'application/pdf'))
    await user.type(screen.getByLabelText('Numéro RCCM'), 'RC/DLA/2024/B/1187')
    await user.type(screen.getByLabelText('Numéro NIU'), 'P042801187K')
    await user.click(screen.getByRole('button', { name: 'Continuer' }))
    await user.click(await screen.findByRole('button', { name: 'Envoyer mon dossier' }))

    expect(await screen.findByText('Dossier envoyé.')).toBeInTheDocument()
    await new Promise((resolve) => setTimeout(resolve, 100))
    expect(screen.getByText('Dossier envoyé.')).toBeInTheDocument()
  })
})

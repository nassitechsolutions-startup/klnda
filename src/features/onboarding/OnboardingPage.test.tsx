import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import '../../i18n'
import { ThemeProvider } from '../../providers/ThemeProvider'
import { OnboardingPage } from './OnboardingPage'

function renderPage() {
  return render(
    <ThemeProvider>
      <MemoryRouter initialEntries={['/onboarding-entreprise']}>
        <Routes>
          <Route path="/onboarding-entreprise" element={<OnboardingPage />} />
        </Routes>
      </MemoryRouter>
    </ThemeProvider>,
  )
}

function fillStep1(user: ReturnType<typeof userEvent.setup>) {
  return (async () => {
    await user.type(screen.getByLabelText("Nom de l'entreprise"), 'Salon Éclat')
    await user.selectOptions(screen.getByLabelText('Catégorie'), 'Coiffure & tresses')
    await user.type(screen.getByLabelText('Téléphone'), '+237 6 99 12 34 56')
    await user.type(screen.getByLabelText('Adresse'), 'Rue Njo-Njo')
    await user.type(screen.getByLabelText('Quartier'), 'Bonapriso')
    await user.selectOptions(screen.getByLabelText('Ville'), 'Douala')
    await user.type(screen.getByLabelText('E-mail'), 'contact@saloneclat.cm')
    await user.click(screen.getByRole('button', { name: 'Continuer' }))
  })()
}

function makeFile(name: string, type: string, size = 1024) {
  const file = new File([new Uint8Array(size)], name, { type })
  return file
}

describe('OnboardingPage', () => {
  it('renders step 1 with the info card', () => {
    renderPage()
    expect(screen.getByRole('heading', { level: 1, name: 'Parlez-nous de votre entreprise.' })).toBeInTheDocument()
  })

  it('blocks moving to step 2 until every required field is filled', async () => {
    const user = userEvent.setup()
    renderPage()

    await user.click(screen.getByRole('button', { name: 'Continuer' }))

    expect(await screen.findByText('Indiquez le nom de votre entreprise.')).toBeInTheDocument()
    expect(screen.getByText('Choisissez une catégorie.')).toBeInTheDocument()
  })

  it('walks through info, documents, and the summary before submitting', async () => {
    const user = userEvent.setup()
    renderPage()

    await fillStep1(user)
    expect(await screen.findByRole('heading', { level: 1, name: 'Vos justificatifs.' })).toBeInTheDocument()

    // Continuing without both documents shows the spec error.
    await user.click(screen.getByRole('button', { name: 'Continuer' }))
    expect(await screen.findByText('Déposez le RCCM et le NIU pour continuer.')).toBeInTheDocument()

    const fileInputs = document.querySelectorAll('input[type="file"]')
    await user.upload(fileInputs[0] as HTMLInputElement, makeFile('rccm-salon-eclat.pdf', 'application/pdf'))
    await user.upload(fileInputs[1] as HTMLInputElement, makeFile('niu-salon-eclat.pdf', 'application/pdf'))

    await user.click(screen.getByRole('button', { name: 'Continuer' }))
    expect(await screen.findByRole('heading', { level: 1, name: 'Vérifiez, puis envoyez.' })).toBeInTheDocument()
    expect(screen.getByText('Salon Éclat')).toBeInTheDocument()
    expect(screen.getByText('rccm-salon-eclat.pdf · 1 Ko')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Envoyer mon dossier' }))
    expect(await screen.findByText('Dossier envoyé.')).toBeInTheDocument()
  })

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

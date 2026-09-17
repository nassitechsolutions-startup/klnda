import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import '../../i18n'
import { ThemeProvider } from '../../providers/ThemeProvider'
import { ForgotPasswordPage } from './ForgotPasswordPage'

function renderForgotPasswordPage() {
  return render(
    <ThemeProvider>
      <MemoryRouter initialEntries={['/mot-de-passe-oublie']}>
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

  it('keeps the link disabled and shows an error for an invalid email', async () => {
    const user = userEvent.setup()
    renderForgotPasswordPage()

    const sendButton = screen.getByRole('button', { name: 'Envoyer le lien' })
    expect(sendButton).toBeDisabled()

    await user.type(screen.getByLabelText('E-mail'), 'not-an-email')
    await user.click(sendButton)

    expect(await screen.findByText("Format d'e-mail invalide — exemple : vous@exemple.cm")).toBeInTheDocument()
  })

  it('always gives the same anti-enumeration response on a valid email (spec §6.4.1)', async () => {
    const user = userEvent.setup()
    renderForgotPasswordPage()

    await user.type(screen.getByLabelText('E-mail'), 'client@exemple.cm')
    await user.click(screen.getByRole('button', { name: 'Envoyer le lien' }))

    expect(await screen.findByRole('heading', { level: 1, name: 'Vérifiez votre boîte.' })).toBeInTheDocument()
    expect(screen.getByText('client@exemple.cm')).toBeInTheDocument()

    const resendButton = screen.getByRole('button', { name: /Renvoyer/ })
    expect(resendButton).toBeDisabled()
  })

  it('blocks the reset submit until the length and match rules pass, then succeeds', async () => {
    const user = userEvent.setup()
    renderForgotPasswordPage()

    await user.type(screen.getByLabelText('E-mail'), 'client@exemple.cm')
    await user.click(screen.getByRole('button', { name: 'Envoyer le lien' }))
    await screen.findByRole('heading', { level: 1, name: 'Vérifiez votre boîte.' })
    await user.click(screen.getByRole('button', { name: "J'ai reçu le lien — continuer" }))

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

  it('routes an expired link back to the email step with the spec error (§6.4 point 4)', async () => {
    const user = userEvent.setup()
    renderForgotPasswordPage()

    await user.type(screen.getByLabelText('E-mail'), 'client@exemple.cm')
    await user.click(screen.getByRole('button', { name: 'Envoyer le lien' }))
    await screen.findByRole('heading', { level: 1, name: 'Vérifiez votre boîte.' })
    await user.click(screen.getByRole('button', { name: "J'ai reçu le lien — continuer" }))
    await screen.findByRole('heading', { level: 1, name: 'Nouveau mot de passe.' })

    await user.type(screen.getByLabelText('Nouveau mot de passe'), 'expiredlink')
    await user.type(screen.getByLabelText('Confirmer le mot de passe'), 'expiredlink')
    await user.click(screen.getByRole('button', { name: 'Enregistrer le mot de passe' }))

    expect(await screen.findByRole('heading', { level: 1, name: 'Mot de passe oublié ?' })).toBeInTheDocument()
    expect(screen.getByText('Ce lien a expiré. Demandez-en un nouveau.')).toBeInTheDocument()
  })
})

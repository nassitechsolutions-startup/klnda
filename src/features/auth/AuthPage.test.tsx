import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import '../../i18n'
import { ThemeProvider } from '../../providers/ThemeProvider'
import { AuthPage } from './AuthPage'

function renderAuthPage(initialScreen: 'login' | 'signup' = 'login') {
  return render(
    <ThemeProvider>
      <MemoryRouter initialEntries={['/connexion']}>
        <Routes>
          <Route path="/connexion" element={<AuthPage initialScreen={initialScreen} />} />
          <Route path="/" element={<div>Accueil</div>} />
        </Routes>
      </MemoryRouter>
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

  it('shows validation errors on an empty login submit', async () => {
    const user = userEvent.setup()
    renderAuthPage()

    await user.click(screen.getByRole('button', { name: 'Se connecter' }))

    expect(await screen.findByText('Entrez votre email.')).toBeInTheDocument()
    expect(screen.getByText('Entrez votre mot de passe.')).toBeInTheDocument()
  })

  it('surfaces the server error for a wrong password (spec §6.1)', async () => {
    const user = userEvent.setup()
    renderAuthPage()

    await user.type(screen.getByLabelText('Email'), 'aicha@klnda.cm')
    await user.type(screen.getByLabelText('Mot de passe'), 'wrongpass')
    await user.click(screen.getByRole('button', { name: 'Se connecter' }))

    expect(
      await screen.findByText('Identifiants incorrects. Vérifiez votre email et votre mot de passe.'),
    ).toBeInTheDocument()
  })

  it('blocks the signup submit without accepting the terms', async () => {
    const user = userEvent.setup()
    renderAuthPage('signup')

    await user.type(screen.getByLabelText('Nom complet'), 'Léa Ngo')
    await user.type(screen.getByLabelText('Email'), 'lea@exemple.cm')
    await user.type(screen.getByLabelText('Mot de passe'), 'password123')
    await user.type(screen.getByLabelText('Confirmer le mot de passe'), 'password123')
    await user.click(screen.getByRole('button', { name: 'Créer mon compte' }))

    expect(await screen.findByText('Vous devez accepter les CGU pour continuer.')).toBeInTheDocument()
  })

  it('walks a login without a verified phone through the mandatory phone step and OTP (spec §6.3-6.3.1)', async () => {
    const user = userEvent.setup()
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
})

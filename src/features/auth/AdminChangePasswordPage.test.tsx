import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import '../../i18n'
import { ThemeProvider } from '../../providers/ThemeProvider'
import { AdminChangePasswordPage } from './AdminChangePasswordPage'

function renderPage() {
  return render(
    <ThemeProvider>
      <MemoryRouter initialEntries={['/admin/changement-mot-de-passe']}>
        <Routes>
          <Route path="/admin/changement-mot-de-passe" element={<AdminChangePasswordPage />} />
          <Route path="/admin" element={<div>Back-office</div>} />
        </Routes>
      </MemoryRouter>
    </ThemeProvider>,
  )
}

describe('AdminChangePasswordPage', () => {
  it('renders the forced-change screen with the submit disabled by default', () => {
    renderPage()
    expect(screen.getByRole('heading', { level: 1, name: 'Changez votre mot de passe.' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Enregistrer et accéder au back-office' })).toBeDisabled()
  })

  it('rejects a wrong temporary password (spec §6.5)', async () => {
    const user = userEvent.setup()
    renderPage()

    await user.type(screen.getByLabelText('Mot de passe temporaire reçu'), 'wrong-temp-code')
    await user.type(screen.getByLabelText('Nouveau mot de passe'), 'GoodPassw0rd12')
    await user.type(screen.getByLabelText('Confirmer le nouveau mot de passe'), 'GoodPassw0rd12')
    await user.click(screen.getByRole('button', { name: 'Enregistrer et accéder au back-office' }))

    expect(await screen.findByText('Mot de passe temporaire incorrect.')).toBeInTheDocument()
  })

  it('rejects a new password matching the temporary one', async () => {
    const user = userEvent.setup()
    renderPage()

    await user.type(screen.getByLabelText('Mot de passe temporaire reçu'), 'Klnda-7F2K9Q')
    await user.type(screen.getByLabelText('Nouveau mot de passe'), 'Klnda-7F2K9Q')
    await user.type(screen.getByLabelText('Confirmer le nouveau mot de passe'), 'Klnda-7F2K9Q')
    await user.click(screen.getByRole('button', { name: 'Enregistrer et accéder au back-office' }))

    expect(await screen.findByText('Le mot de passe ne respecte pas les règles ci-dessous.')).toBeInTheDocument()
  })

  it('accepts a valid change and reaches the success screen linking to /admin', async () => {
    const user = userEvent.setup()
    renderPage()

    await user.type(screen.getByLabelText('Mot de passe temporaire reçu'), 'Klnda-7F2K9Q')
    await user.type(screen.getByLabelText('Nouveau mot de passe'), 'GoodPassw0rd12')
    await user.type(screen.getByLabelText('Confirmer le nouveau mot de passe'), 'GoodPassw0rd12')

    const submit = screen.getByRole('button', { name: 'Enregistrer et accéder au back-office' })
    expect(submit).toBeEnabled()
    await user.click(submit)

    expect(await screen.findByText('Mot de passe enregistré.')).toBeInTheDocument()
    await user.click(screen.getByRole('link', { name: /Ouvrir le back-office/ }))
    expect(await screen.findByText('Back-office')).toBeInTheDocument()
  })
})

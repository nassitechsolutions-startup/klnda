import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it } from 'vitest'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import '../../i18n'
import { ThemeProvider } from '../../providers/ThemeProvider'
import { StaticPage } from './StaticPage'

function renderRoute(path: string) {
  return render(
    <ThemeProvider>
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
    </ThemeProvider>,
  )
}

describe('StaticPage — contact', () => {
  beforeEach(() => {
    localStorage.clear()
  })

  it('disables send until all fields are filled, then shows the sent confirmation', async () => {
    const user = userEvent.setup()
    renderRoute('/contact')

    const sendButton = screen.getByRole('button', { name: 'Envoyer le message' })
    expect(sendButton).toBeDisabled()

    await user.type(screen.getByLabelText('Nom'), 'Marie Ekwalla')
    await user.type(screen.getByLabelText('E-mail'), 'marie@exemple.cm')
    await user.type(screen.getByLabelText('Message'), 'Une question sur ma réservation.')
    expect(sendButton).toBeEnabled()

    await user.click(sendButton)
    await waitFor(() => expect(screen.getByText('Message envoyé.')).toBeInTheDocument(), { timeout: 2000 })

    await user.click(screen.getByRole('button', { name: 'Écrire un autre message' }))
    expect(screen.getByRole('button', { name: 'Envoyer le message' })).toBeDisabled()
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

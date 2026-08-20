import { describe, expect, it, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import '../src/i18n'
import App from './App'
import { ThemeProvider } from './providers/ThemeProvider'

function renderApp() {
  return render(
    <ThemeProvider>
      <MemoryRouter>
        <App />
      </MemoryRouter>
    </ThemeProvider>,
  )
}

describe('App', () => {
  beforeEach(() => {
    localStorage.clear()
  })

  it('renders the landing page hero', () => {
    renderApp()
    expect(screen.getByPlaceholderText('Douala, Bonapriso…')).toBeInTheDocument()
  })

  it('renders all 10 categories', () => {
    renderApp()
    expect(screen.getByRole('link', { name: /Coiffure.*214 salons/ })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /Cosmétique.*31 boutiques/ })).toBeInTheDocument()
  })

  it('dismisses the cookie banner on accept and remembers the choice', async () => {
    const user = userEvent.setup()
    renderApp()

    const acceptButton = screen.getByRole('button', { name: 'Accepter' })
    expect(acceptButton).toBeInTheDocument()
    await user.click(acceptButton)

    expect(screen.queryByRole('button', { name: 'Accepter' })).not.toBeInTheDocument()
    expect(localStorage.getItem('klnda:cookie-consent')).toBe('accepted')
  })

  it('toggles the theme and persists the choice', async () => {
    const user = userEvent.setup()
    renderApp()

    await user.click(screen.getAllByRole('button', { name: 'Theme' })[0])

    expect(document.documentElement.getAttribute('data-theme')).toBe('dark')
    expect(localStorage.getItem('klnda:theme')).toBe('dark')
  })

  it('navigates from the hero search bar to filtered results', async () => {
    const user = userEvent.setup()
    renderApp()

    await user.type(screen.getByPlaceholderText('Coiffure, tresses, manucure…'), 'tresses')
    await user.type(screen.getByPlaceholderText('Douala, Bonapriso…'), 'Akwa')
    await user.click(screen.getByRole('button', { name: 'Rechercher' }))

    expect(await screen.findByText('3 entreprises trouvées')).toBeInTheDocument()
    expect(screen.getByText('« tresses »')).toBeInTheDocument()
    expect(screen.getByDisplayValue('Akwa')).toBeInTheDocument()
  })
})

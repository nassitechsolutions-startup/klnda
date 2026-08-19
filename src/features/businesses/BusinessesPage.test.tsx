import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it } from 'vitest'
import { MemoryRouter } from 'react-router-dom'
import '../../i18n'
import { ThemeProvider } from '../../providers/ThemeProvider'
import { BusinessesPage } from './BusinessesPage'

function renderPage() {
  return render(
    <ThemeProvider>
      <MemoryRouter initialEntries={['/entreprises']}>
        <BusinessesPage />
      </MemoryRouter>
    </ThemeProvider>,
  )
}

describe('BusinessesPage', () => {
  beforeEach(() => {
    localStorage.clear()
  })

  it('renders the hero headline and dashboard mock', () => {
    renderPage()
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Votre planning, en pilote automatique.')
    expect(screen.getByText('Aïcha N.')).toBeInTheDocument()
  })

  it('shows monthly selected by default with correct pricing and yearly savings', () => {
    renderPage()
    expect(screen.getByRole('radio', { name: /Annuel/ })).toHaveAttribute('aria-checked', 'true')
    expect(screen.getByText('12 000 FCFA')).toBeInTheDocument()
    expect(screen.getByText('120 000 FCFA')).toBeInTheDocument()
    expect(screen.getByText('Soit 24 000 FCFA économisés')).toBeInTheDocument()
    expect(screen.getByText('−17%')).toBeInTheDocument()
  })

  it('switches the selected plan when the monthly card is clicked', async () => {
    const user = userEvent.setup()
    renderPage()

    const monthlyCard = screen.getByRole('radio', { name: /^Mensuel/ })
    expect(monthlyCard).toHaveAttribute('aria-checked', 'false')

    await user.click(monthlyCard)
    expect(monthlyCard).toHaveAttribute('aria-checked', 'true')
    expect(screen.getByRole('radio', { name: /Annuel/ })).toHaveAttribute('aria-checked', 'false')
  })

  it('renders all three "why klnda" argument cards', () => {
    renderPage()
    expect(screen.getByText('Gestion du planning')).toBeInTheDocument()
    expect(screen.getByText('Moins de no-shows')).toBeInTheDocument()
    expect(screen.getByText('Plus de visibilité')).toBeInTheDocument()
  })
})

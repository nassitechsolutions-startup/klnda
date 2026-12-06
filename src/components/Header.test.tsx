import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { MemoryRouter } from 'react-router-dom'
import '../i18n'
import { ThemeProvider } from '../providers/ThemeProvider'
import { SessionContext } from '../providers/SessionContext'
import { Header } from './Header'

function renderHeader(initialEntry: string, cta?: { label: string; href: string }) {
  return render(
    <ThemeProvider>
      <MemoryRouter initialEntries={[initialEntry]}>
        <Header cta={cta} />
      </MemoryRouter>
    </ThemeProvider>,
  )
}

describe('Header', () => {
  it('shows "Pour les entreprises" as a plain link elsewhere on the site', () => {
    renderHeader('/')
    expect(screen.getByRole('link', { name: 'Pour les entreprises' })).toHaveAttribute('href', '/entreprises')
  })

  it('marks "Pour les entreprises" as the current page instead of a link on /entreprises', () => {
    renderHeader('/entreprises')
    expect(screen.queryByRole('link', { name: 'Pour les entreprises' })).not.toBeInTheDocument()
    expect(screen.getByText('Pour les entreprises')).toBeInTheDocument()
  })

  it('defaults the primary CTA to booking, but accepts an override', () => {
    renderHeader('/')
    expect(screen.getByRole('link', { name: 'Réserver un RDV' })).toHaveAttribute('href', '/recherche')

    renderHeader('/entreprises', { label: 'Inscrire mon entreprise', href: '/connexion' })
    expect(screen.getByRole('link', { name: 'Inscrire mon entreprise' })).toHaveAttribute('href', '/connexion')
  })

  it('offers a visitor to log in', () => {
    renderHeader('/')
    expect(screen.getByRole('link', { name: 'Connexion' })).toHaveAttribute('href', '/connexion')
  })

  // A signed-in user used to be offered "Connexion" again on every public page.
  it.each([
    ['client', '/mes-rendez-vous'],
    ['business_owner', '/pro'],
  ])('sends a signed-in %s to their own space', (role, href) => {
    render(
      <SessionContext.Provider value={{ user: { id: 'u1', role, fullName: 'A', email: 'a@b.cm' } as never, loading: false, refresh: async () => null }}>
        <ThemeProvider>
          <MemoryRouter initialEntries={['/']}>
            <Header />
          </MemoryRouter>
        </ThemeProvider>
      </SessionContext.Provider>,
    )
    expect(screen.queryByRole('link', { name: 'Connexion' })).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Mon espace' })).toHaveAttribute('href', href)
  })
})

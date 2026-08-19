import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import '../../i18n'
import { ThemeProvider } from '../../providers/ThemeProvider'
import { SearchPage } from './SearchPage'

function renderSearchPage(initialEntry = '/recherche') {
  return render(
    <ThemeProvider>
      <MemoryRouter initialEntries={[initialEntry]}>
        <Routes>
          <Route path="/recherche" element={<SearchPage />} />
        </Routes>
      </MemoryRouter>
    </ThemeProvider>,
  )
}

describe('SearchPage', () => {
  it('renders all 8 mock businesses by default', () => {
    renderSearchPage()
    expect(screen.getByText('8 entreprises trouvées')).toBeInTheDocument()
    expect(screen.getAllByRole('link', { name: 'Réserver' })).toHaveLength(5)
  })

  it('filters results when a category chip is clicked', async () => {
    const user = userEvent.setup()
    renderSearchPage()

    await user.click(screen.getByRole('button', { name: 'Ongles' }))

    expect(screen.getByText('2 entreprises trouvées')).toBeInTheDocument()
    expect(screen.getByText('Chez Marlyse')).toBeInTheDocument()
    expect(screen.getByText('Bella Ongles')).toBeInTheDocument()
    expect(screen.queryByText('Salon Éclat')).not.toBeInTheDocument()
  })

  it('pre-fills the category from a landing-page query param', () => {
    renderSearchPage('/recherche?categorie=Barbier')
    const chip = screen.getByRole('button', { name: 'Barbier' })
    expect(chip.className).toMatch(/border-rose-500/)
    expect(screen.getByText('1 entreprise trouvée')).toBeInTheDocument()
  })

  it('shows the empty state for a query with no matches, with working clear/widen actions', async () => {
    const user = userEvent.setup()
    renderSearchPage()

    await user.type(screen.getByPlaceholderText('Quel service ? (coiffure, tresses…)'), 'zzznomatch')
    await waitFor(() => expect(screen.getByText('Aucune entreprise ne correspond.')).toBeInTheDocument())

    await user.click(screen.getByRole('button', { name: 'Élargir à tout le Cameroun' }))
    await waitFor(() => expect(screen.getByText('8 entreprises trouvées')).toBeInTheDocument())
    expect(screen.getByDisplayValue('Cameroun')).toBeInTheDocument()
  })

  it('removes an active filter chip when its remove button is clicked', async () => {
    const user = userEvent.setup()
    renderSearchPage()

    await user.click(screen.getByRole('button', { name: 'Ongles' }))
    expect(screen.getByText('2 entreprises trouvées')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Retirer le filtre : Ongles' }))
    expect(screen.getByText('8 entreprises trouvées')).toBeInTheDocument()
  })

  it('loads three more results per click, then shows end-of-list', async () => {
    const user = userEvent.setup()
    renderSearchPage()

    expect(screen.getAllByRole('link', { name: 'Réserver' })).toHaveLength(5)
    await user.click(screen.getByRole('button', { name: /Charger plus/ }))
    await waitFor(() => expect(screen.getAllByRole('link', { name: 'Réserver' })).toHaveLength(8), { timeout: 2000 })
    expect(screen.getByText('Fin des résultats')).toBeInTheDocument()
  })
})
